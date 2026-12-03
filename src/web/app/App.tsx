import { GitHubMark } from "../components/GitHubMark.tsx";
import { Logo } from "../components/Logo.tsx";
import { EmptyState } from "../features/pin/EmptyState.tsx";
import { PasteBar } from "../features/pin/PasteBar.tsx";
import { PinCard } from "../features/pin/PinCard.tsx";
import { PinSkeleton } from "../features/pin/PinSkeleton.tsx";
import { usePin } from "../features/pin/use-pin.ts";
import { ThemeToggle } from "./ThemeToggle.tsx";

const AUTHOR = { name: "jotadev27", url: "https://github.com/jotadev27" } as const;

export function App() {
  const { pin, selected, download, resolve, select, save, dismissError } = usePin();

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[70rem] flex-col px-5 sm:px-8">
      <header className="flex h-20 items-center justify-between">
        <Logo />
        <ThemeToggle />
      </header>

      <main className="flex-1 pb-16">
        <section aria-labelledby="page-title" className="pt-6 sm:pt-12">
          <h1
            id="page-title"
            className="max-w-[20ch] text-[2.5rem] text-balance leading-[1.04] font-semibold tracking-tight sm:text-[3.4rem]"
          >
            Save Pinterest images at full size
          </h1>
          <p className="mt-4 max-w-[48ch] text-lg leading-relaxed text-muted sm:text-xl">
            Paste a pin link and get the original upload as a lossless PNG
          </p>
          <div className="mt-8 max-w-[46rem]">
            <PasteBar
              busy={pin.status === "resolving"}
              error={pin.status === "error" ? pin.error : null}
              onSubmit={resolve}
              onClear={dismissError}
            />
          </div>
        </section>

        <section aria-label="Pin" className="mt-12 sm:mt-14">
          {pin.status === "resolving" && <PinSkeleton />}
          {pin.status === "ready" && (
            <PinCard
              key={pin.pin.id}
              pin={pin.pin}
              selected={selected}
              download={download}
              onSelect={select}
              onDownload={save}
            />
          )}
          {(pin.status === "idle" || pin.status === "error") && <EmptyState />}
        </section>
      </main>

      <footer className="flex items-center justify-between gap-4 border-t border-line py-5 text-sm text-muted">
        <span>PintDown</span>
        <a
          href={AUTHOR.url}
          target="_blank"
          rel="noopener noreferrer"
          className="step inline-flex min-h-11 items-center gap-2 rounded-control px-2 font-medium hover:text-ink"
        >
          <span>Made by</span>
          <GitHubMark className="size-4" />
          <span className="text-ink">{AUTHOR.name}</span>
        </a>
      </footer>
    </div>
  );
}
