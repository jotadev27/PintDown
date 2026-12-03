import { describe, expect, it } from "vitest";
import {
  buildCandidate,
  candidatesByImage,
  findOriginalInHtml,
  originalUrlFor,
  parsePinimgUrl,
  sizeRank,
} from "../../../src/server/infrastructure/pinterest/extract/pinimg.ts";
import { HASH_A, HASH_B, pinimg } from "../../helpers/pin-page.ts";

const hashPath = (hash: string) => `${hash.slice(0, 2)}/${hash.slice(2, 4)}/${hash.slice(4, 6)}/${hash}`;

describe("pinimg URLs", () => {
  it("parses size, hash path and extension", () => {
    expect(parsePinimgUrl(pinimg("736x", HASH_A))).toEqual({
      size: "736x",
      hashPath: hashPath(HASH_A),
      ext: "jpg",
    });
    expect(parsePinimgUrl(pinimg("originals", HASH_A, "png"))?.size).toBe("originals");
  });

  it.each([
    ["http://i.pinimg.com/736x/a1/b2/c3/a1b2c3d4e5f60718293a4b5c6d7e8f90.jpg"],
    ["https://evil.test/736x/a1/b2/c3/a1b2c3d4e5f60718293a4b5c6d7e8f90.jpg"],
    ["https://i.pinimg.com/736x/../../etc/passwd"],
    ["https://i.pinimg.com/736x/a1/b2/c3/a1b2c3d4e5f60718293a4b5c6d7e8f90.svg"],
  ])("rejects %s", (url) => {
    expect(parsePinimgUrl(url)).toBeNull();
  });

  it("ranks originals above every resized size", () => {
    const sizes = ["236x", "originals", "736x", "1200x", "600x315", "60x60"];
    expect([...sizes].sort((a, b) => sizeRank(b) - sizeRank(a))).toEqual([
      "originals",
      "1200x",
      "736x",
      "600x315",
      "236x",
      "60x60",
    ]);
  });

  it("builds originals URLs only from valid hash paths", () => {
    expect(originalUrlFor(hashPath(HASH_A), "png")).toBe(pinimg("originals", HASH_A, "png"));
    expect(() => originalUrlFor("../../x", "png")).toThrow();
  });
});

describe("buildCandidate", () => {
  it("keeps the original, sorts variants largest first, drops duplicates and foreign hosts", () => {
    const candidate = buildCandidate([
      { url: pinimg("236x", HASH_A) },
      { url: pinimg("originals", HASH_A, "png"), width: 1672, height: 941 },
      { url: pinimg("1200x", HASH_A) },
      { url: pinimg("236x", HASH_A) },
      { url: "https://evil.test/x.png" },
    ]);
    expect(candidate).toEqual({
      originalUrl: pinimg("originals", HASH_A, "png"),
      variantUrls: [pinimg("1200x", HASH_A), pinimg("236x", HASH_A)],
      width: 1672,
      height: 941,
    });
  });

  it("prefers an originals entry that reports its size", () => {
    const candidate = buildCandidate([
      { url: pinimg("originals", HASH_A, "png") },
      { url: pinimg("originals", HASH_A, "png"), width: 800, height: 600 },
    ]);
    expect(candidate).toMatchObject({ width: 800, height: 600 });
  });

  it("returns null when nothing is on the Pinterest CDN", () => {
    expect(buildCandidate([{ url: "https://evil.test/x.png" }])).toBeNull();
  });

  it("groups refs per image", () => {
    const candidates = candidatesByImage([
      { url: pinimg("736x", HASH_A) },
      { url: pinimg("736x", HASH_B) },
      { url: pinimg("originals", HASH_A, "jpg") },
    ]);
    expect(candidates.map((c) => c.originalUrl)).toEqual([pinimg("originals", HASH_A, "jpg"), null]);
  });
});

describe("findOriginalInHtml", () => {
  it("finds the original with its real extension", () => {
    const html = `junk "${pinimg("originals", HASH_B, "webp")}" ${pinimg("originals", HASH_A, "png")} junk`;
    expect(findOriginalInHtml(html, hashPath(HASH_A))).toBe(pinimg("originals", HASH_A, "png"));
  });

  it("ignores invalid hash paths", () => {
    expect(findOriginalInHtml("anything", ".*")).toBeNull();
  });
});
