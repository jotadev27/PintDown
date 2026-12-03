import { describe, expect, it } from "vitest";
import { createPinService, type LoadedImage } from "../../../src/server/application/pin-service.ts";
import type {
  FetchedImage,
  ImageCodec,
  ImageFetcher,
  PinSource,
} from "../../../src/server/application/ports.ts";
import { DomainError } from "../../../src/server/domain/domain-error.ts";
import type { Pin, PinId, PinImage } from "../../../src/server/domain/pin.ts";
import { createLruCache } from "../../../src/server/infrastructure/cache/lru-cache.ts";

const code = (code: string) => expect.objectContaining({ code });
const ID = "100000000000000001" as PinId;
const ORIGINAL = "https://i.pinimg.com/originals/aa/bb/cc/hash.jpg";
const LARGE = "https://i.pinimg.com/1200x/aa/bb/cc/hash.jpg";
const MEDIUM = "https://i.pinimg.com/736x/aa/bb/cc/hash.jpg";
const SMALL = "https://i.pinimg.com/236x/aa/bb/cc/hash.jpg";
const AVATAR = "https://i.pinimg.com/75x75_RS/aa/bb/cc/avatar.jpg";

const imageOf = (url: string, fallbackUrls: string[] = [], isOriginal = true): PinImage => ({
  url,
  fallbackUrls,
  width: 1672,
  height: 941,
  isOriginal,
});

const pinWith = (images: PinImage[], avatarUrl: string | null = AVATAR): Pin => ({
  id: ID,
  title: "Example pin",
  author: { name: "Example Creator", username: "example_creator", avatarUrl },
  images,
});

/** Fake ports. `responses` maps URL → status (200 serves bytes named after the URL). */
function setup(pin: Pin, responses: Record<string, number> = {}) {
  const fetched: string[] = [];
  let resolves = 0;
  const pins: PinSource = {
    resolve: async () => {
      resolves++;
      return pin;
    },
    resolveById: async () => {
      resolves++;
      return pin;
    },
  };
  const images: ImageFetcher = {
    fetch: async (url): Promise<FetchedImage> => {
      fetched.push(url);
      const status = responses[url] ?? 200;
      return status === 200 ? { ok: true, bytes: new TextEncoder().encode(url) } : { ok: false, status };
    },
  };
  const codec: ImageCodec = {
    inspect: async () => ({ format: "jpeg", mimeType: "image/jpeg", width: 1672, height: 941 }),
    toPng: async (bytes) => ({ png: Uint8Array.of(137, ...bytes), width: 1672, height: 941 }),
  };
  const service = createPinService({
    pins,
    images,
    codec,
    pinCache: createLruCache<PinId, Pin>({ maxEntries: 10, ttlMs: 60_000 }),
    imageCache: createLruCache<string, LoadedImage>({ maxEntries: 10, ttlMs: 60_000 }),
  });
  return { service, fetched, resolves: () => resolves };
}

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

describe("pin service", () => {
  it("resolves a pin once and reuses it for previews and downloads", async () => {
    const t = setup(pinWith([imageOf(ORIGINAL)]));
    await t.service.resolve("https://www.pinterest.com/pin/100000000000000001/");
    await t.service.preview(ID, 0);
    await t.service.downloadPng(ID, 0);
    expect(t.resolves()).toBe(1);
  });

  it("downloads the original once and caches it", async () => {
    const t = setup(pinWith([imageOf(ORIGINAL, [LARGE])]));
    const preview = await t.service.preview(ID, 0);
    const file = await t.service.downloadPng(ID, 0);
    expect(text(preview.bytes)).toBe(ORIGINAL);
    expect(preview.isOriginal).toBe(true);
    expect(file).toMatchObject({
      filename: `pintdown-${ID}.png`,
      width: 1672,
      height: 941,
      isOriginal: true,
    });
    expect(t.fetched).toEqual([ORIGINAL]);
  });

  it("shares one upstream download between concurrent requests", async () => {
    const t = setup(pinWith([imageOf(ORIGINAL)]));
    await Promise.all([t.service.preview(ID, 0), t.service.preview(ID, 0), t.service.downloadPng(ID, 0)]);
    expect(t.fetched).toEqual([ORIGINAL]);
  });

  it("falls back to the largest variant when the original is gone", async () => {
    const t = setup(pinWith([imageOf(ORIGINAL, [LARGE, MEDIUM, SMALL])]), { [ORIGINAL]: 403 });
    const preview = await t.service.preview(ID, 0);
    expect(text(preview.bytes)).toBe(LARGE);
    expect(preview.isOriginal).toBe(false);
    expect((await t.service.downloadPng(ID, 0)).isOriginal).toBe(false);
  });

  it("tries at most two fallbacks, then reports no image", async () => {
    const t = setup(pinWith([imageOf(ORIGINAL, [LARGE, MEDIUM, SMALL])]), {
      [ORIGINAL]: 404,
      [LARGE]: 410,
      [MEDIUM]: 404,
    });
    await expect(t.service.preview(ID, 0)).rejects.toThrow(code("NO_IMAGE_FOUND"));
    expect(t.fetched).toEqual([ORIGINAL, LARGE, MEDIUM]);
  });

  it("stops on statuses that aren't 'gone' instead of hiding them", async () => {
    const t = setup(pinWith([imageOf(ORIGINAL, [LARGE])]), { [ORIGINAL]: 500 });
    await expect(t.service.preview(ID, 0)).rejects.toThrow(code("UPSTREAM_BLOCKED"));
    expect(t.fetched).toEqual([ORIGINAL]);
  });

  it("does not cache failures", async () => {
    const responses: Record<string, number> = { [ORIGINAL]: 500 };
    const t = setup(pinWith([imageOf(ORIGINAL)]), responses);
    await expect(t.service.preview(ID, 0)).rejects.toThrow(code("UPSTREAM_BLOCKED"));
    responses[ORIGINAL] = 200;
    expect(text((await t.service.preview(ID, 0)).bytes)).toBe(ORIGINAL);
  });

  it("marks a non-original best image as not original", async () => {
    const t = setup(pinWith([imageOf(LARGE, [], false)]));
    expect((await t.service.preview(ID, 0)).isOriginal).toBe(false);
  });

  it("numbers files of multi-image pins", async () => {
    const t = setup(pinWith([imageOf(ORIGINAL), imageOf(LARGE)]));
    expect((await t.service.downloadPng(ID, 0)).filename).toBe(`pintdown-${ID}-1.png`);
    expect((await t.service.downloadPng(ID, 1)).filename).toBe(`pintdown-${ID}-2.png`);
  });

  it.each([1, -1, 0.5, Number.NaN])("rejects image index %s", async (index) => {
    const t = setup(pinWith([imageOf(ORIGINAL)]));
    await expect(t.service.preview(ID, index)).rejects.toThrow(code("BAD_REQUEST"));
    expect(t.fetched).toEqual([]);
  });

  it("serves the author's avatar, or NOT_FOUND when there is none", async () => {
    const withAvatar = setup(pinWith([imageOf(ORIGINAL)]));
    expect(text((await withAvatar.service.avatar(ID)).bytes)).toBe(AVATAR);
    const without = setup(pinWith([imageOf(ORIGINAL)], null));
    await expect(without.service.avatar(ID)).rejects.toThrow(code("NOT_FOUND"));
  });

  it("passes pin source errors through unchanged", async () => {
    const failing = createPinService({
      pins: {
        resolve: async () => {
          throw new DomainError("PIN_NOT_FOUND");
        },
        resolveById: async () => {
          throw new DomainError("PIN_NOT_FOUND");
        },
      },
      images: { fetch: async () => ({ ok: false, status: 404 }) },
      codec: {
        inspect: async () => Promise.reject(new Error("unused")),
        toPng: async () => Promise.reject(new Error("unused")),
      },
      pinCache: createLruCache({ maxEntries: 1, ttlMs: 1 }),
      imageCache: createLruCache({ maxEntries: 1, ttlMs: 1 }),
    });
    await expect(failing.resolve("x")).rejects.toThrow(code("PIN_NOT_FOUND"));
    await expect(failing.preview(ID, 0)).rejects.toThrow(code("PIN_NOT_FOUND"));
  });
});
