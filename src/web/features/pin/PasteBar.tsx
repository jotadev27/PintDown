import { CircleAlert, ClipboardPaste, Link2, X } from "lucide-react";
import { type FormEvent, Fragment, useEffect, useId, useRef, useState } from "react";
import { MAX_INPUT_LENGTH } from "../../../shared/api.ts";
import { Button } from "../../components/Button.tsx";
import { ICON } from "../../components/icon.ts";
import { Spinner } from "../../components/Spinner.tsx";
import type { UiError } from "../../lib/api.ts";
import { currentPlatform, pasteKeys } from "../../lib/platform.ts";

export interface PasteBarProps {
  readonly busy: boolean;
  readonly error: UiError | null;
  /** Called only on "Get image" (button or Enter). Pasting never submits by itself. */
  readonly onSubmit: (input: string) => void;
  readonly onClear: () => void;
}

const isEditable = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement);

function Keys({ keys }: { readonly keys: readonly string[] }) {
  return (
    <span className="inline-flex items-center gap-1 align-middle">
      {keys.map((key, i) => (
        <Fragment key={key}>
          {i > 0 && <span aria-hidden="true">+</span>}
          <kbd className="inline-flex min-w-6 items-center justify-center rounded-md border border-line-strong bg-surface px-1.5 font-sans text-xs font-medium text-ink">
            {key}
          </kbd>
        </Fragment>
      ))}
    </span>
  );
}

export function PasteBar({ busy, error, onSubmit, onClear }: PasteBarProps) {
  const [value, setValue] = useState("");
  const [clipboardBlocked, setClipboardBlocked] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const errorId = useId();
  const [keys] = useState(() => pasteKeys(currentPlatform()));

  const fill = (text: string) => {
    setValue(text.trim().slice(0, MAX_INPUT_LENGTH));
    setClipboardBlocked(false);
    input.current?.focus();
  };

  // A paste anywhere on the page lands in the field. Submitting stays the user's choice.
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      if (isEditable(event.target)) return;
      const text = event.clipboardData?.getData("text") ?? "";
      if (!text.trim()) return;
      event.preventDefault();
      fill(text);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  });

  const pasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text.trim()) {
        fill(text);
        return;
      }
    } catch {
      // Clipboard access denied or unavailable: fall back to the keyboard.
    }
    setClipboardBlocked(true);
    input.current?.focus();
  };

  const clear = () => {
    setValue("");
    setClipboardBlocked(false);
    onClear();
    input.current?.focus();
  };

  const onFormSubmit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit(value);
  };

  return (
    <form onSubmit={onFormSubmit} noValidate className="w-full">
      <label htmlFor="pin-link" className="sr-only">
        Pin link
      </label>
      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative min-w-0 flex-1">
          <Link2
            {...ICON}
            className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted"
          />
          <input
            ref={input}
            id="pin-link"
            type="text"
            inputMode="url"
            enterKeyHint="go"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            // biome-ignore lint/a11y/noAutofocus: the whole page is this one field.
            autoFocus
            maxLength={MAX_INPUT_LENGTH}
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder="Paste a pin link"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : hintId}
            className={`h-14 w-full rounded-control border border-line-strong bg-paper pl-12 text-base text-ink transition-colors placeholder:text-muted hover:border-ink focus:border-accent focus-visible:outline-offset-0 aria-invalid:border-danger ${
              value ? "pr-36" : "pr-28"
            }`}
          />
          <div className="absolute top-1/2 right-1.5 flex -translate-y-1/2 items-center gap-0.5">
            {value && (
              <button
                type="button"
                onClick={clear}
                aria-label="Clear link"
                title="Clear link"
                className="step inline-flex size-11 items-center justify-center rounded-[8px] text-muted hover:bg-surface hover:text-ink"
              >
                <X {...ICON} className="size-5" />
              </button>
            )}
            <button
              type="button"
              onClick={pasteFromClipboard}
              className="step inline-flex h-11 items-center gap-1.5 rounded-[8px] px-3 text-sm font-medium text-muted hover:bg-surface hover:text-ink"
            >
              <ClipboardPaste {...ICON} className="size-4" />
              Paste
            </button>
          </div>
        </div>
        <Button type="submit" disabled={busy} className="h-14 text-base sm:w-auto">
          {busy ? (
            <>
              <Spinner /> Getting image
            </>
          ) : (
            "Get image"
          )}
        </Button>
      </div>

      {error ? (
        <p
          id={errorId}
          role="alert"
          className="mt-3 flex items-start gap-2 rounded-control bg-danger-surface px-3.5 py-2.5 text-sm text-danger"
        >
          <CircleAlert {...ICON} className="mt-0.5 size-4 shrink-0" />
          {error.message}
        </p>
      ) : (
        <p
          id={hintId}
          className="mt-3 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-muted"
          aria-live="polite"
        >
          {clipboardBlocked ? (
            keys ? (
              <>
                Clipboard access is blocked, click the field and press <Keys keys={keys} />
              </>
            ) : (
              "Clipboard access is blocked, long-press the field and choose Paste"
            )
          ) : keys ? (
            <>
              Works with pinterest.com and pin.it links, press <Keys keys={keys} /> anywhere to paste
            </>
          ) : (
            "Works with pinterest.com and pin.it links"
          )}
        </p>
      )}
    </form>
  );
}
