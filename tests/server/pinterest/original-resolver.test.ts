import { describe, expect, it } from "vitest";
import { resolveCandidate } from "../../../src/server/infrastructure/pinterest/original-resolver.ts";
import { fakeFetch, htmlResponse, imageResponse, statusResponse } from "../../helpers/fake-fetch.ts";
import { HASH_A, pinimg } from "../../helpers/pin-page.ts";

const variantsOnly = {
  originalUrl: null,
  variantUrls: [pinimg("1200x", HASH_A), pinimg("736x", HASH_A)],
  width: null,
  height: null,
};

describe("resolveCandidate", () => {
  it("uses a known original without touching the network", async () => {
    const fake = fakeFetch({});
    const image = await resolveCandidate(
      { ...variantsOnly, originalUrl: pinimg("originals", HASH_A, "png"), width: 10, height: 20 },
      fake.fetch,
    );
    expect(image).toEqual({
      url: pinimg("originals", HASH_A, "png"),
      fallbackUrls: variantsOnly.variantUrls,
      width: 10,
      height: 20,
      isOriginal: true,
    });
    expect(fake.calls).toHaveLength(0);
  });

  it("probes the originals folder with HEAD and finds the real extension", async () => {
    const fake = fakeFetch({
      [pinimg("originals", HASH_A, "jpg")]: statusResponse(403),
      [pinimg("originals", HASH_A, "png")]: imageResponse("image/png"),
    });
    const image = await resolveCandidate(variantsOnly, fake.fetch);
    expect(image).toMatchObject({ url: pinimg("originals", HASH_A, "png"), isOriginal: true });
    expect(fake.calls.every((c) => c.init.method === "HEAD")).toBe(true);
    expect(fake.urls().every((u) => u.startsWith("https://i.pinimg.com/originals/"))).toBe(true);
  });

  it("prefers jpg when several extensions answer", async () => {
    const fake = fakeFetch({
      [pinimg("originals", HASH_A, "jpg")]: imageResponse("image/jpeg"),
      [pinimg("originals", HASH_A, "png")]: imageResponse("image/png"),
    });
    expect((await resolveCandidate(variantsOnly, fake.fetch)).url).toBe(pinimg("originals", HASH_A, "jpg"));
  });

  it("does not accept a 200 that isn't an image", async () => {
    const fake = fakeFetch({ [pinimg("originals", HASH_A, "png")]: htmlResponse("<html>") });
    expect((await resolveCandidate(variantsOnly, fake.fetch)).isOriginal).toBe(false);
  });

  it("falls back to the largest variant when no original answers", async () => {
    const image = await resolveCandidate(variantsOnly, fakeFetch({}).fetch);
    expect(image).toEqual({
      url: pinimg("1200x", HASH_A),
      fallbackUrls: [pinimg("736x", HASH_A)],
      width: null,
      height: null,
      isOriginal: false,
    });
  });

  it("throws NO_IMAGE_FOUND for an empty candidate", async () => {
    await expect(
      resolveCandidate(
        { originalUrl: null, variantUrls: [], width: null, height: null },
        fakeFetch({}).fetch,
      ),
    ).rejects.toThrow(expect.objectContaining({ code: "NO_IMAGE_FOUND" }));
  });
});
