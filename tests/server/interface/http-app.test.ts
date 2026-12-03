import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { LoadedImage, PinService, PngFile } from "../../../src/server/application/pin-service.ts";
import { DomainError } from "../../../src/server/domain/domain-error.ts";
import type { Pin, PinId } from "../../../src/server/domain/pin.ts";
import { createApp } from "../../../src/server/interface/http-app.ts";
import { ApiErrorSchema, PinSchema } from "../../../src/shared/api.ts";
import { ERRORS } from "../../../src/shared/errors.ts";

const ORIGIN = "http://127.0.0.1:7410";
const ID = "100000000000000001" as PinId;

const PIN: Pin = {
  id: ID,
  title: "Example pin",
  author: {
    name: "Example Creator",
    username: "example_creator",
    avatarUrl: "https://i.pinimg.com/75x75_RS/aa/bb/cc/avatar.jpg",
  },
  images: [
    {
      url: "https://i.pinimg.com/originals/aa/bb/cc/hash.jpg",
      fallbackUrls: ["https://i.pinimg.com/1200x/aa/bb/cc/hash.jpg"],
      width: 1672,
      height: 941,
      isOriginal: true,
    },
  ],
};

const LOADED: LoadedImage = {
  bytes: Uint8Array.of(255, 216, 255, 224),
  info: { format: "jpeg", mimeType: "image/jpeg", width: 1672, height: 941 },
  isOriginal: true,
};

const PNG: PngFile = {
  png: Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10),
  filename: `pintdown-${ID}.png`,
  width: 1672,
  height: 941,
  isOriginal: false,
};

function setup(overrides: Partial<PinService> = {}, webRoot?: string) {
  const calls: string[] = [];
  const logs: string[] = [];
  const service: PinService = {
    resolve: async (input) => {
      calls.push(`resolve ${input}`);
      return PIN;
    },
    preview: async (id, index) => {
      calls.push(`preview ${id} ${index}`);
      return LOADED;
    },
    downloadPng: async (id, index) => {
      calls.push(`download ${id} ${index}`);
      return PNG;
    },
    avatar: async (id) => {
      calls.push(`avatar ${id}`);
      return LOADED;
    },
    ...overrides,
  };
  const app = createApp({
    service,
    allowedHosts: ["127.0.0.1:7410", "localhost:7410"],
    allowedOrigins: [ORIGIN, "http://localhost:7410"],
    log: (line) => logs.push(line),
    ...(webRoot ? { webRoot } : {}),
  });
  const request = (path: string, init: RequestInit = {}) => app.request(`${ORIGIN}${path}`, init);
  return { request, calls, logs };
}

/** A POST as our own page sends it. */
const resolveInit = (body: unknown, headers: Record<string, string> = {}): RequestInit => ({
  method: "POST",
  headers: {
    origin: ORIGIN,
    "sec-fetch-site": "same-origin",
    "content-type": "application/json",
    ...headers,
  },
  body: typeof body === "string" ? body : JSON.stringify(body),
});

async function expectError(response: Response, code: keyof typeof ERRORS) {
  expect(response.status).toBe(ERRORS[code].status);
  const body = ApiErrorSchema.parse(await response.json());
  expect(body.error).toEqual({ code, message: ERRORS[code].message });
}

describe("http app: security headers", () => {
  it.each(["/", "/api/nope"])("sets strict headers on %s", async (path) => {
    const { request } = setup();
    const headers = (await request(path)).headers;
    const csp = headers.get("content-security-policy") ?? "";
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).not.toMatch(/unsafe-(inline|eval)/);
    expect(headers.get("x-content-type-options")).toBe("nosniff");
    expect(headers.get("referrer-policy")).toBe("no-referrer");
    expect(headers.get("cross-origin-opener-policy")).toBe("same-origin");
    expect(headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(headers.get("x-frame-options")).toBe("DENY");
    expect(headers.has("permissions-policy")).toBe(true);
  });
});

describe("http app: request guard", () => {
  it.each(["127.0.0.1:7410", "localhost:7410", "LOCALHOST:7410"])("accepts Host %s", async (host) => {
    const { request } = setup();
    expect((await request("/", { headers: { host } })).status).toBe(200);
  });

  it.each(["evil.test", "evil.test:7410", "127.0.0.1:9999", "0.0.0.0:7410", "192.168.1.5:7410"])(
    "blocks Host %s (DNS rebinding)",
    async (host) => {
      const { request, calls } = setup();
      await expectError(await request(`/api/pins/${ID}/preview`, { headers: { host } }), "FORBIDDEN_REQUEST");
      expect(calls).toEqual([]);
    },
  );

  it("blocks API calls from other websites", async () => {
    const { request, calls } = setup();
    await expectError(
      await request("/api/resolve", resolveInit({ url: "x" }, { origin: "https://evil.test" })),
      "FORBIDDEN_REQUEST",
    );
    await expectError(
      await request(`/api/pins/${ID}/download`, { headers: { "sec-fetch-site": "cross-site" } }),
      "FORBIDDEN_REQUEST",
    );
    await expectError(
      await request(`/api/pins/${ID}/preview`, { headers: { "sec-fetch-site": "same-site" } }),
      "FORBIDDEN_REQUEST",
    );
    expect(calls).toEqual([]);
  });

  it("allows opening an API URL directly (Sec-Fetch-Site: none)", async () => {
    const { request } = setup();
    expect(
      (await request(`/api/pins/${ID}/download`, { headers: { "sec-fetch-site": "none" } })).status,
    ).toBe(200);
  });

  it("blocks writes without an origin", async () => {
    const { request, calls } = setup();
    const init = resolveInit({ url: "x" });
    const headers = new Headers(init.headers);
    headers.delete("origin");
    headers.delete("sec-fetch-site");
    await expectError(await request("/api/resolve", { ...init, headers }), "FORBIDDEN_REQUEST");
    expect(calls).toEqual([]);
  });

  it("accepts a same-origin write the browser sent without Origin", async () => {
    const { request } = setup();
    const init = resolveInit({ url: "x" });
    const headers = new Headers(init.headers);
    headers.delete("origin");
    expect((await request("/api/resolve", { ...init, headers })).status).toBe(200);
  });

  it.each(["text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x", ""])(
    "blocks writes with content type %j (no preflight-free CSRF)",
    async (type) => {
      const { request, calls } = setup();
      const response = await request("/api/resolve", resolveInit({ url: "x" }, { "content-type": type }));
      await expectError(response, "FORBIDDEN_REQUEST");
      expect(calls).toEqual([]);
    },
  );
});

describe("http app: POST /api/resolve", () => {
  it("returns the pin as the shared contract, with local URLs only", async () => {
    const { request, calls } = setup();
    const response = await request("/api/resolve", resolveInit({ url: "  https://pin.it/abc  " }));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const raw = await response.text();
    expect(raw).not.toContain("pinimg");
    const pin = PinSchema.parse(JSON.parse(raw));
    expect(pin.images[0]).toEqual({
      index: 0,
      width: 1672,
      height: 941,
      isOriginal: true,
      preview: `/api/pins/${ID}/preview?i=0`,
      download: `/api/pins/${ID}/download?i=0`,
    });
    expect(pin.author?.avatar).toBe(`/api/pins/${ID}/avatar`);
    expect(calls).toEqual(["resolve https://pin.it/abc"]);
  });

  it.each([
    ["not JSON", "{url:"],
    ["missing url", {}],
    ["empty url", { url: "   " }],
    ["wrong type", { url: 42 }],
    ["extra keys", { url: "x", __proto__: { admin: true }, extra: 1 }],
    ["too long", { url: "x".repeat(2049) }],
  ])("rejects %s with 400", async (_name, body) => {
    const { request, calls } = setup();
    await expectError(await request("/api/resolve", resolveInit(body)), "BAD_REQUEST");
    expect(calls).toEqual([]);
  });

  it("rejects bodies over 4 KB", async () => {
    const { request, calls } = setup();
    await expectError(await request("/api/resolve", resolveInit({ url: "x".repeat(5000) })), "BAD_REQUEST");
    expect(calls).toEqual([]);
  });

  it("maps domain errors to their status and user message", async () => {
    const { request } = setup({
      resolve: () => Promise.reject(new DomainError("PIN_NOT_FOUND", "upstream detail")),
    });
    const response = await request("/api/resolve", resolveInit({ url: "x" }));
    await expectError(response, "PIN_NOT_FOUND");
  });

  it("hides unexpected errors behind INTERNAL and logs them locally", async () => {
    const { request, logs } = setup({
      resolve: () => Promise.reject(new Error("secret /srv/internal/path")),
    });
    const response = await request("/api/resolve", resolveInit({ url: "x" }));
    const raw = await response.clone().text();
    await expectError(response, "INTERNAL");
    expect(raw).not.toContain("secret");
    expect(logs.join("\n")).toContain("secret");
  });
});

describe("http app: image routes", () => {
  it("serves the preview with the decoded type and size headers", async () => {
    const { request, calls } = setup();
    const response = await request(`/api/pins/${ID}/preview?i=0`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/jpeg");
    expect(response.headers.get("content-disposition")).toBe("inline");
    expect(response.headers.get("content-length")).toBe("4");
    expect(response.headers.get("x-image-width")).toBe("1672");
    expect(response.headers.get("x-image-height")).toBe("941");
    expect(response.headers.get("x-image-original")).toBe("true");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(LOADED.bytes);
    expect(calls).toEqual([`preview ${ID} 0`]);
  });

  it("serves the download as a PNG attachment that is never cached", async () => {
    const { request, calls } = setup();
    const response = await request(`/api/pins/${ID}/download?i=0`);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("content-disposition")).toBe(`attachment; filename="pintdown-${ID}.png"`);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-image-original")).toBe("false");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(PNG.png);
    expect(calls).toEqual([`download ${ID} 0`]);
  });

  it("defaults the image index to 0 and serves the avatar", async () => {
    const { request, calls } = setup();
    expect((await request(`/api/pins/${ID}/download`)).status).toBe(200);
    expect((await request(`/api/pins/${ID}/avatar`)).status).toBe(200);
    expect(calls).toEqual([`download ${ID} 0`, `avatar ${ID}`]);
  });

  it.each([
    "/api/pins/abc/preview",
    "/api/pins/12%2F34/preview",
    `/api/pins/${"9".repeat(26)}/preview`,
    `/api/pins/${ID}/preview?i=-1`,
    `/api/pins/${ID}/preview?i=1.5`,
    `/api/pins/${ID}/preview?i=1000`,
    `/api/pins/${ID}/preview?i=`,
  ])("rejects %s with 400", async (path) => {
    const { request, calls } = setup();
    await expectError(await request(path), "BAD_REQUEST");
    expect(calls).toEqual([]);
  });

  it("returns 404 for unknown API routes and methods", async () => {
    const { request } = setup();
    await expectError(await request("/api/nope"), "NOT_FOUND");
    await expectError(
      await request(`/api/pins/${ID}/preview`, { method: "DELETE", ...resolveInit({}) }),
      "NOT_FOUND",
    );
  });
});

describe("http app: web UI", () => {
  const dir = mkdtempSync(join(tmpdir(), "pintdown-web-"));
  mkdirSync(join(dir, "assets"));
  writeFileSync(join(dir, "index.html"), "<!doctype html><title>PintDown</title>");
  writeFileSync(join(dir, "assets", "app.js"), "export {};");
  writeFileSync(join(dir, "assets", "._app.js"), "macOS metadata");
  writeFileSync(join(dir, ".env"), "SECRET=1");
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const webRoot = relative(process.cwd(), dir);

  it("serves built files and falls back to index.html", async () => {
    const { request } = setup({}, webRoot);
    const asset = await request("/assets/app.js");
    expect(asset.status).toBe(200);
    expect(await asset.text()).toBe("export {};");
    const page = await request("/some/client/route");
    expect(await page.text()).toContain("<title>PintDown</title>");
  });

  it.each(["/.env", "/assets/._app.js", "/%2e%2e/package.json", "/assets/%2e%2e/%2e%2e/package.json"])(
    "never serves %s",
    async (path) => {
      const { request } = setup({}, webRoot);
      const response = await request(path);
      const text = await response.text();
      expect(text).not.toContain("SECRET");
      expect(text).not.toContain("macOS metadata");
      expect(text).not.toContain('"name"');
    },
  );

  it("keeps API errors as JSON when the UI is served", async () => {
    const { request } = setup({}, webRoot);
    await expectError(await request("/api/nope"), "NOT_FOUND");
  });
});
