// Composition root: wires adapters to ports and starts the server on the loopback interface only.
// Run: node src/server/main.ts   (env: PINTDOWN_PORT, PINTDOWN_DEV=1 for the Vite dev server)

import { existsSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { createPinService, type LoadedImage } from "./application/pin-service.ts";
import type { Pin, PinId } from "./domain/pin.ts";
import { createLruCache } from "./infrastructure/cache/lru-cache.ts";
import { createSharpCodec } from "./infrastructure/image/sharp-codec.ts";
import { createPinimgImageFetcher } from "./infrastructure/pinterest/pinimg-image-fetcher.ts";
import { createPinterestPinSource } from "./infrastructure/pinterest/pinterest-pin-source.ts";
import { createApp } from "./interface/http-app.ts";

/** Loopback only, never all interfaces: the app must not be reachable from the network. */
const HOST = "127.0.0.1";
const DEFAULT_PORT = 7410;
const VITE_DEV_PORT = 5173;
const CACHE_TTL_MS = 15 * 60 * 1000;
const IMAGE_CACHE_BYTES = 300 * 1024 * 1024;

const PROJECT_ROOT = fileURLToPath(new URL("../..", import.meta.url));
const WEB_BUILD = join(PROJECT_ROOT, "dist", "web");

function readPort(raw: string | undefined): number {
  if (raw === undefined || raw === "") return DEFAULT_PORT;
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error(`PINTDOWN_PORT must be an integer between 1024 and 65535, got "${raw}"`);
  }
  return port;
}

const port = readPort(process.env.PINTDOWN_PORT);
const dev = process.env.PINTDOWN_DEV === "1";
// In development the page comes from Vite (which proxies /api here), so its origin is allowed too.
const uiPorts = dev ? [port, VITE_DEV_PORT] : [port];

const service = createPinService({
  pins: createPinterestPinSource(fetch),
  images: createPinimgImageFetcher(fetch),
  codec: createSharpCodec(),
  pinCache: createLruCache<PinId, Pin>({ maxEntries: 200, ttlMs: CACHE_TTL_MS }),
  imageCache: createLruCache<string, LoadedImage>({
    maxEntries: 100,
    ttlMs: CACHE_TTL_MS,
    maxSize: IMAGE_CACHE_BYTES,
    sizeOf: (image) => image.bytes.byteLength,
  }),
});

const hasWebBuild = existsSync(join(WEB_BUILD, "index.html"));
const app = createApp({
  service,
  allowedHosts: uiPorts.flatMap((p) => [`127.0.0.1:${p}`, `localhost:${p}`]),
  allowedOrigins: uiPorts.flatMap((p) => [`http://127.0.0.1:${p}`, `http://localhost:${p}`]),
  ...(hasWebBuild && !dev ? { webRoot: relative(process.cwd(), WEB_BUILD) || "." } : {}),
});

const server = serve({ fetch: app.fetch, hostname: HOST, port }, (info) => {
  console.log(`PintDown running at http://${info.address}:${info.port}`);
  if (!hasWebBuild && !dev) console.log("Web UI not built yet: run pnpm build");
});

server.on("error", (error: NodeJS.ErrnoException) => {
  if (error.code === "EADDRINUSE") {
    console.error(`Port ${port} is already in use. Pick another one with PINTDOWN_PORT=<port>.`);
  } else {
    console.error(error);
  }
  process.exit(1);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}
