// Limits and request headers for talking to Pinterest. See docs/ARCHITECTURE.md → Security model.

export const LIMITS = {
  /** Pin pages are ~1.5 MB today. */
  maxPageBytes: 5 * 1024 * 1024,
  /** Far above any Pinterest original; only a safety stop against runaway downloads. */
  maxImageBytes: 150 * 1024 * 1024,
  pageTimeoutMs: 15_000,
  probeTimeoutMs: 10_000,
  /** Large originals on slow connections need longer than a page. */
  imageTimeoutMs: 60_000,
  pageMaxRedirects: 3,
  /** pin.it → api.pinterest.com → www.pinterest.com/pin/… plus room for one locale redirect. */
  shortLinkMaxHops: 4,
} as const;

/** Plain desktop browser headers. No cookies, no login, no referrer. */
export const PAGE_HEADERS: Readonly<Record<string, string>> = {
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
};

export const IMAGE_HEADERS: Readonly<Record<string, string>> = {
  "User-Agent": PAGE_HEADERS["User-Agent"] ?? "",
  Accept: "image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8",
};
