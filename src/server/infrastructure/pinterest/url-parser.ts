// Reduces pasted text to a pin ID (or a pin.it short link to resolve). Nothing else from the input
// is ever used to build an outbound request.

import { MAX_INPUT_LENGTH } from "../../../shared/api.ts";
import { DomainError } from "../../domain/domain-error.ts";
import { type PinId, parsePinId } from "../../domain/pin.ts";
import { isPinterestPageHost } from "./hosts.ts";

export type PinReference =
  | { readonly kind: "pin"; readonly id: PinId }
  | { readonly kind: "short-link"; readonly url: string };

/**
 * First Pinterest-looking link inside the text: share messages wrap the link in words.
 * The lookbehind stops a match from starting mid-hostname (evilpinterest.com) or after
 * credentials (user:pass@pinterest.com).
 */
const LINK_IN_TEXT =
  /(?:https?:\/\/)?(?<![a-z0-9.@:-])(?:[a-z0-9-]+\.)*(?:pinterest\.[a-z.]{2,6}|pin\.it)\/[^\s"'<>]*/i;
const BARE_PIN_ID = /^\d{6,25}$/;
const PIN_PATH = /^\/pin\/(?:[^/]*--)?(\d{1,25})(?:\/|$)/;
const SHORT_CODE_PATH = /^\/([A-Za-z0-9_-]{1,32})\/?$/;

const invalid = (detail: string) => new DomainError("INVALID_URL", detail);

/** Extracts the pin ID from a pin page path: /pin/123/ or /pin/some-title--123/. */
export function pinIdFromPath(pathname: string): PinId | null {
  const raw = PIN_PATH.exec(pathname)?.[1];
  return raw ? parsePinId(raw) : null;
}

export function parsePinReference(input: string): PinReference {
  const text = input.trim();
  if (text.length === 0 || text.length > MAX_INPUT_LENGTH) throw invalid("empty or too long");

  if (BARE_PIN_ID.test(text)) {
    const id = parsePinId(text);
    if (id) return { kind: "pin", id };
  }

  const link = LINK_IN_TEXT.exec(text)?.[0];
  if (!link) throw invalid("no Pinterest link found");

  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(link) ? link : `https://${link}`);
  } catch {
    throw invalid("malformed URL");
  }
  if (url.username || url.password || url.port) throw invalid("credentials or port in URL");

  const host = url.hostname.toLowerCase();

  if (host === "pin.it") {
    const code = SHORT_CODE_PATH.exec(url.pathname)?.[1];
    if (!code) throw invalid("malformed pin.it link");
    return { kind: "short-link", url: `https://pin.it/${code}` };
  }

  if (isPinterestPageHost(host)) {
    const id = pinIdFromPath(url.pathname);
    if (!id) throw invalid("Pinterest link is not a pin");
    return { kind: "pin", id };
  }

  throw invalid(`not a Pinterest host: ${host}`);
}
