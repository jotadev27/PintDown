// Extractor 2 — REST resource (snake_case) in
//   <script id="__PWS_INITIAL_PROPS__"> → initialReduxState.resources.PinResource
// Each entry is keyed by its request options (a JSON list of [name, value] pairs including
// ["id", "<pin id>"]) and holds either { data: <pin> } or { error: { httpStatus: 404 } }.
// Present in page variants that omit the relay JSON.

import type { PinId } from "../../../domain/pin.ts";
import { readPinRecord } from "./pin-record.ts";
import { asArray, asRecord, asText, parseJson, scriptTags } from "./read.ts";
import type { SourceReading } from "./relay-extractor.ts";

const NOT_FOUND_STATUSES = new Set([404, 410]);

export function extractFromResource(html: string, pinId: PinId): SourceReading | null {
  const props = scriptTags(html).find((tag) => /id=["']__PWS_INITIAL_PROPS__["']/.test(tag.attrs));
  if (!props) return null;

  const resources = asRecord(asRecord(asRecord(parseJson(props.body))?.initialReduxState)?.resources);
  const pinResources = asRecord(resources?.PinResource);
  if (!pinResources) return null;

  for (const [key, value] of Object.entries(pinResources)) {
    const entry = asRecord(value);
    if (!entry) continue;
    const data = asRecord(entry.data);
    if (data && asText(data.id) === pinId) return readPinRecord(data);
    if (requestedId(key) === pinId && NOT_FOUND_STATUSES.has(Number(asRecord(entry.error)?.httpStatus))) {
      return { kind: "not-found" };
    }
  }
  return null;
}

/** Pulls the "id" option out of a resource key like [["field_set_key","…"],["id","123"]]. */
function requestedId(key: string): string | null {
  for (const pair of asArray(parseJson(key))) {
    const [name, value] = asArray(pair);
    if (name === "id" && typeof value === "string") return value;
  }
  return null;
}
