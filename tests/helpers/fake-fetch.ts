// Offline stand-in for `fetch`: routes by exact URL, records every call. Unknown URLs get 404.

import type { FetchLike } from "../../src/server/infrastructure/http/safe-fetch.ts";

export type Handler = (init: RequestInit) => Response | Promise<Response>;

export interface Call {
  readonly url: string;
  readonly init: RequestInit;
}

export interface FakeFetch {
  readonly fetch: FetchLike;
  readonly calls: Call[];
  readonly urls: () => string[];
}

export function fakeFetch(routes: Readonly<Record<string, Handler>>): FakeFetch {
  const calls: Call[] = [];
  const fetch: FetchLike = async (url, init) => {
    calls.push({ url, init });
    const handler = routes[url];
    return handler ? handler(init) : new Response(null, { status: 404 });
  };
  return { fetch, calls, urls: () => calls.map((c) => c.url) };
}

export const htmlResponse =
  (body: string, status = 200) =>
  () =>
    new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8" } });

export const redirectTo =
  (location: string, status = 302) =>
  () =>
    new Response(null, { status, headers: { location } });

export const imageResponse =
  (contentType = "image/png", status = 200) =>
  () =>
    new Response(status === 200 ? new Uint8Array([137, 80, 78, 71]) : null, {
      status,
      headers: { "content-type": contentType },
    });

export const statusResponse =
  (status: number, headers: Record<string, string> = {}) =>
  () =>
    new Response(null, { status, headers });

/** Rejects the way Node's fetch does when DNS fails. */
export const offline = () => () =>
  Promise.reject(
    new TypeError("fetch failed", { cause: Object.assign(new Error("getaddrinfo"), { code: "ENOTFOUND" }) }),
  );
