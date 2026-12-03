// Interfaces the application depends on. Infrastructure implements them; main.ts wires them.

import type { Pin, PinId } from "../domain/pin.ts";

export interface PinSource {
  /** Turns pasted text (pin link, pin.it link, or pin ID) into a pin with its best image URLs. */
  resolve(input: string): Promise<Pin>;
  /** Re-resolves a pin already known by ID (e.g. after its cache entry expired). */
  resolveById(id: PinId): Promise<Pin>;
}

export type FetchedImage =
  | { readonly ok: true; readonly bytes: Uint8Array }
  | { readonly ok: false; readonly status: number };

export interface ImageFetcher {
  /** Downloads image bytes from the image CDN. Non-200 answers are returned, not thrown. */
  fetch(url: string): Promise<FetchedImage>;
}

export type ImageFormat = "jpeg" | "png" | "webp" | "gif";

export interface ImageInfo {
  readonly format: ImageFormat;
  /** Derived from the decoded format, never from the upstream Content-Type. */
  readonly mimeType: `image/${ImageFormat}`;
  readonly width: number;
  readonly height: number;
}

export interface EncodedPng {
  readonly png: Uint8Array;
  readonly width: number;
  readonly height: number;
}

export interface ImageCodec {
  /** Validates the bytes are a supported, safely sized image and reads its header. */
  inspect(bytes: Uint8Array): Promise<ImageInfo>;
  /** Lossless re-encode to PNG at full size. */
  toPng(bytes: Uint8Array): Promise<EncodedPng>;
}

export interface Cache<K, V> {
  get(key: K): V | undefined;
  set(key: K, value: V): void;
  delete(key: K): void;
}
