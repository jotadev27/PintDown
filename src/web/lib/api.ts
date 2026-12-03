// Typed client for the local API. Every response is checked against the shared zod contract;
// the browser only ever talks to its own origin (CSP connect-src 'self').

import { ApiErrorSchema, type PinDto, PinSchema } from "../../shared/api.ts";
import { ERRORS, type ErrorCode } from "../../shared/errors.ts";

/** Client-side failures on top of the server's error codes. */
const CLIENT_ERRORS = {
  SERVER_UNREACHABLE: "PintDown's local server isn't running. Start it with pnpm start, then try again.",
  BAD_RESPONSE: "The local server sent something unexpected. Restart it and try again.",
} as const;

export type UiErrorCode = ErrorCode | keyof typeof CLIENT_ERRORS;

export class UiError extends Error {
  readonly code: UiErrorCode;
  constructor(code: UiErrorCode) {
    super(
      code in CLIENT_ERRORS
        ? CLIENT_ERRORS[code as keyof typeof CLIENT_ERRORS]
        : ERRORS[code as ErrorCode].message,
    );
    this.name = "UiError";
    this.code = code;
  }
}

export const isAbort = (error: unknown) => error instanceof DOMException && error.name === "AbortError";

/** Local image paths the API hands out. Anything else is refused before it reaches an <img>. */
const LOCAL_IMAGE_PATH = /^\/api\/pins\/\d{1,25}\/(?:preview\?i=\d{1,3}|download\?i=\d{1,3}|avatar)$/;
const FILENAME = /^pintdown-\d{1,25}(?:-\d{1,4})?\.png$/;

async function request(path: string, init: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(path, { ...init, credentials: "same-origin", cache: "no-store" });
  } catch (error) {
    if (isAbort(error)) throw error;
    throw new UiError("SERVER_UNREACHABLE");
  }
  if (response.ok) return response;
  // Vite's proxy answers 5xx without our JSON when the API process is down.
  const body = await response.json().catch(() => null);
  const parsed = ApiErrorSchema.safeParse(body);
  throw new UiError(
    parsed.success ? parsed.data.error.code : response.status >= 500 ? "SERVER_UNREACHABLE" : "BAD_RESPONSE",
  );
}

export async function resolvePin(url: string, signal: AbortSignal): Promise<PinDto> {
  const response = await request("/api/resolve", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url }),
    signal,
  });
  const parsed = PinSchema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new UiError("BAD_RESPONSE");
  const pin = parsed.data;
  const paths = [
    ...pin.images.flatMap((image) => [image.preview, image.download]),
    ...(pin.author?.avatar ? [pin.author.avatar] : []),
  ];
  if (!paths.every((path) => LOCAL_IMAGE_PATH.test(path))) throw new UiError("BAD_RESPONSE");
  return pin;
}

export interface DownloadedPng {
  readonly blob: Blob;
  readonly filename: string;
  readonly isOriginal: boolean;
}

/** Fetches the PNG, reporting progress (0–1, or null while the size is unknown). */
export async function downloadPng(
  path: string,
  fallbackName: string,
  onProgress: (fraction: number | null) => void,
  signal: AbortSignal,
): Promise<DownloadedPng> {
  if (!LOCAL_IMAGE_PATH.test(path)) throw new UiError("BAD_RESPONSE");
  const response = await request(path, { signal });
  if (response.headers.get("content-type") !== "image/png" || !response.body)
    throw new UiError("BAD_RESPONSE");

  const total = Number(response.headers.get("content-length")) || 0;
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let received = 0;
  const reader = response.body.getReader();
  onProgress(total ? 0 : null);
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.byteLength;
    onProgress(total ? Math.min(received / total, 1) : null);
  }

  const disposition = response.headers.get("content-disposition") ?? "";
  const named = /filename="([^"]+)"/.exec(disposition)?.[1];
  return {
    blob: new Blob(chunks, { type: "image/png" }),
    filename: named && FILENAME.test(named) ? named : fallbackName,
    isOriginal: response.headers.get("x-image-original") !== "false",
  };
}

/** Hands a blob to the browser's normal download flow. */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  document.body.append(link);
  link.click();
  link.remove();
  // Give the browser time to start reading the blob before releasing it.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
