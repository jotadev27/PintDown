import { Check, CircleAlert, Download } from "lucide-react";
import { Button } from "../../components/Button.tsx";
import { ICON } from "../../components/icon.ts";
import { Spinner } from "../../components/Spinner.tsx";
import type { DownloadState } from "./use-pin.ts";

export interface DownloadButtonProps {
  readonly state: DownloadState;
  readonly onDownload: () => void;
}

export function DownloadButton({ state, onDownload }: DownloadButtonProps) {
  const busy = state.status === "downloading";
  const percent = busy && state.progress !== null ? Math.round(state.progress * 100) : null;

  return (
    <div className="flex flex-col gap-2.5">
      <Button
        onClick={onDownload}
        disabled={busy}
        className="h-13 w-full text-base"
        aria-describedby="download-status"
      >
        {busy ? (
          <>
            <Spinner /> {percent === null ? "Preparing PNG" : `Saving ${percent}%`}
          </>
        ) : state.status === "saved" ? (
          <>
            <Check {...ICON} className="size-5" /> Saved
          </>
        ) : (
          <>
            <Download {...ICON} className="size-5" />{" "}
            {state.status === "error" ? "Try again" : "Download PNG"}
          </>
        )}
      </Button>

      {busy && (
        <div
          role="progressbar"
          aria-label="Download progress"
          aria-valuemin={0}
          aria-valuemax={100}
          {...(percent === null ? {} : { "aria-valuenow": percent })}
          className="h-1 overflow-hidden rounded-full bg-surface"
        >
          <div
            className={`h-full rounded-full bg-accent transition-[width] duration-150 ${percent === null ? "w-1/3 animate-pulse" : ""}`}
            style={percent === null ? undefined : { width: `${percent}%` }}
          />
        </div>
      )}

      <p id="download-status" aria-live="polite" className="min-h-5 text-sm">
        {state.status === "saved" && (
          <span className="text-muted">
            Saved as {state.filename}
            {state.isOriginal ? "" : ", the original is gone so this is the largest size left"}
          </span>
        )}
        {state.status === "error" && (
          <span role="alert" className="flex items-start gap-2 text-danger">
            <CircleAlert {...ICON} className="mt-0.5 size-4 shrink-0" />
            {state.error.message}
          </span>
        )}
      </p>
    </div>
  );
}
