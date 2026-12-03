// State for the paste → preview → download flow. One request at a time: a new paste cancels the
// previous resolve, a new download cancels the previous one.

import { useCallback, useEffect, useRef, useState } from "react";
import type { PinDto } from "../../../shared/api.ts";
import { downloadPng, isAbort, resolvePin, saveBlob, UiError } from "../../lib/api.ts";

export type PinState =
  | { readonly status: "idle" }
  | { readonly status: "resolving" }
  | { readonly status: "ready"; readonly pin: PinDto }
  | { readonly status: "error"; readonly error: UiError };

export type DownloadState =
  | { readonly status: "idle" }
  | { readonly status: "downloading"; readonly progress: number | null }
  | { readonly status: "saved"; readonly filename: string; readonly isOriginal: boolean }
  | { readonly status: "error"; readonly error: UiError };

const SAVED_MS = 2500;

const toUiError = (error: unknown) => (error instanceof UiError ? error : new UiError("INTERNAL"));

export function usePin() {
  const [pin, setPin] = useState<PinState>({ status: "idle" });
  const [selected, setSelected] = useState(0);
  const [download, setDownload] = useState<DownloadState>({ status: "idle" });
  const resolveAbort = useRef<AbortController | null>(null);
  const downloadAbort = useRef<AbortController | null>(null);
  const savedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const resetDownload = useCallback(() => {
    downloadAbort.current?.abort();
    clearTimeout(savedTimer.current);
    setDownload({ status: "idle" });
  }, []);

  const resolve = useCallback(
    async (input: string) => {
      const text = input.trim();
      if (!text) {
        setPin({ status: "error", error: new UiError("INVALID_URL") });
        return;
      }
      resolveAbort.current?.abort();
      const controller = new AbortController();
      resolveAbort.current = controller;
      resetDownload();
      setSelected(0);
      setPin({ status: "resolving" });
      try {
        const result = await resolvePin(text, controller.signal);
        if (!controller.signal.aborted) setPin({ status: "ready", pin: result });
      } catch (error) {
        if (!isAbort(error) && !controller.signal.aborted)
          setPin({ status: "error", error: toUiError(error) });
      }
    },
    [resetDownload],
  );

  const select = useCallback(
    (index: number) => {
      resetDownload();
      setSelected(index);
    },
    [resetDownload],
  );

  const save = useCallback(async () => {
    if (pin.status !== "ready") return;
    const image = pin.pin.images[selected];
    if (!image) return;
    downloadAbort.current?.abort();
    clearTimeout(savedTimer.current);
    const controller = new AbortController();
    downloadAbort.current = controller;
    const suffix = pin.pin.images.length > 1 ? `-${selected + 1}` : "";
    setDownload({ status: "downloading", progress: null });
    try {
      const file = await downloadPng(
        image.download,
        `pintdown-${pin.pin.id}${suffix}.png`,
        (progress) => setDownload({ status: "downloading", progress }),
        controller.signal,
      );
      if (controller.signal.aborted) return;
      saveBlob(file.blob, file.filename);
      setDownload({ status: "saved", filename: file.filename, isOriginal: file.isOriginal });
      savedTimer.current = setTimeout(
        () => setDownload((current) => (current.status === "saved" ? { status: "idle" } : current)),
        SAVED_MS,
      );
    } catch (error) {
      if (!isAbort(error) && !controller.signal.aborted)
        setDownload({ status: "error", error: toUiError(error) });
    }
  }, [pin, selected]);

  useEffect(
    () => () => {
      resolveAbort.current?.abort();
      downloadAbort.current?.abort();
      clearTimeout(savedTimer.current);
    },
    [],
  );

  /** Clearing the field also clears an error about it; a loaded pin stays on screen. */
  const dismissError = useCallback(() => {
    setPin((current) => (current.status === "error" ? { status: "idle" } : current));
  }, []);

  return { pin, selected, download, resolve, select, save, dismissError };
}
