// Extractor 3 — Open Graph / Twitter meta tags. Last resort: names only a resized variant (736x),
// whose hash path still lets the resolver probe for the original.

import { candidatesByImage } from "./pinimg.ts";
import { metaContent } from "./read.ts";
import type { Extraction } from "./types.ts";

export function extractFromMeta(html: string): Extraction | null {
  const image = metaContent(html, ["og:image", "og:image:url", "twitter:image", "twitter:image:src"]);
  const images = image ? candidatesByImage([{ url: image }]) : [];
  if (images.length === 0) return null;
  return { title: metaContent(html, ["og:title", "twitter:title"]), author: null, images };
}
