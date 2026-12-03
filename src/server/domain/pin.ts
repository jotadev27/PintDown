// Core model. Pure: no I/O, no framework imports.

declare const pinIdBrand: unique symbol;

/** Numeric Pinterest pin ID, validated. Branded so raw strings can't be passed by accident. */
export type PinId = string & { readonly [pinIdBrand]: true };

const PIN_ID_PATTERN = /^\d{1,25}$/;

export const parsePinId = (raw: string): PinId | null => (PIN_ID_PATTERN.test(raw) ? (raw as PinId) : null);

export interface PinImage {
  /** Best URL: the original upload when available. */
  readonly url: string;
  /** Smaller variants, largest first, used if the best URL stops answering. */
  readonly fallbackUrls: readonly string[];
  /** Original's pixel size when Pinterest reports it; null when unknown before download. */
  readonly width: number | null;
  readonly height: number | null;
  readonly isOriginal: boolean;
}

export interface PinAuthor {
  readonly name: string;
  readonly username: string | null;
  readonly avatarUrl: string | null;
}

export interface Pin {
  readonly id: PinId;
  readonly title: string;
  readonly author: PinAuthor | null;
  /** One entry per image; carousels and multi-page pins have several. Never empty. */
  readonly images: readonly PinImage[];
}
