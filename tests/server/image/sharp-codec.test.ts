import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { createSharpCodec, sniffFormat } from "../../../src/server/infrastructure/image/sharp-codec.ts";

const code = (code: string) => expect.objectContaining({ code });
const codec = createSharpCodec();

/** Deterministic, non-flat pixels so any lossy step or resize would change them. */
function pattern(width: number, height: number, channels: 1 | 3 | 4): Buffer {
  const data = Buffer.alloc(width * height * channels);
  for (let i = 0; i < data.length; i++) data[i] = (i * 37 + (i >> 3)) % 256;
  return data;
}

const image = (width: number, height: number, channels: 1 | 3 | 4 = 3) =>
  sharp(pattern(width, height, channels), { raw: { width, height, channels } });

/** Pixels exactly as stored (no colour conversion). */
const pixels = (bytes: Uint8Array) => sharp(bytes).keepIccProfile().raw().toBuffer();

describe("sniffFormat", () => {
  it("recognises the four accepted signatures", async () => {
    expect(sniffFormat(await image(4, 4).jpeg().toBuffer())).toBe("jpeg");
    expect(sniffFormat(await image(4, 4).png().toBuffer())).toBe("png");
    expect(sniffFormat(await image(4, 4).webp().toBuffer())).toBe("webp");
    expect(sniffFormat(await image(4, 4).gif().toBuffer())).toBe("gif");
  });

  it("returns null for everything else", async () => {
    expect(sniffFormat(await image(4, 4).tiff().toBuffer())).toBeNull();
    expect(sniffFormat(Buffer.from("<svg/>"))).toBeNull();
    expect(sniffFormat(Buffer.from("RIFF\0\0\0\0WAVEfmt "))).toBeNull();
    expect(sniffFormat(Uint8Array.of(0xff, 0xd8))).toBeNull();
    expect(sniffFormat(new Uint8Array())).toBeNull();
  });
});

describe("sharp codec: inspect", () => {
  it.each([
    ["jpeg", () => image(30, 20).jpeg().toBuffer()],
    ["png", () => image(30, 20).png().toBuffer()],
    ["webp", () => image(30, 20).webp().toBuffer()],
    ["gif", () => image(30, 20).gif().toBuffer()],
  ] as const)("reads %s format and size", async (format, build) => {
    const info = await codec.inspect(await build());
    expect(info).toEqual({ format, mimeType: `image/${format}`, width: 30, height: 20 });
  });

  it("rejects SVG even though libvips can parse it", async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>');
    await expect(codec.inspect(svg)).rejects.toThrow(code("IMAGE_DECODE_FAILED"));
    await expect(codec.toPng(svg)).rejects.toThrow(code("IMAGE_DECODE_FAILED"));
  });

  it("rejects a PNG signature in front of another format", async () => {
    const fake = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.from("<svg/>"),
    ]);
    await expect(codec.toPng(fake)).rejects.toThrow(code("IMAGE_DECODE_FAILED"));
  });

  it("rejects other formats libvips knows (TIFF)", async () => {
    const tiff = await image(10, 10).tiff().toBuffer();
    await expect(codec.inspect(tiff)).rejects.toThrow(code("IMAGE_DECODE_FAILED"));
  });

  it("rejects bytes that are not an image", async () => {
    const garbage = Buffer.from("<!DOCTYPE html><title>not an image</title>");
    await expect(codec.inspect(garbage)).rejects.toThrow(code("IMAGE_DECODE_FAILED"));
    await expect(codec.toPng(new Uint8Array())).rejects.toThrow(code("IMAGE_DECODE_FAILED"));
  });

  it("rejects truncated files instead of saving a half image", async () => {
    const jpeg = await image(64, 64).jpeg().toBuffer();
    await expect(codec.toPng(jpeg.subarray(0, jpeg.length / 2))).rejects.toThrow(code("IMAGE_DECODE_FAILED"));
  });

  it("refuses images above the pixel limit (decompression bombs)", async () => {
    const small = createSharpCodec({ maxPixels: 100 });
    const png = await image(16, 8).png().toBuffer(); // 128 px
    await expect(small.inspect(png)).rejects.toThrow(code("IMAGE_TOO_LARGE"));
    await expect(small.toPng(png)).rejects.toThrow(code("IMAGE_TOO_LARGE"));
  });
});

describe("sharp codec: toPng", () => {
  it("converts JPEG to PNG without changing a single pixel or the size", async () => {
    const jpeg = await image(41, 23).jpeg({ quality: 80 }).toBuffer();
    const out = await codec.toPng(jpeg);
    const meta = await sharp(out.png).metadata();
    expect(meta.format).toBe("png");
    expect([out.width, out.height, meta.width, meta.height]).toEqual([41, 23, 41, 23]);
    expect((await pixels(out.png)).equals(await pixels(jpeg))).toBe(true);
  });

  it("keeps transparency", async () => {
    const png = await image(12, 9, 4).png().toBuffer();
    const out = await codec.toPng(png);
    expect((await sharp(out.png).metadata()).channels).toBe(4);
    expect((await pixels(out.png)).equals(await pixels(png))).toBe(true);
  });

  it("converts lossless WebP exactly", async () => {
    const webp = await image(20, 20, 4).webp({ lossless: true }).toBuffer();
    const out = await codec.toPng(webp);
    expect((await pixels(out.png)).equals(await pixels(webp))).toBe(true);
  });

  it("keeps the ICC profile and the untouched pixels, but strips EXIF", async () => {
    const jpeg = await image(16, 8)
      .withIccProfile("p3")
      .withExif({ IFD0: { Artist: "someone", Copyright: "private" } })
      .jpeg()
      .toBuffer();
    const source = await sharp(jpeg).metadata();
    expect(source.hasProfile && source.exif !== undefined).toBe(true);

    const out = await codec.toPng(jpeg);
    const meta = await sharp(out.png).metadata();
    expect(meta.hasProfile).toBe(true);
    expect(meta.icc?.equals(source.icc ?? Buffer.alloc(0))).toBe(true);
    expect(meta.exif).toBeUndefined();
    expect((await pixels(out.png)).equals(await pixels(jpeg))).toBe(true);
  });

  it("applies EXIF orientation to the pixels", async () => {
    const jpeg = await image(40, 20).withMetadata({ orientation: 6 }).jpeg().toBuffer();
    const out = await codec.toPng(jpeg);
    expect([out.width, out.height]).toEqual([20, 40]);
    const meta = await sharp(out.png).metadata();
    expect([meta.width, meta.height, meta.orientation]).toEqual([20, 40, undefined]);
  });

  it("converts CMYK to sRGB (PNG has no CMYK)", async () => {
    const cmyk = await image(8, 8).toColourspace("cmyk").jpeg().toBuffer();
    expect((await sharp(cmyk).metadata()).space).toBe("cmyk");
    const meta = await sharp((await codec.toPng(cmyk)).png).metadata();
    expect([meta.space, meta.channels]).toEqual(["srgb", 3]);
  });

  it("keeps 16-bit sources 16-bit", async () => {
    const rgb16 = await image(8, 8).toColourspace("rgb16").png().toBuffer();
    const grey16 = await image(8, 8, 1).toColourspace("grey16").png().toBuffer();
    const rgbOut = await sharp((await codec.toPng(rgb16)).png).metadata();
    const greyOut = await sharp((await codec.toPng(grey16)).png).metadata();
    expect([rgbOut.depth, rgbOut.channels]).toEqual(["ushort", 3]);
    expect([greyOut.depth, greyOut.channels]).toEqual(["ushort", 1]);
  });

  it("saves the first frame of an animated GIF", async () => {
    const gif = await sharp(pattern(10, 20, 3), {
      raw: { width: 10, height: 20, channels: 3, pageHeight: 10 },
    })
      .gif()
      .toBuffer();
    expect((await sharp(gif, { animated: true }).metadata()).pages).toBe(2);
    const out = await codec.toPng(gif);
    expect([out.width, out.height]).toEqual([10, 10]);
  });
});
