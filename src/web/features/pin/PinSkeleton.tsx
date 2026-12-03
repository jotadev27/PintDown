/** Placeholder with the card's shape while the pin resolves. */
export function PinSkeleton() {
  return (
    <div aria-busy="true" className="grid gap-8 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] md:gap-12">
      <span className="sr-only" role="status">
        Getting the pin
      </span>
      <div className="skeleton aspect-[4/3] rounded-media" />
      <div className="flex flex-col gap-6" aria-hidden="true">
        <div className="flex items-center gap-3">
          <div className="skeleton size-11 rounded-full" />
          <div className="skeleton h-4 w-32 rounded" />
        </div>
        <div className="skeleton h-7 w-4/5 rounded" />
        <div className="skeleton h-24 rounded-control" />
        <div className="skeleton h-13 rounded-control" />
      </div>
    </div>
  );
}
