import { afterEach, describe, expect, it, vi } from "vitest";
import { ERRORS } from "../../src/shared/errors.ts";
import { downloadPng, resolvePin, UiError } from "../../src/web/lib/api.ts";

const ID = "100000000000000001";
const PIN = {
  id: ID,
  title: "Example pin",
  author: { name: "Example Creator", username: "example_creator", avatar: `/api/pins/${ID}/avatar` },
  images: [
    {
      index: 0,
      width: 1672,
      height: 941,
      isOriginal: true,
      preview: `/api/pins/${ID}/preview?i=0`,
      download: `/api/pins/${ID}/download?i=0`,
    },
  ],
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

function stubFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return handler(url, init);
  });
  return calls;
}

const code = (code: string) => expect.objectContaining({ code });
const signal = () => new AbortController().signal;

afterEach(() => vi.unstubAllGlobals());

describe("web api: resolvePin", () => {
  it("posts JSON to the local API and returns the validated pin", async () => {
    const calls = stubFetch(() => json(PIN));
    await expect(resolvePin("https://pin.it/abc", signal())).resolves.toEqual(PIN);
    expect(calls[0]?.url).toBe("/api/resolve");
    expect(calls[0]?.init?.method).toBe("POST");
    expect(new Headers(calls[0]?.init?.headers).get("content-type")).toBe("application/json");
    expect(calls[0]?.init?.body).toBe(JSON.stringify({ url: "https://pin.it/abc" }));
  });

  it.each([
    [
      "a Pinterest image URL",
      { ...PIN, images: [{ ...PIN.images[0], preview: "https://i.pinimg.com/originals/x.jpg" }] },
    ],
    [
      "another origin",
      { ...PIN, images: [{ ...PIN.images[0], download: "//evil.test/api/pins/1/download?i=0" }] },
    ],
    ["a javascript: URL", { ...PIN, author: { ...PIN.author, avatar: "javascript:alert(1)" } }],
    [
      "a path with extra parts",
      { ...PIN, images: [{ ...PIN.images[0], preview: `/api/pins/${ID}/preview?i=0&x=1` }] },
    ],
  ])("refuses a response that points images at %s", async (_name, body) => {
    stubFetch(() => json(body));
    await expect(resolvePin("x", signal())).rejects.toThrow(code("BAD_RESPONSE"));
  });

  it("refuses responses that don't match the contract", async () => {
    stubFetch(() => json({ ...PIN, extra: true }));
    await expect(resolvePin("x", signal())).rejects.toThrow(code("BAD_RESPONSE"));
  });

  it("shows the shared message for API errors, not the server's text", async () => {
    stubFetch(() => json({ error: { code: "PIN_NOT_FOUND", message: "<b>anything</b>" } }, 404));
    const error = await resolvePin("x", signal()).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(UiError);
    expect((error as UiError).message).toBe(ERRORS.PIN_NOT_FOUND.message);
  });

  it("tells the user to start the server when it can't be reached", async () => {
    stubFetch(() => Promise.reject(new TypeError("Failed to fetch")));
    await expect(resolvePin("x", signal())).rejects.toThrow(code("SERVER_UNREACHABLE"));
    stubFetch(() => new Response("proxy error", { status: 502 })); // Vite proxy with the API down
    await expect(resolvePin("x", signal())).rejects.toThrow(code("SERVER_UNREACHABLE"));
  });

  it("lets aborts through untouched", async () => {
    stubFetch(() => Promise.reject(new DOMException("aborted", "AbortError")));
    await expect(resolvePin("x", signal())).rejects.toThrow(expect.objectContaining({ name: "AbortError" }));
  });
});

describe("web api: downloadPng", () => {
  const png = (headers: Record<string, string>) => () =>
    new Response(Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), {
      headers: { "content-type": "image/png", "content-length": "8", ...headers },
    });

  it("reads the PNG with progress and the server's filename", async () => {
    stubFetch(
      png({
        "content-disposition": `attachment; filename="pintdown-${ID}.png"`,
        "x-image-original": "false",
      }),
    );
    const progress: (number | null)[] = [];
    const file = await downloadPng(
      PIN.images[0]?.download ?? "",
      "fallback.png",
      (p) => progress.push(p),
      signal(),
    );
    expect(file.filename).toBe(`pintdown-${ID}.png`);
    expect(file.isOriginal).toBe(false);
    expect(file.blob.size).toBe(8);
    expect(file.blob.type).toBe("image/png");
    expect(progress.at(0)).toBe(0);
    expect(progress.at(-1)).toBe(1);
  });

  it("ignores a filename that isn't ours", async () => {
    stubFetch(png({ "content-disposition": 'attachment; filename="../../evil.exe"' }));
    const file = await downloadPng(`/api/pins/${ID}/download?i=0`, `pintdown-${ID}.png`, () => {}, signal());
    expect(file.filename).toBe(`pintdown-${ID}.png`);
  });

  it("refuses anything that isn't a PNG, and non-local paths", async () => {
    stubFetch(() => new Response("<html>", { headers: { "content-type": "text/html" } }));
    await expect(downloadPng(`/api/pins/${ID}/download?i=0`, "x.png", () => {}, signal())).rejects.toThrow(
      code("BAD_RESPONSE"),
    );
    const calls = stubFetch(png({}));
    await expect(
      downloadPng("https://i.pinimg.com/originals/x.png", "x.png", () => {}, signal()),
    ).rejects.toThrow(code("BAD_RESPONSE"));
    expect(calls).toEqual([]);
  });
});
