// Reads one Pinterest pin object. Pinterest embeds the same pin in two shapes: GraphQL relay data
// (camelCase: nativeCreator, storyPinData) and the REST resource (snake_case: native_creator,
// story_pin_data). Every field is read under both spellings so either extractor can share this.

import { z } from "zod";
import { buildCandidate, hashPathOf, type ImageRef, parsePinimgUrl } from "./pinimg.ts";
import { asRecord, asRecords, asText } from "./read.ts";
import type { ExtractedAuthor, Extraction, ImageCandidate } from "./types.ts";

export type PinRecordReading = { readonly kind: "video" } | ({ readonly kind: "pin" } & Extraction);

type JsonRecord = Record<string, unknown>;

/** First present value among camelCase / snake_case spellings of one field. */
const field = (record: JsonRecord, ...names: readonly string[]): unknown =>
  names.map((name) => record[name]).find((value) => value !== undefined && value !== null);

const ImageDetailsSchema = z.object({
  url: z.string(),
  width: z.number().nullish(),
  height: z.number().nullish(),
});

const UserSchema = z.object({
  fullName: z.string().nullish(),
  full_name: z.string().nullish(),
  username: z.string().nullish(),
  imageLargeUrl: z.string().nullish(),
  image_large_url: z.string().nullish(),
  imageMediumUrl: z.string().nullish(),
  image_medium_url: z.string().nullish(),
});

const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/** Deep merge; the first non-null value wins, nested objects merge. Skips prototype keys. */
export function mergeRecords(base: JsonRecord, extra: JsonRecord): JsonRecord {
  const out: JsonRecord = { ...base };
  for (const [key, value] of Object.entries(extra)) {
    if (UNSAFE_KEYS.has(key)) continue;
    const current = out[key];
    const currentRecord = asRecord(current);
    const valueRecord = asRecord(value);
    if (currentRecord && valueRecord) out[key] = mergeRecords(currentRecord, valueRecord);
    else if (current === undefined || current === null)
      out[key] = valueRecord ? mergeRecords({}, valueRecord) : value;
  }
  return out;
}

export function readPinRecord(pin: JsonRecord): PinRecordReading {
  if (isVideoPin(pin)) return { kind: "video" };
  return { kind: "pin", title: titleOf(pin), author: authorOf(pin), images: imagesOf(pin) };
}

// ── Story pages and blocks ────────────────────────────────────────────────────

type BlockKind = "image" | "video" | "other";

const STORY_IMAGE_BLOCK = 2;
const STORY_VIDEO_BLOCK = 3;

function blockKind(block: JsonRecord): BlockKind {
  const name = `${asText(block.__typename) ?? ""} ${asText(block.type) ?? ""}`;
  const typeId = field(block, "blockType", "block_type");
  if (/video/i.test(name) || typeId === STORY_VIDEO_BLOCK) return "video";
  if (/image/i.test(name) || typeId === STORY_IMAGE_BLOCK) return "image";
  return Object.keys(block).some((k) => k.startsWith("images_") || k === "image") ? "image" : "other";
}

const storyPages = (pin: JsonRecord) =>
  asRecords(asRecord(field(pin, "storyPinData", "story_pin_data"))?.pages);

const pageBlocks = (page: JsonRecord) => asRecords(page.blocks);

function isVideoPin(pin: JsonRecord): boolean {
  if (field(pin, "isVideo", "is_video") === true || asRecord(pin.videos) !== null) return true;
  const pages = storyPages(pin);
  // A story pin whose every page is video-only is a video pin; mixed pins keep their images.
  return (
    pages.length > 0 &&
    pages.every((page) => {
      const kinds = pageBlocks(page).map(blockKind);
      return kinds.includes("video") && !kinds.includes("image");
    })
  );
}

// ── Images ────────────────────────────────────────────────────────────────────

/** Every size entry on one object: images_<size>, imageSpec_<size>, images{…}, imageLargeUrl, image{…}. */
function imageRefs(record: JsonRecord): ImageRef[] {
  const refs: ImageRef[] = [];
  const push = (value: unknown) => {
    const parsed = ImageDetailsSchema.safeParse(value);
    if (parsed.success) refs.push(parsed.data);
  };
  for (const [key, value] of Object.entries(record)) {
    if (/^(?:images|imageSpec)_/.test(key)) push(value);
  }
  const nested = asRecord(record.images);
  if (nested) for (const value of Object.values(nested)) push(value);
  const large = asText(field(record, "imageLargeUrl", "image_large_url"));
  if (large) refs.push({ url: large });
  const image = asRecord(record.image);
  if (image) refs.push(...imageRefs(image));
  return refs;
}

const candidateOf = (record: JsonRecord): ImageCandidate[] => {
  const candidate = buildCandidate(imageRefs(record));
  return candidate ? [candidate] : [];
};

function imagesOf(pin: JsonRecord): ImageCandidate[] {
  const pinLevel = buildCandidate(imageRefs(pin));

  // Carousel: one slot per image.
  const carousel = asRecord(field(pin, "carouselData", "carousel_data"));
  const slots = carousel
    ? asRecords(field(carousel, "carouselSlots", "carousel_slots")).flatMap(candidateOf)
    : [];
  if (slots.length > 1) return slots;

  // Multi-page story pin: first image block of each page.
  const pages = storyPages(pin).flatMap((page) => {
    const block = pageBlocks(page).find((b) => blockKind(b) === "image");
    return block ? candidateOf(block) : [];
  });
  if (pages.length > 1) {
    // Pages often lack the original's URL; reuse the pin-level entry for the page it describes.
    const pinHash = pinLevel ? hashPathOf(pinLevel) : null;
    return pages.map((page) => (pinLevel && pinHash && hashPathOf(page) === pinHash ? pinLevel : page));
  }

  return pinLevel ? [pinLevel] : [];
}

// ── Metadata ──────────────────────────────────────────────────────────────────

const titleOf = (pin: JsonRecord): string | null =>
  asText(pin.title) ??
  asText(field(pin, "gridTitle", "grid_title")) ??
  asText(field(pin, "closeupUnifiedTitle", "closeup_unified_title"));

function authorOf(pin: JsonRecord): ExtractedAuthor | null {
  const people = [
    field(pin, "nativeCreator", "native_creator"),
    field(pin, "closeupAttribution", "closeup_attribution"),
    pin.pinner,
  ];
  for (const person of people) {
    const parsed = UserSchema.safeParse(person);
    if (!parsed.success) continue;
    const user = parsed.data;
    const name = asText(user.fullName) ?? asText(user.full_name) ?? asText(user.username);
    if (!name) continue;
    const avatar =
      [user.imageLargeUrl, user.image_large_url, user.imageMediumUrl, user.image_medium_url].find(
        (url) => url && parsePinimgUrl(url),
      ) ?? null;
    return { name, username: asText(user.username), avatarUrl: avatar };
  }
  return null;
}
