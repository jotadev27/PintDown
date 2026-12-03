// Extractor 2 — JSON-LD (<script type="application/ld+json">). Pinterest's SEO snippet names the
// original image URL directly. Used when the relay JSON is missing or changed.

import { z } from "zod";
import { candidatesByImage } from "./pinimg.ts";
import { asArray, asRecord, asText, parseJson, scriptTags } from "./read.ts";
import type { Extraction } from "./types.ts";

const UrlObject = z.object({ url: z.string() });
const LdImage = z.union([z.string(), UrlObject, z.array(z.union([z.string(), UrlObject]))]);

const LdPosting = z.object({
  headline: z.string().nullish(),
  name: z.string().nullish(),
  image: LdImage.nullish(),
  author: z.object({ name: z.string().nullish(), alternateName: z.string().nullish() }).nullish(),
});

const imageUrls = (image: z.infer<typeof LdImage>): string[] =>
  (Array.isArray(image) ? image : [image]).map((entry) => (typeof entry === "string" ? entry : entry.url));

export function extractFromJsonLd(html: string): Extraction | null {
  for (const tag of scriptTags(html)) {
    if (!tag.attrs.includes("application/ld+json")) continue;
    const parsed = parseJson(tag.body);
    const graph = asArray(asRecord(parsed)?.["@graph"]);
    const items = Array.isArray(parsed) ? parsed : graph.length > 0 ? graph : [parsed];

    for (const item of items) {
      const posting = LdPosting.safeParse(item);
      if (!posting.success || !posting.data.image) continue;
      const images = candidatesByImage(imageUrls(posting.data.image).map((url) => ({ url })));
      if (images.length === 0) continue;

      const authorName = asText(posting.data.author?.name);
      return {
        title: asText(posting.data.headline) ?? asText(posting.data.name),
        author: authorName
          ? { name: authorName, username: asText(posting.data.author?.alternateName), avatarUrl: null }
          : null,
        images,
      };
    }
  }
  return null;
}
