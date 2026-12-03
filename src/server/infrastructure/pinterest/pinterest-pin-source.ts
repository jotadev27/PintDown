// PinSource adapter for Pinterest: input → pin ID → pin page → extraction → best image URLs.

import type { PinSource } from "../../application/ports.ts";
import { DomainError } from "../../domain/domain-error.ts";
import type { Pin, PinId } from "../../domain/pin.ts";
import { type FetchLike, safeFetch } from "../http/safe-fetch.ts";
import { LIMITS, PAGE_HEADERS } from "./config.ts";
import { extractPin } from "./extract/extract-pin.ts";
import { isPinterestPageHost, PIN_PAGE_ORIGIN } from "./hosts.ts";
import { resolveCandidate } from "./original-resolver.ts";
import { resolveShortLink } from "./short-link-resolver.ts";
import { parsePinReference } from "./url-parser.ts";

const UNTITLED = "Untitled pin";

export function createPinterestPinSource(fetchImpl: FetchLike): PinSource {
  const resolveById = async (id: PinId): Promise<Pin> => {
    const html = await fetchPinPage(id, fetchImpl);
    const extracted = extractPin(html, id);
    const images = await Promise.all(extracted.images.map((c) => resolveCandidate(c, fetchImpl)));
    return { id, title: extracted.title ?? UNTITLED, author: extracted.author, images };
  };

  return {
    resolveById,
    async resolve(input: string): Promise<Pin> {
      const reference = parsePinReference(input);
      const id = reference.kind === "pin" ? reference.id : await resolveShortLink(reference.url, fetchImpl);
      return resolveById(id);
    },
  };
}

async function fetchPinPage(id: PinId, fetchImpl: FetchLike): Promise<string> {
  const page = await safeFetch(
    `${PIN_PAGE_ORIGIN}/pin/${id}/`,
    {
      allowHost: isPinterestPageHost,
      timeoutMs: LIMITS.pageTimeoutMs,
      maxRedirects: LIMITS.pageMaxRedirects,
      maxBytes: LIMITS.maxPageBytes,
      tooLargeCode: "UPSTREAM_BLOCKED",
      headers: PAGE_HEADERS,
    },
    fetchImpl,
  );

  if (page.status === 404 || page.status === 410)
    throw new DomainError("PIN_NOT_FOUND", `HTTP ${page.status}`);
  if (page.status !== 200) throw new DomainError("UPSTREAM_BLOCKED", `pin page HTTP ${page.status}`);
  const type = page.headers.get("content-type") ?? "";
  if (!type.includes("text/html")) throw new DomainError("UPSTREAM_BLOCKED", `pin page type ${type}`);

  return new TextDecoder("utf-8").decode(page.body);
}
