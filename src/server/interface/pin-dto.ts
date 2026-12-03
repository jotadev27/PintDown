// Domain → API shape. Pinterest URLs never leave the server: the web only gets local API paths.

import type { PinDto } from "../../shared/api.ts";
import type { Pin } from "../domain/pin.ts";

export function toPinDto(pin: Pin): PinDto {
  const base = `/api/pins/${pin.id}`;
  return {
    id: pin.id,
    title: pin.title,
    author: pin.author
      ? {
          name: pin.author.name,
          username: pin.author.username,
          avatar: pin.author.avatarUrl ? `${base}/avatar` : null,
        }
      : null,
    images: pin.images.map((image, index) => ({
      index,
      width: image.width,
      height: image.height,
      isOriginal: image.isOriginal,
      preview: `${base}/preview?i=${index}`,
      download: `${base}/download?i=${index}`,
    })),
  };
}
