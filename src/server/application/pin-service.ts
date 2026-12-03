// Use cases: resolve a pasted link, serve a preview, produce the PNG download, serve the avatar.
// Depends only on ports; main.ts supplies the adapters.

import { DomainError } from "../domain/domain-error.ts";
import type { Pin, PinId } from "../domain/pin.ts";
import type { Cache, ImageCodec, ImageFetcher, ImageInfo, PinSource } from "./ports.ts";

export interface LoadedImage {
  readonly bytes: Uint8Array;
  readonly info: ImageInfo;
  /** False when the original stopped answering and a resized variant was served instead. */
  readonly isOriginal: boolean;
}

export interface PngFile {
  readonly png: Uint8Array;
  readonly filename: string;
  readonly width: number;
  readonly height: number;
  readonly isOriginal: boolean;
}

export interface PinService {
  resolve(input: string): Promise<Pin>;
  preview(id: PinId, index: number): Promise<LoadedImage>;
  downloadPng(id: PinId, index: number): Promise<PngFile>;
  avatar(id: PinId): Promise<LoadedImage>;
}

export interface PinServiceDeps {
  readonly pins: PinSource;
  readonly images: ImageFetcher;
  readonly codec: ImageCodec;
  readonly pinCache: Cache<PinId, Pin>;
  readonly imageCache: Cache<string, LoadedImage>;
}

/** Statuses meaning "this URL is gone, try the next size". Anything else is a real failure. */
const GONE: ReadonlySet<number> = new Set([403, 404, 410]);
/** The original plus the two largest variants is enough; smaller ones aren't worth saving. */
const MAX_FALLBACKS = 2;

export function createPinService(deps: PinServiceDeps): PinService {
  const inFlight = new Map<string, Promise<LoadedImage>>();

  const remember = (pin: Pin): Pin => {
    deps.pinCache.set(pin.id, pin);
    return pin;
  };

  const getPin = async (id: PinId): Promise<Pin> =>
    deps.pinCache.get(id) ?? remember(await deps.pins.resolveById(id));

  /** Runs `load` once per key at a time and caches its result. */
  async function loadOnce(key: string, load: () => Promise<LoadedImage>): Promise<LoadedImage> {
    const cached = deps.imageCache.get(key);
    if (cached) return cached;
    const running = inFlight.get(key);
    if (running) return running;

    const promise = load().then((loaded) => {
      deps.imageCache.set(key, loaded);
      return loaded;
    });
    inFlight.set(key, promise);
    try {
      return await promise;
    } finally {
      inFlight.delete(key);
    }
  }

  /** Tries each URL in order; moves on only when a URL is gone. */
  async function fetchFirstAvailable(urls: readonly string[]): Promise<{ bytes: Uint8Array; url: string }> {
    for (const url of urls) {
      const result = await deps.images.fetch(url);
      if (result.ok) return { bytes: result.bytes, url };
      if (!GONE.has(result.status)) throw new DomainError("UPSTREAM_BLOCKED", `image HTTP ${result.status}`);
    }
    throw new DomainError("NO_IMAGE_FOUND", "every image URL is gone");
  }

  function imageAt(pin: Pin, index: number) {
    const image = Number.isInteger(index) ? pin.images[index] : undefined;
    if (!image) throw new DomainError("BAD_REQUEST", `pin ${pin.id} has no image ${index}`);
    return image;
  }

  async function loadImage(id: PinId, index: number): Promise<LoadedImage> {
    const pin = await getPin(id);
    const image = imageAt(pin, index);
    return loadOnce(`${id}:${index}`, async () => {
      const { bytes, url } = await fetchFirstAvailable([
        image.url,
        ...image.fallbackUrls.slice(0, MAX_FALLBACKS),
      ]);
      const info = await deps.codec.inspect(bytes);
      return { bytes, info, isOriginal: image.isOriginal && url === image.url };
    });
  }

  return {
    async resolve(input) {
      return remember(await deps.pins.resolve(input));
    },

    preview: loadImage,

    async downloadPng(id, index) {
      const pin = await getPin(id);
      const loaded = await loadImage(id, index);
      const encoded = await deps.codec.toPng(loaded.bytes);
      const suffix = pin.images.length > 1 ? `-${index + 1}` : "";
      return {
        png: encoded.png,
        filename: `pintdown-${id}${suffix}.png`,
        width: encoded.width,
        height: encoded.height,
        isOriginal: loaded.isOriginal,
      };
    },

    async avatar(id) {
      const pin = await getPin(id);
      const url = pin.author?.avatarUrl;
      if (!url) throw new DomainError("NOT_FOUND", `pin ${id} has no avatar`);
      return loadOnce(`${id}:avatar`, async () => {
        const { bytes } = await fetchFirstAvailable([url]);
        return { bytes, info: await deps.codec.inspect(bytes), isOriginal: true };
      });
    },
  };
}
