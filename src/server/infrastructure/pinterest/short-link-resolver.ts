// Follows a pin.it link hop by hop (never automatically) until a pin page URL appears.
// Only pin.it and api.pinterest.com are fetched; the pin page itself is never requested here.

import { DomainError, isDomainError } from "../../domain/domain-error.ts";
import type { PinId } from "../../domain/pin.ts";
import { discardBody, type FetchLike, fetchOnce, REDIRECT_STATUSES } from "../http/safe-fetch.ts";
import { LIMITS, PAGE_HEADERS } from "./config.ts";
import { isPinterestPageHost, isShortLinkHost } from "./hosts.ts";
import { pinIdFromPath } from "./url-parser.ts";

const PASS_THROUGH: ReadonlySet<string> = new Set(["NETWORK_OFFLINE", "UPSTREAM_TIMEOUT"]);

const failed = (detail: string, cause?: unknown) =>
  new DomainError("SHORT_LINK_FAILED", detail, cause === undefined ? undefined : { cause });

export async function resolveShortLink(shortUrl: string, fetchImpl: FetchLike): Promise<PinId> {
  let url = shortUrl;

  for (let hop = 0; hop < LIMITS.shortLinkMaxHops; hop++) {
    let response: Response;
    try {
      response = await fetchOnce(
        url,
        { allowHost: isShortLinkHost, timeoutMs: LIMITS.pageTimeoutMs, headers: PAGE_HEADERS },
        fetchImpl,
      );
    } catch (error) {
      if (isDomainError(error) && PASS_THROUGH.has(error.code)) throw error;
      throw failed(`hop ${hop} refused`, error);
    }
    await discardBody(response);

    if (response.status === 429) throw new DomainError("UPSTREAM_RATE_LIMITED", url);
    const location = response.headers.get("location");
    if (!REDIRECT_STATUSES.has(response.status) || !location) throw failed(`hop ${hop}: ${response.status}`);

    let next: URL;
    try {
      next = new URL(location, url);
    } catch (error) {
      throw failed("malformed Location", error);
    }

    if (isPinterestPageHost(next.hostname)) {
      const id = pinIdFromPath(next.pathname);
      // A Pinterest page that isn't a pin (e.g. the homepage) means the code is invalid.
      if (!id) throw failed(`redirected to non-pin page ${next.pathname}`);
      return id;
    }
    if (!isShortLinkHost(next.hostname)) throw failed(`redirected off Pinterest: ${next.hostname}`);
    url = next.href;
  }

  throw failed("too many hops");
}
