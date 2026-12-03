import { describe, expect, it } from "vitest";
import {
  type FetchLike,
  type SafeFetchOptions,
  safeFetch,
} from "../../../src/server/infrastructure/http/safe-fetch.ts";
import { fakeFetch, htmlResponse, offline, redirectTo, statusResponse } from "../../helpers/fake-fetch.ts";

const ALLOWED = "https://allowed.test";
const options = (overrides: Partial<SafeFetchOptions> = {}): SafeFetchOptions => ({
  allowHost: (host) => host === "allowed.test" || host === "also-allowed.test",
  timeoutMs: 1_000,
  maxRedirects: 2,
  maxBytes: 1_000,
  tooLargeCode: "IMAGE_TOO_LARGE",
  sleep: async () => {},
  ...overrides,
});

const code = (code: string) => expect.objectContaining({ code });

describe("safeFetch: outbound URL checks", () => {
  it.each([
    ["http://allowed.test/x", "plain HTTP"],
    ["https://other.test/x", "host outside the allowlist"],
    ["https://user:pw@allowed.test/x", "credentials"],
    ["https://allowed.test:8443/x", "custom port"],
    ["not a url", "malformed URL"],
  ])("refuses %s (%s) without making a request", async (url) => {
    const fake = fakeFetch({});
    await expect(safeFetch(url, options(), fake.fetch)).rejects.toThrow(code("UPSTREAM_BLOCKED"));
    expect(fake.calls).toHaveLength(0);
  });

  it("sends no credentials or referrer and never lets fetch follow redirects itself", async () => {
    const fake = fakeFetch({ [`${ALLOWED}/x`]: htmlResponse("ok") });
    await safeFetch(`${ALLOWED}/x`, options(), fake.fetch);
    expect(fake.calls[0]?.init).toMatchObject({
      redirect: "manual",
      credentials: "omit",
      referrerPolicy: "no-referrer",
    });
  });
});

describe("safeFetch: redirects", () => {
  it("follows redirects between allowed hosts and re-checks each hop", async () => {
    const fake = fakeFetch({
      [`${ALLOWED}/a`]: redirectTo("https://also-allowed.test/b", 301),
      "https://also-allowed.test/b": redirectTo("/c"),
      "https://also-allowed.test/c": htmlResponse("done"),
    });
    const result = await safeFetch(`${ALLOWED}/a`, options(), fake.fetch);
    expect(new TextDecoder().decode(result.body)).toBe("done");
    expect(result.url).toBe("https://also-allowed.test/c");
  });

  it("refuses a redirect to a host outside the allowlist and never contacts it", async () => {
    const fake = fakeFetch({ [`${ALLOWED}/a`]: redirectTo("https://evil.test/steal") });
    await expect(safeFetch(`${ALLOWED}/a`, options(), fake.fetch)).rejects.toThrow(code("UPSTREAM_BLOCKED"));
    expect(fake.urls()).toEqual([`${ALLOWED}/a`]);
  });

  it("refuses a redirect to plain HTTP", async () => {
    const fake = fakeFetch({ [`${ALLOWED}/a`]: redirectTo("http://allowed.test/b") });
    await expect(safeFetch(`${ALLOWED}/a`, options(), fake.fetch)).rejects.toThrow(code("UPSTREAM_BLOCKED"));
  });

  it("maps a malformed Location header to UPSTREAM_BLOCKED", async () => {
    const fake = fakeFetch({ [`${ALLOWED}/a`]: redirectTo("https://[bad") });
    await expect(safeFetch(`${ALLOWED}/a`, options(), fake.fetch)).rejects.toThrow(code("UPSTREAM_BLOCKED"));
  });

  it("stops after maxRedirects", async () => {
    const fake = fakeFetch({
      [`${ALLOWED}/1`]: redirectTo("/2"),
      [`${ALLOWED}/2`]: redirectTo("/3"),
      [`${ALLOWED}/3`]: redirectTo("/4"),
    });
    await expect(safeFetch(`${ALLOWED}/1`, options(), fake.fetch)).rejects.toThrow(code("UPSTREAM_BLOCKED"));
    expect(fake.calls).toHaveLength(3);
  });
});

describe("safeFetch: size cap", () => {
  it("rejects early when Content-Length is over the cap", async () => {
    const fake = fakeFetch({
      [`${ALLOWED}/big`]: () => new Response("x", { headers: { "content-length": "5000" } }),
    });
    await expect(safeFetch(`${ALLOWED}/big`, options(), fake.fetch)).rejects.toThrow(code("IMAGE_TOO_LARGE"));
  });

  it("stops reading a streamed body once it passes the cap", async () => {
    let pulled = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled++;
        controller.enqueue(new Uint8Array(400));
      },
    });
    const fake = fakeFetch({ [`${ALLOWED}/stream`]: () => new Response(stream) });
    await expect(safeFetch(`${ALLOWED}/stream`, options(), fake.fetch)).rejects.toThrow(
      code("IMAGE_TOO_LARGE"),
    );
    expect(pulled).toBeLessThan(10);
  });

  it("returns the whole body when under the cap", async () => {
    const fake = fakeFetch({ [`${ALLOWED}/ok`]: () => new Response(new Uint8Array(1_000)) });
    const result = await safeFetch(`${ALLOWED}/ok`, options(), fake.fetch);
    expect(result.body.byteLength).toBe(1_000);
  });
});

describe("safeFetch: rate limits and failures", () => {
  it("retries once after 429, honouring Retry-After up to 5 s", async () => {
    let attempts = 0;
    const waits: number[] = [];
    const fake = fakeFetch({
      [`${ALLOWED}/x`]: () =>
        ++attempts === 1
          ? new Response(null, { status: 429, headers: { "retry-after": "60" } })
          : new Response("ok"),
    });
    const result = await safeFetch(
      `${ALLOWED}/x`,
      options({ sleep: async (ms) => void waits.push(ms) }),
      fake.fetch,
    );
    expect(result.status).toBe(200);
    expect(waits).toEqual([5_000]);
  });

  it("gives up with UPSTREAM_RATE_LIMITED on a second 429", async () => {
    const fake = fakeFetch({ [`${ALLOWED}/x`]: statusResponse(429) });
    await expect(safeFetch(`${ALLOWED}/x`, options(), fake.fetch)).rejects.toThrow(
      code("UPSTREAM_RATE_LIMITED"),
    );
    expect(fake.calls).toHaveLength(2);
  });

  it("reports a timeout as UPSTREAM_TIMEOUT", async () => {
    const hanging: FetchLike = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      });
    await expect(safeFetch(`${ALLOWED}/slow`, options({ timeoutMs: 20 }), hanging)).rejects.toThrow(
      code("UPSTREAM_TIMEOUT"),
    );
  });

  it("reports DNS failure as NETWORK_OFFLINE", async () => {
    const fake = fakeFetch({ [`${ALLOWED}/x`]: offline() });
    await expect(safeFetch(`${ALLOWED}/x`, options(), fake.fetch)).rejects.toThrow(code("NETWORK_OFFLINE"));
  });

  it("returns non-2xx statuses to the caller to decide", async () => {
    const fake = fakeFetch({});
    const result = await safeFetch(`${ALLOWED}/missing`, options(), fake.fetch);
    expect(result.status).toBe(404);
  });
});
