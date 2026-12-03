// ImageCodec on sharp (libvips). Decodes only the formats Pinterest serves; never SVG or anything
// else libvips could parse. PNG output is lossless and full size: no resize, ever.

import sharp from "sharp";
import type { EncodedPng, ImageCodec, ImageFormat, ImageInfo } from "../../application/ports.ts";
import { DomainError } from "../../domain/domain-error.ts";

/** sharp's own default (16383 × 16383): far above any Pinterest original, stops decompression bombs. */
export const DEFAULT_MAX_PIXELS = 268_402_689;

/** File signatures of the accepted formats. Checked before libvips sees a byte. */
const SIGNATURES: readonly {
  readonly format: ImageFormat;
  readonly at: number;
  readonly bytes: readonly number[];
}[] = [
  { format: "jpeg", at: 0, bytes: [0xff, 0xd8, 0xff] },
  { format: "png", at: 0, bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { format: "gif", at: 0, bytes: [0x47, 0x49, 0x46, 0x38] }, // "GIF8"
  { format: "webp", at: 8, bytes: [0x57, 0x45, 0x42, 0x50] }, // "WEBP" after "RIFF<size>"
];
const RIFF = [0x52, 0x49, 0x46, 0x46];

const startsWith = (data: Uint8Array, at: number, bytes: readonly number[]) =>
  bytes.every((byte, i) => data[at + i] === byte);

/** Format from the file signature, or null. SVG, TIFF, HEIF, PDF and the rest never reach libvips. */
export function sniffFormat(data: Uint8Array): ImageFormat | null {
  for (const { format, at, bytes } of SIGNATURES) {
    if (format === "webp" && !startsWith(data, 0, RIFF)) continue;
    if (startsWith(data, at, bytes)) return format;
  }
  return null;
}

export interface SharpCodecOptions {
  readonly maxPixels?: number;
}

interface Header extends ImageInfo {
  readonly space: string | undefined;
  readonly depth: string | undefined;
  readonly channels: number;
  readonly hasProfile: boolean;
}

export function createSharpCodec(options: SharpCodecOptions = {}): ImageCodec {
  const maxPixels = options.maxPixels ?? DEFAULT_MAX_PIXELS;
  // Don't keep decoded images in libvips' operation cache: memory goes back as soon as a request ends.
  sharp.cache(false);

  // animated: false → first frame of a GIF/WebP animation. failOn "error" rejects corrupt data.
  const open = (bytes: Uint8Array) =>
    sharp(bytes, { limitInputPixels: maxPixels, failOn: "error", animated: false });

  async function readHeader(bytes: Uint8Array): Promise<Header> {
    const sniffed = sniffFormat(bytes);
    if (!sniffed) throw new DomainError("IMAGE_DECODE_FAILED", "not a JPEG, PNG, WebP or GIF file");
    const meta = await guard(() => open(bytes).metadata());
    if (meta.format !== sniffed) {
      throw new DomainError("IMAGE_DECODE_FAILED", `signature ${sniffed} but decoded as ${meta.format}`);
    }
    const { width, height } = meta;
    if (!width || !height) throw new DomainError("IMAGE_DECODE_FAILED", "missing dimensions");
    if (width * height > maxPixels) throw new DomainError("IMAGE_TOO_LARGE", `${width}×${height}`);
    return {
      format: sniffed,
      mimeType: `image/${sniffed}`,
      width,
      height,
      space: meta.space,
      depth: meta.depth,
      channels: meta.channels ?? 3,
      hasProfile: meta.hasProfile === true,
    };
  }

  return {
    async inspect(bytes) {
      const { format, mimeType, width, height } = await readHeader(bytes);
      return { format, mimeType, width, height };
    },

    async toPng(bytes): Promise<EncodedPng> {
      const header = await readHeader(bytes);

      // Apply EXIF orientation to the pixels (a lossless reorder); EXIF itself is not copied.
      let pipeline = open(bytes).autoOrient(); // readHeader already proved the bytes open
      if (header.space === "cmyk") {
        // PNG has no CMYK: convert with the embedded profile, output plain sRGB.
        pipeline = pipeline.toColourspace("srgb");
      } else if (header.hasProfile) {
        pipeline = pipeline.keepIccProfile();
      }
      if (header.depth === "ushort") {
        // Keep 16-bit sources 16-bit.
        pipeline = pipeline.toColourspace(header.channels <= 2 ? "grey16" : "rgb16");
      }

      const { data, info } = await guard(() =>
        pipeline.png({ compressionLevel: 6, adaptiveFiltering: true }).toBuffer({ resolveWithObject: true }),
      );
      return {
        png: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
        width: info.width,
        height: info.height,
      };
    },
  };
}

/** Maps libvips failures to contract errors. Takes a thunk: sharp() itself throws synchronously (e.g. on empty input). */
async function guard<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof DomainError) throw error;
    const message = error instanceof Error ? error.message : String(error);
    if (/pixel limit/i.test(message)) throw new DomainError("IMAGE_TOO_LARGE", message, { cause: error });
    throw new DomainError("IMAGE_DECODE_FAILED", message, { cause: error });
  }
}
