// HTTP interface: routes, guards, headers, error mapping and (when built) the web UI.

import { serveStatic } from "@hono/node-server/serve-static";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { ResolveRequestSchema } from "../../shared/api.ts";
import { ERRORS, type ErrorCode } from "../../shared/errors.ts";
import type { LoadedImage, PinService } from "../application/pin-service.ts";
import { DomainError, isDomainError } from "../domain/domain-error.ts";
import { type PinId, parsePinId } from "../domain/pin.ts";
import { toPinDto } from "./pin-dto.ts";
import { type GuardOptions, requestGuard } from "./request-guard.ts";
import { securityHeaders } from "./security-headers.ts";

export interface AppOptions extends GuardOptions {
  readonly service: PinService;
  /** Built web UI folder, relative to the working directory. Omitted → API only. */
  readonly webRoot?: string;
  /** Local log sink; defaults to stderr. Never sent anywhere. */
  readonly log?: (line: string) => void;
}

const MAX_BODY_BYTES = 4 * 1024;
const IMAGE_INDEX = /^\d{1,3}$/;
const NO_STORE = { "Cache-Control": "no-store" } as const;

export function createApp(options: AppOptions): Hono {
  const log = options.log ?? ((line: string) => console.error(line));
  const { service } = options;
  const app = new Hono();

  app.use("*", securityHeaders());
  app.use("*", requestGuard(options));
  app.use(
    "/api/*",
    bodyLimit({
      maxSize: MAX_BODY_BYTES,
      onError: () => {
        throw new DomainError("BAD_REQUEST", "body too large");
      },
    }),
  );

  // ── API ──────────────────────────────────────────────────────────────────────

  app.post("/api/resolve", async (c) => {
    const body = await c.req.json().catch(() => {
      throw new DomainError("BAD_REQUEST", "body is not JSON");
    });
    const request = ResolveRequestSchema.safeParse(body);
    if (!request.success) throw new DomainError("BAD_REQUEST", "invalid resolve request");
    const pin = await service.resolve(request.data.url);
    return c.json(toPinDto(pin), 200, NO_STORE);
  });

  app.get("/api/pins/:id/preview", async (c) => {
    const image = await service.preview(pinIdParam(c), indexParam(c));
    return imageResponse(image.bytes, {
      ...imageHeaders(image),
      "Content-Disposition": "inline",
      "Cache-Control": "private, max-age=900",
    });
  });

  app.get("/api/pins/:id/download", async (c) => {
    const file = await service.downloadPng(pinIdParam(c), indexParam(c));
    return imageResponse(file.png, {
      "Content-Type": "image/png",
      // The filename is built from digits only: no quoting or encoding issues.
      "Content-Disposition": `attachment; filename="${file.filename}"`,
      "X-Image-Width": String(file.width),
      "X-Image-Height": String(file.height),
      "X-Image-Original": String(file.isOriginal),
      ...NO_STORE,
    });
  });

  app.get("/api/pins/:id/avatar", async (c) => {
    const image = await service.avatar(pinIdParam(c));
    return imageResponse(image.bytes, { ...imageHeaders(image), "Cache-Control": "private, max-age=3600" });
  });

  app.all("/api/*", () => {
    throw new DomainError("NOT_FOUND", "unknown API route");
  });

  // ── Web UI ───────────────────────────────────────────────────────────────────

  if (options.webRoot) {
    const root = options.webRoot;
    // Never serve dotfiles or macOS "._*" metadata files that sit next to the build.
    app.use("*", async (c, next) => {
      if (/(?:^|\/)\./.test(c.req.path)) throw new DomainError("NOT_FOUND", "hidden file");
      await next();
    });
    app.use("*", serveStatic({ root }));
    app.get("*", serveStatic({ root, path: "index.html" })); // single-page app fallback
  } else {
    app.get("/", (c) => c.text("PintDown API is running. Build the web UI with: pnpm build", 200, NO_STORE));
  }

  app.notFound(() => {
    throw new DomainError("NOT_FOUND", "no route");
  });

  app.onError((error, c) => {
    const code: ErrorCode = isDomainError(error) ? error.code : "INTERNAL";
    if (code === "INTERNAL")
      log(`[INTERNAL] ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
    else log(`[${code}] ${error.message}`);
    const { status, message } = ERRORS[code];
    return c.json({ error: { code, message } }, status as ContentfulStatusCode, NO_STORE);
  });

  return app;
}

function pinIdParam(c: Context): PinId {
  const id = parsePinId(c.req.param("id") ?? "");
  if (!id) throw new DomainError("BAD_REQUEST", "invalid pin id");
  return id;
}

function indexParam(c: Context): number {
  const raw = c.req.query("i") ?? "0";
  if (!IMAGE_INDEX.test(raw)) throw new DomainError("BAD_REQUEST", "invalid image index");
  return Number(raw);
}

function imageHeaders(image: LoadedImage): Record<string, string> {
  return {
    // From the decoded format, never from Pinterest's Content-Type.
    "Content-Type": image.info.mimeType,
    "X-Image-Width": String(image.info.width),
    "X-Image-Height": String(image.info.height),
    "X-Image-Original": String(image.isOriginal),
  };
}

function imageResponse(bytes: Uint8Array, headers: Record<string, string>): Response {
  // A view over the same memory (no copy); Response wants an ArrayBuffer-backed array.
  const body = new Uint8Array(bytes.buffer as ArrayBuffer, bytes.byteOffset, bytes.byteLength);
  return new Response(body, {
    status: 200,
    headers: { ...headers, "Content-Length": String(bytes.byteLength) },
  });
}
