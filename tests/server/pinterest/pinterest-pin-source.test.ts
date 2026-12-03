import { describe, expect, it } from "vitest";
import { createPinterestPinSource } from "../../../src/server/infrastructure/pinterest/pinterest-pin-source.ts";
import {
  fakeFetch,
  htmlResponse,
  imageResponse,
  redirectTo,
  statusResponse,
} from "../../helpers/fake-fetch.ts";
import { fixture, HASH_A, ogImage, page, pinimg } from "../../helpers/pin-page.ts";

const REAL_ID = "100000000000000001";
const PAGE_URL = `https://www.pinterest.com/pin/${REAL_ID}/`;
const code = (code: string) => expect.objectContaining({ code });

describe("PinterestPinSource", () => {
  it("resolves a pasted link to the original image using only the pin page", async () => {
    const fake = fakeFetch({ [PAGE_URL]: htmlResponse(fixture("image-pin.relay.html")) });
    const pin = await createPinterestPinSource(fake.fetch).resolve(
      `Look at this https://es.pinterest.com/pin/${REAL_ID}/?utm_source=x`,
    );
    expect(pin).toMatchObject({
      id: REAL_ID,
      title: "mountain_lake wallpaper",
      author: { name: "Example Creator" },
      images: [
        {
          url: "https://i.pinimg.com/originals/e1/a2/b3/e1a2b3c4d5e6f708192a3b4c5d6e7f80.png",
          width: 1672,
          height: 941,
          isOriginal: true,
        },
      ],
    });
    // The server always builds the page URL itself on www.pinterest.com.
    expect(fake.urls()).toEqual([PAGE_URL]);
    expect(fake.calls[0]?.init.headers).toMatchObject({ "Accept-Language": "en-US,en;q=0.9" });
  });

  it("follows a pin.it short link first", async () => {
    const fake = fakeFetch({
      "https://pin.it/AbC123": redirectTo("https://api.pinterest.com/url_shortener/AbC123/redirect/", 308),
      "https://api.pinterest.com/url_shortener/AbC123/redirect/": redirectTo(PAGE_URL),
      [PAGE_URL]: htmlResponse(fixture("image-pin.resource.html")),
    });
    const pin = await createPinterestPinSource(fake.fetch).resolve("https://pin.it/AbC123");
    expect(pin.id).toBe(REAL_ID);
    expect(fake.urls()).toHaveLength(3);
  });

  it("probes for the original when the page names only a resized variant", async () => {
    const fake = fakeFetch({
      [PAGE_URL]: htmlResponse(page(ogImage(pinimg("736x", HASH_A)))),
      [pinimg("originals", HASH_A, "png")]: imageResponse(),
    });
    const pin = await createPinterestPinSource(fake.fetch).resolve(PAGE_URL);
    expect(pin.title).toBe("Untitled pin");
    expect(pin.images[0]).toMatchObject({ url: pinimg("originals", HASH_A, "png"), isOriginal: true });
  });

  it("rejects invalid input without any network request", async () => {
    const fake = fakeFetch({});
    await expect(createPinterestPinSource(fake.fetch).resolve("https://example.com/pin/1/")).rejects.toThrow(
      code("INVALID_URL"),
    );
    expect(fake.calls).toHaveLength(0);
  });

  it.each([
    [404, "PIN_NOT_FOUND"],
    [410, "PIN_NOT_FOUND"],
    [403, "UPSTREAM_BLOCKED"],
    [500, "UPSTREAM_BLOCKED"],
  ])("maps a pin page HTTP %i to %s", async (status, expected) => {
    const fake = fakeFetch({ [PAGE_URL]: statusResponse(status) });
    await expect(createPinterestPinSource(fake.fetch).resolve(PAGE_URL)).rejects.toThrow(code(expected));
  });

  it("maps repeated 429 to UPSTREAM_RATE_LIMITED", async () => {
    const fake = fakeFetch({ [PAGE_URL]: statusResponse(429, { "retry-after": "0" }) });
    await expect(createPinterestPinSource(fake.fetch).resolve(PAGE_URL)).rejects.toThrow(
      code("UPSTREAM_RATE_LIMITED"),
    );
  });

  it("refuses a pin page that isn't HTML", async () => {
    const fake = fakeFetch({ [PAGE_URL]: imageResponse() });
    await expect(createPinterestPinSource(fake.fetch).resolve(PAGE_URL)).rejects.toThrow(
      code("UPSTREAM_BLOCKED"),
    );
  });

  it("refuses a pin page that redirects off Pinterest", async () => {
    const fake = fakeFetch({ [PAGE_URL]: redirectTo("https://evil.test/") });
    await expect(createPinterestPinSource(fake.fetch).resolve(PAGE_URL)).rejects.toThrow(
      code("UPSTREAM_BLOCKED"),
    );
    expect(fake.urls()).toEqual([PAGE_URL]);
  });
});
