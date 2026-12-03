// The only way server code reaches the network.
// Enforces: HTTPS, host allowlist on every hop, no credentials or custom ports, manual redirects,
// timeouts, streamed byte caps, one polite retry on HTTP 429.

import type { ErrorCode } from "../../../shared/errors.ts";
import { DomainError } from "../../domain/domain-error.ts";

/** Subset of the global `fetch` signature, injected so tests run offline. */
export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

export interface HopOptions {
  /** Returns true only for hostnames this request may contact. */
  readonly allowHost: (hostname: string) => boolean;
  readonly timeoutMs: number;
  readonly method?: "GET" | "HEAD";
  readonly headers?: Readonly<Record<string, string>>;
}

export interface SafeFetchOptions extends HopOptions {
  readonly maxRedirects: number;
  readonly maxBytes: number;
  /** Error raised when the body exceeds `maxBytes`. */
  readonly tooLargeCode: ErrorCode;
  /** Injected for tests; defaults to a real timer. */
  readonly sleep?: (ms: number) => Promise<void>;
}

export interface FetchedBody {
  /** Final URL after redirects. */
  readonly url: string;
  readonly status: number;
  readonly headers: Headers;
  readonly body: Uint8Array;
}

export const REDIRECT_STATUSES: ReadonlySet<number> = new Set([301, 302, 303, 307, 308]);

const MAX_RETRY_AFTER_MS = 5_000;
const DEFAULT_RETRY_AFTER_MS = 1_000;
const OFFLINE_ERROR_CODES = new Set(["ENOTFOUND", "EAI_AGAIN", "ENETUNREACH", "ENETDOWN", "EHOSTUNREACH"]);

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Parses and checks an outbound URL. Throws UPSTREAM_BLOCKED for anything not allowed. */
export function assertAllowedUrl(raw: string, allowHost: (hostname: string) => boolean): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch (error) {
    throw new DomainError("UPSTREAM_BLOCKED", "outbound URL is not a valid URL", { cause: error });
  }
  if (url.protocol !== "https:") throw new DomainError("UPSTREAM_BLOCKED", `non-HTTPS URL: ${url.protocol}`);
  if (url.username || url.password) throw new DomainError("UPSTREAM_BLOCKED", "URL carries credentials");
  if (url.port) throw new DomainError("UPSTREAM_BLOCKED", `non-default port: ${url.port}`);
  if (!allowHost(url.hostname))
    throw new DomainError("UPSTREAM_BLOCKED", `host not allowed: ${url.hostname}`);
  return url;
}

/** Maps low-level fetch failures to contract errors. */
export function toNetworkError(error: unknown): DomainError {
  if (error instanceof DomainError) return error;
  if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
    return new DomainError("UPSTREAM_TIMEOUT", error.message, { cause: error });
  }
  const cause = error instanceof Error ? error.cause : undefined;
  const code =
    typeof cause === "object" && cause !== null && "code" in cause && typeof cause.code === "string"
      ? cause.code
      : "";
  if (OFFLINE_ERROR_CODES.has(code)) return new DomainError("NETWORK_OFFLINE", code, { cause: error });
  return new DomainError("UPSTREAM_BLOCKED", code || String(error), { cause: error });
}

/** Releases a response body we don't need, so the connection can be reused. */
export async function discardBody(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // Already consumed or errored: nothing to release.
  }
}

/** One request, no redirect following. The caller must consume or discard the body. */
export async function fetchOnce(
  rawUrl: string,
  options: HopOptions,
  fetchImpl: FetchLike,
): Promise<Response> {
  const url = assertAllowedUrl(rawUrl, options.allowHost);
  try {
    return await fetchImpl(url.href, {
      method: options.method ?? "GET",
      headers: { ...options.headers },
      redirect: "manual",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(options.timeoutMs),
    });
  } catch (error) {
    throw toNetworkError(error);
  }
}

/** Follows redirects (each hop re-checked) and reads the body under a byte cap. */
export async function safeFetch(
  rawUrl: string,
  options: SafeFetchOptions,
  fetchImpl: FetchLike,
): Promise<FetchedBody> {
  const sleep = options.sleep ?? delay;
  let url = rawUrl;
  let redirects = 0;
  let retriedRateLimit = false;

  for (;;) {
    const response = await fetchOnce(url, options, fetchImpl);

    if (REDIRECT_STATUSES.has(response.status)) {
      await discardBody(response);
      const location = response.headers.get("location");
      if (!location) throw new DomainError("UPSTREAM_BLOCKED", "redirect without Location");
      if (redirects >= options.maxRedirects) throw new DomainError("UPSTREAM_BLOCKED", "too many redirects");
      redirects++;
      try {
        url = new URL(location, url).href; // validated by fetchOnce on the next hop
      } catch (error) {
        throw new DomainError("UPSTREAM_BLOCKED", "malformed Location header", { cause: error });
      }
      continue;
    }

    if (response.status === 429) {
      await discardBody(response);
      if (retriedRateLimit) throw new DomainError("UPSTREAM_RATE_LIMITED", url);
      retriedRateLimit = true;
      await sleep(retryAfterMs(response.headers.get("retry-after")));
      continue;
    }

    const body = await readCapped(response, options.maxBytes, options.tooLargeCode);
    return { url, status: response.status, headers: response.headers, body };
  }
}

function retryAfterMs(header: string | null): number {
  const seconds = Number(header);
  if (header === null || !Number.isFinite(seconds) || seconds < 0) return DEFAULT_RETRY_AFTER_MS;
  return Math.min(seconds * 1_000, MAX_RETRY_AFTER_MS);
}

async function readCapped(
  response: Response,
  maxBytes: number,
  tooLargeCode: ErrorCode,
): Promise<Uint8Array> {
  const declared = Number(response.headers.get("content-length") ?? Number.NaN);
  if (Number.isFinite(declared) && declared > maxBytes) {
    await discardBody(response);
    throw new DomainError(tooLargeCode, `declared ${declared} bytes > ${maxBytes}`);
  }
  if (!response.body) return new Uint8Array();

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new DomainError(tooLargeCode, `body exceeded ${maxBytes} bytes`);
      }
      chunks.push(value);
    }
  } catch (error) {
    throw toNetworkError(error);
  }

  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}
