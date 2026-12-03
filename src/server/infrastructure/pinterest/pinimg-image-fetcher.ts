// ImageFetcher for i.pinimg.com. The upstream Content-Type is not trusted; the codec decides what
// the bytes are.

import type { ImageFetcher } from "../../application/ports.ts";
import { type FetchLike, safeFetch } from "../http/safe-fetch.ts";
import { IMAGE_HEADERS, LIMITS } from "./config.ts";
import { isImageHost } from "./hosts.ts";

export function createPinimgImageFetcher(fetchImpl: FetchLike): ImageFetcher {
  return {
    async fetch(url) {
      const response = await safeFetch(
        url,
        {
          allowHost: isImageHost,
          timeoutMs: LIMITS.imageTimeoutMs,
          maxRedirects: 2,
          maxBytes: LIMITS.maxImageBytes,
          tooLargeCode: "IMAGE_TOO_LARGE",
          headers: IMAGE_HEADERS,
        },
        fetchImpl,
      );
      return response.status === 200
        ? { ok: true, bytes: response.body }
        : { ok: false, status: response.status };
    },
  };
}
