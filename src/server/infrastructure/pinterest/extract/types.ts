// What extractors produce: candidates before any network check.

export interface ImageCandidate {
  /** i.pinimg.com/originals/… URL when the page names it; null when it must be probed. */
  readonly originalUrl: string | null;
  /** Resized variants on i.pinimg.com, largest first. */
  readonly variantUrls: readonly string[];
  /** Original's size when the page reports it. */
  readonly width: number | null;
  readonly height: number | null;
}

export interface ExtractedAuthor {
  readonly name: string;
  readonly username: string | null;
  readonly avatarUrl: string | null;
}

export interface Extraction {
  readonly title: string | null;
  readonly author: ExtractedAuthor | null;
  readonly images: readonly ImageCandidate[];
}
