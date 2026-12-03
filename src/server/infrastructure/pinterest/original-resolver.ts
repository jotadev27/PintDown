// Turns an extracted candidate into a final image URL:
//   1. the original named by the page, else
//   2. the original found by probing /originals/<hash>.{jpg,png,webp,gif} (the extension can't be
//      guessed: a wrong one returns 403), else
//   3. the largest resized variant, flagged isOriginal: false.

import { DomainError } from "../../domain/domain-error.ts";
import type { PinImage } from "../../domain/pin.ts";
import { discardBody, type FetchLike, fetchOnce } from "../http/safe-fetch.ts";
import { IMAGE_HEADERS, LIMITS } from "./config.ts";
import { hashPathOf, originalUrlFor } from "./extract/pinimg.ts";
import type { ImageCandidate } from "./extract/types.ts";
import { isImageHost } from "./hosts.ts";

const PROBE_EXTENSIONS = ["jpg", "png", "webp", "gif"] as const;

export async function resolveCandidate(candidate: ImageCandidate, fetchImpl: FetchLike): Promise<PinImage> {
  if (candidate.originalUrl) {
    return {
      url: candidate.originalUrl,
      fallbackUrls: candidate.variantUrls,
      width: candidate.width,
      height: candidate.height,
      isOriginal: true,
    };
  }

  const hash = hashPathOf(candidate);
  const probed = hash ? await probeOriginal(hash, fetchImpl) : null;
  if (probed) {
    return { url: probed, fallbackUrls: candidate.variantUrls, width: null, height: null, isOriginal: true };
  }

  const [largest, ...rest] = candidate.variantUrls;
  if (!largest) throw new DomainError("NO_IMAGE_FOUND", "candidate has no usable URL");
  return { url: largest, fallbackUrls: rest, width: null, height: null, isOriginal: false };
}

/** HEADs every extension in parallel and returns the first (in priority order) that exists. */
async function probeOriginal(hashPath: string, fetchImpl: FetchLike): Promise<string | null> {
  const found = await Promise.all(
    PROBE_EXTENSIONS.map(async (ext) => {
      const url = originalUrlFor(hashPath, ext);
      try {
        const response = await fetchOnce(
          url,
          {
            allowHost: isImageHost,
            method: "HEAD",
            timeoutMs: LIMITS.probeTimeoutMs,
            headers: IMAGE_HEADERS,
          },
          fetchImpl,
        );
        await discardBody(response);
        const isImage = (response.headers.get("content-type") ?? "").startsWith("image/");
        return response.status === 200 && isImage ? url : null;
      } catch {
        return null; // a failed probe only means "not this extension"
      }
    }),
  );
  return found.find((url) => url !== null) ?? null;
}
