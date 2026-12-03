import type { PinImageDto } from "../../../shared/api.ts";

export interface CarouselStripProps {
  readonly images: readonly PinImageDto[];
  readonly selected: number;
  readonly onSelect: (index: number) => void;
}

/** Thumbnails for carousel / multi-page pins: picks which image to preview and download. */
export function CarouselStrip({ images, selected, onSelect }: CarouselStripProps) {
  return (
    <fieldset className="mt-4">
      <legend className="sr-only">Images in this pin</legend>
      <ul className="flex gap-2 overflow-x-auto pb-1">
        {images.map((image) => {
          const active = image.index === selected;
          return (
            <li key={image.index} className="shrink-0">
              <button
                type="button"
                onClick={() => onSelect(image.index)}
                aria-pressed={active}
                aria-label={`Image ${image.index + 1} of ${images.length}`}
                className={`step block size-16 overflow-hidden rounded-control border-2 bg-surface ${
                  active ? "border-accent" : "border-transparent opacity-70 hover:opacity-100"
                }`}
              >
                <img
                  src={image.preview}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className="size-full object-cover"
                />
              </button>
            </li>
          );
        })}
      </ul>
    </fieldset>
  );
}
