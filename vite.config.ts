// Web build. Dev: Vite on 127.0.0.1:5173 proxies /api to the Hono server on 127.0.0.1:7410.
// Build: static files in dist/web, served by Hono under the strict CSP (no inline code, no data: fonts).

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const API_PORT = Number(process.env.PINTDOWN_PORT ?? 7410);

export default defineConfig({
  root: "src/web",
  publicDir: "../../public",
  plugins: [react(), tailwindcss()],
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    // Host stays 127.0.0.1:5173 (no changeOrigin): the API's dev-mode guard expects the Vite origin.
    proxy: { "/api": { target: `http://127.0.0.1:${API_PORT}`, changeOrigin: false } },
  },
  preview: { host: "127.0.0.1", port: 4173, strictPort: true },
  build: {
    outDir: "../../dist/web",
    emptyOutDir: true,
    // Every asset is a real file: font-src 'self' does not allow data: URLs.
    assetsInlineLimit: 0,
    // No inline polyfill script (script-src 'self').
    modulePreload: { polyfill: false },
    sourcemap: false,
    target: "es2022",
  },
});
