// Protects a server listening on 127.0.0.1 from the rest of the browser:
//  - Host allowlist: a DNS-rebinding page (evil.test resolving to 127.0.0.1) sends Host: evil.test.
//  - Cross-site check on /api: other websites can't make the browser call our API (CSRF to localhost).
//  - Writes must be JSON: a cross-site JSON POST needs a CORS preflight, which we never grant.

import type { MiddlewareHandler } from "hono";
import { DomainError } from "../domain/domain-error.ts";

export interface GuardOptions {
  /** host:port values accepted in the Host header, e.g. "127.0.0.1:7410". */
  readonly allowedHosts: readonly string[];
  /** Exact origins accepted in the Origin header, e.g. "http://127.0.0.1:7410". */
  readonly allowedOrigins: readonly string[];
}

const SAFE_METHODS = new Set(["GET", "HEAD"]);
/** "none" = the user opened the URL directly (address bar, bookmark); "same-origin" = our page. */
const ALLOWED_FETCH_SITES = new Set(["same-origin", "none"]);

const blocked = (detail: string) => new DomainError("FORBIDDEN_REQUEST", detail);

export function requestGuard(options: GuardOptions): MiddlewareHandler {
  const hosts = new Set(options.allowedHosts.map((h) => h.toLowerCase()));
  const origins = new Set(options.allowedOrigins);

  return async (c, next) => {
    const host = (c.req.header("host") ?? new URL(c.req.url).host).toLowerCase();
    if (!hosts.has(host)) throw blocked(`host ${host}`);

    if (c.req.path.startsWith("/api/")) {
      const origin = c.req.header("origin");
      const fetchSite = c.req.header("sec-fetch-site");
      if (origin !== undefined && !origins.has(origin)) throw blocked(`origin ${origin}`);
      if (fetchSite !== undefined && !ALLOWED_FETCH_SITES.has(fetchSite))
        throw blocked(`fetch site ${fetchSite}`);

      if (!SAFE_METHODS.has(c.req.method)) {
        if (origin === undefined && fetchSite !== "same-origin") throw blocked("write without origin");
        const type = c.req.header("content-type") ?? "";
        if (!type.toLowerCase().startsWith("application/json")) throw blocked(`content type ${type}`);
      }
    }

    await next();
  };
}
