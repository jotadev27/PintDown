// Runs the extractors in priority order. Images come from the first extractor that finds any;
// title and author from the first that has them. Each extractor is independent: adding one
// never changes another. Pinterest serves several page variants for the same pin, so no single
// extractor is guaranteed to find data on every request.

import { DomainError } from "../../../domain/domain-error.ts";
import type { PinId } from "../../../domain/pin.ts";
import { extractFromJsonLd } from "./json-ld-extractor.ts";
import { extractFromMeta } from "./meta-extractor.ts";
import { findOriginalInHtml, hashPathOf } from "./pinimg.ts";
import { extractFromRelay } from "./relay-extractor.ts";
import { extractFromResource } from "./resource-extractor.ts";
import type { Extraction, ImageCandidate } from "./types.ts";

/** Upper bound on images per pin; carousels hold at most a few dozen. */
const MAX_IMAGES = 50;

export function extractPin(html: string, pinId: PinId): Extraction {
  const structured = [extractFromRelay(html, pinId), extractFromResource(html, pinId)];

  // A video verdict wins over not-found: one source may lack data the other has.
  if (structured.some((reading) => reading?.kind === "video"))
    throw new DomainError("VIDEO_PIN", `pin ${pinId}`);
  const pinReadings = structured.flatMap((reading) => (reading?.kind === "pin" ? [reading] : []));
  if (pinReadings.length === 0 && structured.some((reading) => reading?.kind === "not-found")) {
    throw new DomainError("PIN_NOT_FOUND", `pin ${pinId}`);
  }

  const sources: Extraction[] = [...pinReadings, extractFromJsonLd(html), extractFromMeta(html)].filter(
    (source): source is Extraction => source !== null,
  );

  const images = sources.find((source) => source.images.length > 0)?.images ?? [];
  if (images.length === 0)
    throw new DomainError("NO_IMAGE_FOUND", `no extractor found an image for ${pinId}`);

  return {
    title: sources.map((s) => s.title).find((t) => t !== null) ?? null,
    author: sources.map((s) => s.author).find((a) => a !== null) ?? null,
    images: withOriginalsFromPage(withSizesFromSources(images.slice(0, MAX_IMAGES), sources), html),
  };
}

/** Borrows the original's width/height from another source that describes the same image. */
function withSizesFromSources(
  images: readonly ImageCandidate[],
  sources: readonly Extraction[],
): ImageCandidate[] {
  const sized = sources
    .flatMap((source) => source.images)
    .filter((c) => c.width !== null && c.height !== null);
  return images.map((image) => {
    if (image.width !== null && image.height !== null) return image;
    const hash = hashPathOf(image);
    const match = hash ? sized.find((c) => hashPathOf(c) === hash) : undefined;
    return match ? { ...image, width: match.width, height: match.height } : image;
  });
}

/** pinimg-scan: fills in originals the page mentions elsewhere (e.g. in JSON with escaped slashes). */
function withOriginalsFromPage(images: readonly ImageCandidate[], html: string): ImageCandidate[] {
  if (images.every((image) => image.originalUrl !== null)) return [...images];
  const unescaped = html.replaceAll("\\/", "/");
  return images.map((image) => {
    if (image.originalUrl) return image;
    const hash = hashPathOf(image);
    const original = hash ? findOriginalInHtml(unescaped, hash) : null;
    return original ? { ...image, originalUrl: original } : image;
  });
}
