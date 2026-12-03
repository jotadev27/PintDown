import { ExternalLink, ImageOff } from "lucide-react";
import { useState } from "react";
import type { PinDto } from "../../../shared/api.ts";
import { ICON } from "../../components/icon.ts";
import { CarouselStrip } from "./CarouselStrip.tsx";
import { DownloadButton } from "./DownloadButton.tsx";
import type { DownloadState } from "./use-pin.ts";

export interface PinCardProps {
  readonly pin: PinDto;
  readonly selected: number;
  readonly download: DownloadState;
  readonly onSelect: (index: number) => void;
  readonly onDownload: () => void;
}

/** Built from the validated numeric ID only, never from the pasted text. */
const pinterestUrl = (id: string) => `https://www.pinterest.com/pin/${encodeURIComponent(id)}/`;

interface Size {
  readonly width: number;
  readonly height: number;
}

export function PinCard({ pin, selected, download, onSelect, onDownload }: PinCardProps) {
  const image = pin.images[selected] ?? pin.images[0];
  // Natural size of the loaded preview (the same original bytes) when Pinterest didn't report one.
  const [loaded, setLoaded] = useState<Record<number, Size>>({});
  const [failed, setFailed] = useState<Record<number, boolean>>({});
  const [avatarFailed, setAvatarFailed] = useState(false);
  if (!image) return null;

  const size: Size | null =
    image.width && image.height
      ? { width: image.width, height: image.height }
      : (loaded[image.index] ?? null);
  const title = pin.title.trim();
  const author = pin.author;

  return (
    <article className="enter grid gap-8 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] md:items-start md:gap-12">
      <div className="min-w-0">
        <div
          className={`flex items-center justify-center overflow-hidden rounded-media border border-line bg-surface ${
            loaded[image.index] ? "" : "min-h-64"
          }`}
        >
          {failed[image.index] ? (
            <div className="flex flex-col items-center gap-2 p-10 text-center text-sm text-muted">
              <ImageOff {...ICON} className="size-6" />
              The preview didn't load. You can still try the download.
            </div>
          ) : (
            <img
              key={image.index}
              src={image.preview}
              alt={title || "Pin image"}
              {...(size ? { width: size.width, height: size.height } : {})}
              decoding="async"
              onLoad={(event) => {
                const { naturalWidth: width, naturalHeight: height } = event.currentTarget;
                setLoaded((current) => ({ ...current, [image.index]: { width, height } }));
              }}
              onError={() => setFailed((current) => ({ ...current, [image.index]: true }))}
              className="block h-auto max-h-[min(72vh,880px)] w-auto max-w-full"
            />
          )}
        </div>
        {pin.images.length > 1 && (
          <CarouselStrip images={pin.images} selected={image.index} onSelect={onSelect} />
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-6 md:sticky md:top-8">
        <div className="flex items-center justify-between gap-3">
          {author ? (
            <div className="flex min-w-0 items-center gap-3">
              {author.avatar && !avatarFailed ? (
                <img
                  src={author.avatar}
                  alt=""
                  width={44}
                  height={44}
                  decoding="async"
                  onError={() => setAvatarFailed(true)}
                  className="size-11 shrink-0 rounded-full border border-line bg-surface object-cover"
                />
              ) : (
                <span
                  aria-hidden="true"
                  className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-surface font-semibold text-muted"
                >
                  {author.name.trim().charAt(0).toUpperCase() || "?"}
                </span>
              )}
              <div className="min-w-0">
                <p className="truncate font-medium">{author.name}</p>
                {author.username && <p className="truncate text-sm text-muted">@{author.username}</p>}
              </div>
            </div>
          ) : (
            <span />
          )}
          {/* A plain link the user opens: the page itself never loads anything from Pinterest. */}
          <a
            href={pinterestUrl(pin.id)}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Open this pin on Pinterest"
            title="Open on Pinterest"
            className="step inline-flex size-11 shrink-0 items-center justify-center rounded-control text-muted hover:bg-surface hover:text-ink"
          >
            <ExternalLink {...ICON} className="size-5" />
          </a>
        </div>

        <h2
          className={`text-2xl leading-tight font-semibold tracking-tight break-words ${title ? "" : "text-muted"}`}
        >
          {title || "Untitled pin"}
        </h2>

        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2.5 border-y border-line py-4 text-sm">
          <dt className="text-muted">Size</dt>
          <dd className="tabular-nums">
            {size ? `${size.width} × ${size.height} px` : "Shown when the image loads"}
          </dd>
          <dt className="text-muted">Source</dt>
          <dd>{image.isOriginal ? "Original upload" : "Largest size available"}</dd>
          <dt className="text-muted">Saves as</dt>
          <dd>PNG, lossless, metadata removed</dd>
          {pin.images.length > 1 && (
            <>
              <dt className="text-muted">Image</dt>
              <dd className="tabular-nums">
                {image.index + 1} of {pin.images.length}
              </dd>
            </>
          )}
        </dl>

        <DownloadButton state={download} onDownload={onDownload} />
      </div>
    </article>
  );
}
