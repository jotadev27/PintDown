import { describe, expect, it } from "vitest";
import { type PinId, parsePinId } from "../../../src/server/domain/pin.ts";
import { extractPin } from "../../../src/server/infrastructure/pinterest/extract/extract-pin.ts";
import {
  fixture,
  HASH_A,
  HASH_B,
  HASH_C,
  ldScript,
  ogImage,
  page,
  pinimg,
  relayNotFound,
  relayPin,
  resourceScript,
} from "../../helpers/pin-page.ts";

const id = (raw: string): PinId => {
  const parsed = parsePinId(raw);
  if (!parsed) throw new Error(`bad test id ${raw}`);
  return parsed;
};

const REAL_ID = id("100000000000000001");
const REAL_ORIGINAL = "https://i.pinimg.com/originals/e1/a2/b3/e1a2b3c4d5e6f708192a3b4c5d6e7f80.png";
const PIN = id("111222333");
const code = (code: string) => expect.objectContaining({ code });

describe("extractPin: captured pages", () => {
  it.each([["image-pin.relay.html"], ["image-pin.resource.html"]])(
    "%s → original PNG with its size, title and author",
    (name) => {
      const result = extractPin(fixture(name), REAL_ID);
      expect(result.title).toBe("mountain_lake wallpaper");
      expect(result.author).toMatchObject({ name: "Example Creator", username: "example_creator" });
      expect(result.author?.avatarUrl).toMatch(/^https:\/\/i\.pinimg\.com\//);
      expect(result.images).toHaveLength(1);
      expect(result.images[0]).toMatchObject({ originalUrl: REAL_ORIGINAL, width: 1672, height: 941 });
      expect(result.images[0]?.variantUrls[0]).toMatch(/\/(?:1200x|736x)\//);
    },
  );

  it.each([["missing-pin.relay.html"], ["missing-pin.resource.html"]])("%s → PIN_NOT_FOUND", (name) => {
    expect(() => extractPin(fixture(name), id("1234"))).toThrow(code("PIN_NOT_FOUND"));
  });

  it("ignores data for a different pin on the same page", () => {
    expect(() =>
      extractPin(
        fixture("image-pin.resource.html").replace(/<meta[^>]*>|<script[^>]*ld\+json[\s\S]*?<\/script>/g, ""),
        PIN,
      ),
    ).toThrow(code("NO_IMAGE_FOUND"));
  });
});

describe("extractPin: carousels and multi-page pins", () => {
  const slot = (hash: string) => ({ images_orig: { url: pinimg("originals", hash, "jpg") } });

  it("returns every carousel slot in order (relay, camelCase)", () => {
    const html = page(
      relayPin(PIN, {
        images_orig: { url: pinimg("originals", HASH_A, "jpg") },
        carouselData: { carouselSlots: [slot(HASH_A), slot(HASH_B), slot(HASH_C)] },
      }),
    );
    expect(extractPin(html, PIN).images.map((i) => i.originalUrl)).toEqual([
      pinimg("originals", HASH_A, "jpg"),
      pinimg("originals", HASH_B, "jpg"),
      pinimg("originals", HASH_C, "jpg"),
    ]);
  });

  it("returns every carousel slot (REST, snake_case)", () => {
    const html = page(
      resourceScript([
        {
          id: PIN,
          data: {
            id: PIN,
            images: { orig: { url: pinimg("originals", HASH_A, "png") } },
            carousel_data: {
              carousel_slots: [
                { images: { orig: { url: pinimg("originals", HASH_A, "png") } } },
                { images: { "736x": { url: pinimg("736x", HASH_B) } } },
              ],
            },
          },
        },
      ]),
    );
    const images = extractPin(html, PIN).images;
    expect(images).toHaveLength(2);
    expect(images[1]).toMatchObject({ originalUrl: null, variantUrls: [pinimg("736x", HASH_B)] });
  });

  it("reads one image per story page and reuses the pin-level original for its page", () => {
    const html = page(
      relayPin(PIN, {
        images_orig: { url: pinimg("originals", HASH_A, "png"), width: 2000, height: 3000 },
        storyPinData: {
          pages: [
            { blocks: [{ __typename: "StoryPinImageBlock", images_750x: { url: pinimg("736x", HASH_A) } }] },
            { blocks: [{ __typename: "StoryPinImageBlock", images_750x: { url: pinimg("736x", HASH_B) } }] },
          ],
        },
      }),
    );
    const images = extractPin(html, PIN).images;
    expect(images[0]).toMatchObject({ originalUrl: pinimg("originals", HASH_A, "png"), width: 2000 });
    expect(images[1]).toMatchObject({ originalUrl: null, variantUrls: [pinimg("736x", HASH_B)] });
  });

  it("keeps the images of a story pin that mixes images and video", () => {
    const html = page(
      relayPin(PIN, {
        images_orig: { url: pinimg("originals", HASH_A, "png") },
        storyPinData: {
          pages: [
            { blocks: [{ __typename: "StoryPinImageBlock", images_750x: { url: pinimg("736x", HASH_A) } }] },
            { blocks: [{ __typename: "StoryPinVideoBlock" }] },
          ],
        },
      }),
    );
    expect(extractPin(html, PIN).images).toHaveLength(1);
  });
});

describe("extractPin: video pins", () => {
  const cover = { images_orig: { url: pinimg("originals", HASH_A, "jpg") } };

  it.each([
    ["relay isVideo", page(relayPin(PIN, { ...cover, isVideo: true }))],
    ["relay videos", page(relayPin(PIN, { ...cover, videos: { video_list: {} } }))],
    [
      "REST is_video",
      page(
        resourceScript([{ id: PIN, data: { id: PIN, is_video: true, images: { orig: cover.images_orig } } }]),
      ),
    ],
    [
      "story pin with only video pages",
      page(
        relayPin(PIN, {
          ...cover,
          storyPinData: { pages: [{ blocks: [{ __typename: "StoryPinVideoBlock" }] }] },
        }),
      ),
    ],
  ])("%s → VIDEO_PIN", (_label, html) => {
    expect(() => extractPin(html, PIN)).toThrow(code("VIDEO_PIN"));
  });
});

describe("extractPin: fallbacks when Pinterest changes its markup", () => {
  it("uses JSON-LD when no structured pin data is present", () => {
    const html = page(
      ldScript({
        "@type": "SocialMediaPosting",
        headline: "Mountain lake",
        image: pinimg("originals", HASH_A, "jpg"),
        author: { name: "Example Creator", alternateName: "example_creator" },
      }),
    );
    const result = extractPin(html, PIN);
    expect(result).toMatchObject({ title: "Mountain lake", author: { name: "Example Creator" } });
    expect(result.images[0]?.originalUrl).toBe(pinimg("originals", HASH_A, "jpg"));
  });

  it("uses og:image as a last resort and leaves the original to the resolver", () => {
    const result = extractPin(page(ogImage(pinimg("736x", HASH_A))), PIN);
    expect(result.images[0]).toMatchObject({ originalUrl: null, variantUrls: [pinimg("736x", HASH_A)] });
  });

  it("fills the original from anywhere in the page, including JSON with escaped slashes", () => {
    const escaped = pinimg("originals", HASH_A, "webp").replaceAll("/", "\\/");
    const html = page(ogImage(pinimg("736x", HASH_A)), `<script>var x = "${escaped}";</script>`);
    expect(extractPin(html, PIN).images[0]?.originalUrl).toBe(pinimg("originals", HASH_A, "webp"));
  });

  it("borrows the original's size from another source", () => {
    const html = page(
      relayPin(PIN, { images_orig: { url: pinimg("originals", HASH_A, "png") } }),
      resourceScript([
        {
          id: PIN,
          data: {
            id: PIN,
            images: { orig: { url: pinimg("originals", HASH_A, "png"), width: 640, height: 480 } },
          },
        },
      ]),
    );
    expect(extractPin(html, PIN).images[0]).toMatchObject({ width: 640, height: 480 });
  });

  it("throws NO_IMAGE_FOUND on a page without any image data", () => {
    expect(() => extractPin(page("<title>Pinterest</title>"), PIN)).toThrow(code("NO_IMAGE_FOUND"));
  });

  it("ignores image URLs outside the Pinterest CDN", () => {
    const html = page(relayPin(PIN, { images_orig: { url: "https://evil.test/a/b/c/x.png" } }));
    expect(() => extractPin(html, PIN)).toThrow(code("NO_IMAGE_FOUND"));
  });

  it("treats a structured not-found as final even if other markup exists", () => {
    expect(() => extractPin(page(relayNotFound(PIN), "<title>x</title>"), PIN)).toThrow(
      code("PIN_NOT_FOUND"),
    );
  });
});

describe("extractPin: hostile input", () => {
  it("does not pollute Object.prototype through merged JSON", () => {
    const html = page(
      relayPin(PIN, { images_orig: { url: pinimg("originals", HASH_A, "png") } }),
      relayPin(
        PIN,
        JSON.parse('{"__proto__": {"polluted": true}, "constructor": {"prototype": {"polluted": true}}}'),
      ),
    );
    extractPin(html, PIN);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("parses a huge whitespace-padded relay script in linear time", () => {
    const padding = " ".repeat(2_000_000);
    const html = page(
      `<script data-relay-completed-request="true">window.__PWS_RELAY_REGISTER_COMPLETED_REQUEST__("x", {"data":{}}${padding}x</script>`,
      ogImage(pinimg("736x", HASH_A)),
    );
    const started = performance.now();
    extractPin(html, PIN);
    expect(performance.now() - started).toBeLessThan(500);
  });

  it("survives malformed JSON in every script", () => {
    const html = page(
      '<script data-relay-completed-request="true">window.__PWS_RELAY_REGISTER_COMPLETED_REQUEST__("%7B", {oops);</script>',
      '<script id="__PWS_INITIAL_PROPS__" type="application/json">{not json</script>',
      '<script type="application/ld+json">[1,2,</script>',
      ogImage(pinimg("736x", HASH_A)),
    );
    expect(extractPin(html, PIN).images).toHaveLength(1);
  });
});
