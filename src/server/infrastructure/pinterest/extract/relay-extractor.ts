// Extractor 1 — relay JSON (GraphQL, camelCase).
// Pin pages embed responses as:
//   window.__PWS_RELAY_REGISTER_COMPLETED_REQUEST__("<url-encoded request>", {"data": {...}});
// One pin may be split across several responses (only one may carry the original's width/height),
// so all responses for the pin are merged before reading. Pinterest doesn't always include them.

import type { PinId } from "../../../domain/pin.ts";
import { mergeRecords, type PinRecordReading, readPinRecord } from "./pin-record.ts";
import { asRecord, asText, parseJson, scriptTags } from "./read.ts";

export type SourceReading = { readonly kind: "not-found" } | PinRecordReading;

/** Matches only the call's head and its first (string) argument; the tail is cut with string ops. */
const RELAY_CALL_HEAD = /^\s*window\.__PWS_RELAY_REGISTER_COMPLETED_REQUEST__\(\s*("(?:[^"\\]|\\.)*")\s*,/;

/** Splits `fn("key", {json});` into the quoted key and the JSON text, without backtracking regexes. */
function splitRelayCall(body: string): { key: string; json: string } | null {
  const head = RELAY_CALL_HEAD.exec(body);
  if (!head?.[1]) return null;
  let json = body.slice(head[0].length).trimEnd();
  if (json.endsWith(";")) json = json.slice(0, -1).trimEnd();
  if (!json.endsWith(")")) return null;
  return { key: head[1], json: json.slice(0, -1) };
}

interface RelayResponse {
  readonly variables: Record<string, unknown>;
  readonly result: Record<string, unknown>;
}

export function extractFromRelay(html: string, pinId: PinId): SourceReading | null {
  let notFound = false;
  let pin: Record<string, unknown> | null = null;

  for (const { variables, result } of relayResponses(html)) {
    const data = asRecord(result.data);
    if (data && asText(data.entityId) === pinId) {
      pin = mergeRecords(pin ?? {}, data);
    } else if (variables.pinId === pinId && isNotFound(result)) {
      notFound = true;
    }
  }

  if (pin) return readPinRecord(pin);
  return notFound ? { kind: "not-found" } : null;
}

function relayResponses(html: string): RelayResponse[] {
  return scriptTags(html)
    .filter((tag) => tag.attrs.includes("data-relay-completed-request"))
    .flatMap((tag) => {
      const call = splitRelayCall(tag.body);
      if (!call) return [];
      const variables = asRecord(parseRequestKey(call.key)?.variables) ?? {};
      const data = asRecord(asRecord(parseJson(call.json))?.data);
      if (!data) return [];
      return Object.values(data).flatMap((value) => {
        const result = asRecord(value);
        return result ? [{ variables, result }] : [];
      });
    });
}

function parseRequestKey(quoted: string): Record<string, unknown> | null {
  const encoded = parseJson(quoted);
  if (typeof encoded !== "string") return null;
  try {
    return asRecord(parseJson(decodeURIComponent(encoded)));
  } catch {
    return null;
  }
}

const isNotFound = (result: Record<string, unknown>) =>
  result.__typename === "PinNotFound" || result.__isError === "PinNotFound";
