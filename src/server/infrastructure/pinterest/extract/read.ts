// Small helpers for reading untrusted HTML and JSON without throwing.

export const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

export const asArray = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);

/** The object entries of an array value; anything else is skipped. */
export const asRecords = (value: unknown): Record<string, unknown>[] =>
  asArray(value).flatMap((item) => {
    const record = asRecord(item);
    return record ? [record] : [];
  });

/** Non-empty trimmed string, else null. */
export const asText = (value: unknown): string | null =>
  typeof value === "string" && value.trim().length > 0 ? value.trim() : null;

/** JSON.parse that returns undefined instead of throwing. */
export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export interface ScriptTag {
  readonly attrs: string;
  readonly body: string;
}

const SCRIPT_TAG = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;

export const scriptTags = (html: string): ScriptTag[] =>
  [...html.matchAll(SCRIPT_TAG)].map((m) => ({ attrs: m[1] ?? "", body: m[2] ?? "" }));

const META_TAG = /<meta\b[^>]*>/gi;
const ATTRIBUTE = /([a-zA-Z:_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/** Content of the first <meta> whose property or name is one of `keys`. */
export function metaContent(html: string, keys: readonly string[]): string | null {
  for (const [tag] of html.matchAll(META_TAG)) {
    const attrs = new Map<string, string>();
    for (const m of tag.matchAll(ATTRIBUTE)) attrs.set((m[1] ?? "").toLowerCase(), m[2] ?? m[3] ?? "");
    const key = attrs.get("property") ?? attrs.get("name");
    const content = attrs.get("content");
    if (key && content && keys.includes(key)) return decodeEntities(content);
  }
  return null;
}

const ENTITIES: Readonly<Record<string, string>> = {
  "&amp;": "&",
  "&quot;": '"',
  "&#39;": "'",
  "&#x27;": "'",
  "&lt;": "<",
  "&gt;": ">",
};

export const decodeEntities = (text: string): string =>
  text.replace(/&(?:amp|quot|#39|#x27|lt|gt);/g, (entity) => ENTITIES[entity] ?? entity);
