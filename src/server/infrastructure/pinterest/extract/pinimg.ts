// Pinterest CDN URL handling: https://i.pinimg.com/<size>/<aa>/<bb>/<cc>/<hash>.<ext>
// Every size of one image shares the same hash path; "originals" is the untouched upload.

import type { ImageCandidate } from "./types.ts";

const PINIMG_URL =
  /^https:\/\/i\.pinimg\.com\/([A-Za-z0-9_]+)\/((?:[0-9a-f]{2}\/){3}[0-9a-f]{16,64})\.(jpe?g|png|gif|webp)$/i;
const HASH_PATH = /^(?:[0-9a-f]{2}\/){3}[0-9a-f]{16,64}$/i;

export interface PinimgRef {
  /** "originals", "1200x", "736x", "600x315", "75x75_RS", … */
  readonly size: string;
  readonly hashPath: string;
  readonly ext: string;
}

export interface ImageRef {
  readonly url: string;
  readonly width?: number | null | undefined;
  readonly height?: number | null | undefined;
}

export function parsePinimgUrl(url: string): PinimgRef | null {
  const m = PINIMG_URL.exec(url);
  if (!m?.[1] || !m[2] || !m[3]) return null;
  return { size: m[1], hashPath: m[2].toLowerCase(), ext: m[3].toLowerCase() };
}

export function originalUrlFor(hashPath: string, ext: string): string {
  if (!HASH_PATH.test(hashPath)) throw new Error(`invalid pinimg hash path: ${hashPath}`);
  return `https://i.pinimg.com/originals/${hashPath}.${ext}`;
}

/** Larger number = larger image. "originals" always wins. */
export function sizeRank(size: string): number {
  if (size === "originals") return Number.POSITIVE_INFINITY;
  const width = /^(\d+)/.exec(size)?.[1];
  return width ? Number(width) : 0;
}

const positiveInt = (n: number | null | undefined): number | null =>
  typeof n === "number" && Number.isInteger(n) && n > 0 ? n : null;

/** Builds one candidate from refs that all describe the same image. Non-pinimg URLs are dropped. */
export function buildCandidate(refs: readonly ImageRef[]): ImageCandidate | null {
  const parsed = refs.flatMap((ref) => {
    const pinimg = parsePinimgUrl(ref.url);
    return pinimg ? [{ ref, pinimg }] : [];
  });
  if (parsed.length === 0) return null;

  // Several entries may name the original; prefer one that also reports its size.
  const originals = parsed.filter((p) => p.pinimg.size === "originals");
  const original =
    originals.find((p) => positiveInt(p.ref.width) && positiveInt(p.ref.height)) ?? originals[0];
  const variantUrls = [
    ...new Set(
      parsed
        .filter((p) => p.pinimg.size !== "originals")
        .sort((a, b) => sizeRank(b.pinimg.size) - sizeRank(a.pinimg.size))
        .map((p) => p.ref.url),
    ),
  ];

  return {
    originalUrl: original?.ref.url ?? null,
    variantUrls,
    width: positiveInt(original?.ref.width),
    height: positiveInt(original?.ref.height),
  };
}

/** Groups refs by image (hash path) and builds one candidate per image, in first-seen order. */
export function candidatesByImage(refs: readonly ImageRef[]): ImageCandidate[] {
  const groups = new Map<string, ImageRef[]>();
  for (const ref of refs) {
    const hash = parsePinimgUrl(ref.url)?.hashPath;
    if (hash) groups.set(hash, [...(groups.get(hash) ?? []), ref]);
  }
  return [...groups.values()].flatMap((group) => buildCandidate(group) ?? []);
}

export function hashPathOf(candidate: ImageCandidate): string | null {
  const url = candidate.originalUrl ?? candidate.variantUrls[0];
  return url ? (parsePinimgUrl(url)?.hashPath ?? null) : null;
}

/** pinimg-scan: finds the original's URL (with its real extension) anywhere in the page. */
export function findOriginalInHtml(unescapedHtml: string, hashPath: string): string | null {
  if (!HASH_PATH.test(hashPath)) return null;
  const pattern = new RegExp(`https://i\\.pinimg\\.com/originals/${hashPath}\\.(?:jpe?g|png|gif|webp)`, "i");
  return pattern.exec(unescapedHtml)?.[0] ?? null;
}
