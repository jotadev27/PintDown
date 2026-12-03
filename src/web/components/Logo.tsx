/** Mark + wordmark. Same geometry as public/logo.svg; uses currentColor so it follows the theme. */
export function Logo({ className = "" }: { readonly className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 text-ink ${className}`}>
      <svg
        viewBox="0 0 32 32"
        className="size-7"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.25"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M8.56 18.06A9 9 0 1 1 23.44 18.06L16 29Z" />
        <path d="M16 8.5v8.5M12.5 13.5 16 17l3.5-3.5" />
      </svg>
      <span className="text-lg font-semibold tracking-tight">PintDown</span>
    </span>
  );
}
