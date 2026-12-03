import { describe, expect, it } from "vitest";
import { resolveShortLink } from "../../../src/server/infrastructure/pinterest/short-link-resolver.ts";
import { fakeFetch, offline, redirectTo, statusResponse } from "../../helpers/fake-fetch.ts";

const SHORT = "https://pin.it/AbC123";
const API = "https://api.pinterest.com/url_shortener/AbC123/redirect/";
const code = (code: string) => expect.objectContaining({ code });

describe("resolveShortLink", () => {
  it("follows pin.it → api.pinterest.com → pin page and reads the ID without loading the pin page", async () => {
    const fake = fakeFetch({
      [SHORT]: redirectTo(API, 308),
      [API]: redirectTo("https://www.pinterest.com/pin/100000000000000001/sent/?invite_code=x"),
    });
    await expect(resolveShortLink(SHORT, fake.fetch)).resolves.toBe("100000000000000001");
    expect(fake.urls()).toEqual([SHORT, API]);
  });

  it("accepts regional pin URLs with a title slug", async () => {
    const fake = fakeFetch({ [SHORT]: redirectTo("https://es.pinterest.com/pin/some-title--123456789/") });
    await expect(resolveShortLink(SHORT, fake.fetch)).resolves.toBe("123456789");
  });

  it("fails when an invalid code lands on the Pinterest homepage", async () => {
    const fake = fakeFetch({ [SHORT]: redirectTo(API, 308), [API]: redirectTo("https://www.pinterest.com") });
    await expect(resolveShortLink(SHORT, fake.fetch)).rejects.toThrow(code("SHORT_LINK_FAILED"));
  });

  it("refuses to leave Pinterest and never contacts the foreign host", async () => {
    const fake = fakeFetch({ [SHORT]: redirectTo("https://evil.test/pin/123456/") });
    await expect(resolveShortLink(SHORT, fake.fetch)).rejects.toThrow(code("SHORT_LINK_FAILED"));
    expect(fake.urls()).toEqual([SHORT]);
  });

  it("fails on a non-redirect answer", async () => {
    const fake = fakeFetch({ [SHORT]: statusResponse(404) });
    await expect(resolveShortLink(SHORT, fake.fetch)).rejects.toThrow(code("SHORT_LINK_FAILED"));
  });

  it("fails on a redirect loop after the hop limit", async () => {
    const fake = fakeFetch({ [SHORT]: redirectTo(API), [API]: redirectTo(SHORT) });
    await expect(resolveShortLink(SHORT, fake.fetch)).rejects.toThrow(code("SHORT_LINK_FAILED"));
    expect(fake.calls.length).toBeLessThanOrEqual(4);
  });

  it("reports rate limiting and offline state as themselves", async () => {
    await expect(resolveShortLink(SHORT, fakeFetch({ [SHORT]: statusResponse(429) }).fetch)).rejects.toThrow(
      code("UPSTREAM_RATE_LIMITED"),
    );
    await expect(resolveShortLink(SHORT, fakeFetch({ [SHORT]: offline() }).fetch)).rejects.toThrow(
      code("NETWORK_OFFLINE"),
    );
  });
});
