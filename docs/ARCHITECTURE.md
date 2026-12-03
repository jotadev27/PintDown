# PintDown — Architecture

## 1. The problem, measured

Pinterest's own _⋯ → Download image_ saves a resized JPEG. Pinterest stores every upload in several
sizes on `i.pinimg.com`; the largest is the untouched original under `/originals/`.

Measured on `https://www.pinterest.com/pin/100000000000000001/` (2026-12-03):

| Variant                           | URL path                   | Size           | Bytes      | Format  |
| --------------------------------- | -------------------------- | -------------- | ---------- | ------- |
| What the page shows / og:image    | `/736x/…/e1a2b3….jpg`      | 736 × 414      | 50 KB      | JPEG    |
| Largest resized                   | `/1200x/…/e1a2b3….jpg`     | ≤1200 wide     | 123 KB     | JPEG    |
| **Original upload**               | `/originals/…/e1a2b3….png` | **1672 × 941** | **2.4 MB** | **PNG** |
| Original with a guessed extension | `/originals/…/e1a2b3….jpg` | —              | **403**    | —       |

Conclusions that drive the design:

- The original exists and is ~2.3× wider and ~47× more data than what Pinterest hands out.
- **The original's extension is not predictable** (here `.png`, others `.jpg`, `.webp`, `.gif`).
  It must be read from the page data, or probed in order — never guessed once.
- The pin page embeds the data in three places: JSON-LD `image`, relay JSON `images_orig`
  (`url`, `width`, `height`) and `og:image` (736x only).

> Honest limit: the original is the maximum real detail that exists. Converting to PNG keeps every
> pixel of it without another lossy step, but cannot add detail. Going beyond the original needs
> AI upscaling, which invents pixels — that is an optional, opt-in phase (see PLAN, Phase 5).

## 2. System overview

```mermaid
flowchart LR
  U[Browser<br/>React UI] -- "POST /api/resolve {url}" --> S[Hono server<br/>127.0.0.1:7410]
  U -- "GET /api/pins/:id/preview" --> S
  U -- "GET /api/pins/:id/download" --> S
  S -- "pin.it short link (HEAD/GET, manual redirect)" --> P1[pin.it]
  S -- "GET /pin/:id/ (HTML)" --> P2[www.pinterest.com]
  S -- "GET /originals/… (image bytes)" --> P3[i.pinimg.com]
  S --> C[(In-memory cache<br/>TTL 15 min)]
  S --> E[sharp<br/>PNG encoder]
```

The browser **never** talks to Pinterest. All images are proxied by the local server, so the page
keeps a strict `default-src 'self'` CSP and Pinterest gets no cookies, referrer or tracking pixels
from the UI.

## 3. Request flows

### 3.1 Resolve (paste → preview)

1. **Web** validates the pasted text locally (looks like a Pinterest link) and calls
   `POST /api/resolve { url }`.
2. **Guard middleware**: Host is localhost, request is same-origin, body ≤ 4 KB, zod-valid.
3. **url-parser** (`infrastructure/pinterest/url-parser.ts`) reduces the input to a pin ID:
   - `https://(www.|xx.)pinterest.<tld>/pin/[<slug>--]<digits>/…` → `<digits>` (tracking params dropped);
     also finds the link inside share text ("Check out this Pin! https://pin.it/…") and accepts a bare ID.
   - `https://pin.it/<code>` → **short-link resolver** follows redirects manually
     (`pin.it` → `api.pinterest.com/url_shortener/<code>/redirect/` → pin URL, ≤4 hops, each hop
     allowlisted) and reads the ID from the `Location` header without loading the pin page.
     An invalid code redirects to the Pinterest homepage → `SHORT_LINK_FAILED`.
   - Credentials, ports, look-alike hosts (`evilpinterest.com`, `pinterest.com.evil.io`) → `INVALID_URL`.
4. **Cache** hit by pin ID → return.
5. **Page fetch**: server builds `https://www.pinterest.com/pin/<id>/` itself and fetches it with
   `safeFetch` (15 s, 5 MB cap, ≤3 redirects, `text/html` only, `Accept-Language: en-US`).
6. **Extractors** (`infrastructure/pinterest/extract/`). Pinterest serves **several page variants
   for the same pin** (measured: the relay JSON appears in 1–3 blocks or not at all; the REST
   resource is present only in some), so no single source is reliable. Each extractor is
   independent and zod-validates what it reads:

   | #   | Extractor  | Reads                                                                                        | Gives                                                          |
   | --- | ---------- | -------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
   | 1   | `relay`    | `__PWS_RELAY_REGISTER_COMPLETED_REQUEST__(…)` GraphQL blocks for the pin, merged (camelCase) | originals URL ± size, carousel / story pages, video, not-found |
   | 2   | `resource` | `__PWS_INITIAL_PROPS__` → `initialReduxState.resources.PinResource` (REST, snake_case)       | same, plus a reliable size and `httpStatus: 404`               |
   | 3   | `json-ld`  | `<script type="application/ld+json">` → `image`, `headline`, `author`                        | originals URL                                                  |
   | 4   | `meta`     | `og:image` / `twitter:image`                                                                 | 736x variant (hash only)                                       |

   Combining: a video verdict from 1 or 2 → `VIDEO_PIN`; not-found from 1 or 2 with no pin data
   → `PIN_NOT_FOUND`. Images come from the first source that has any; title/author from the first
   that has them; a missing size is borrowed from another source describing the same image hash.
   **pinimg-scan** then fills any missing original from an `i.pinimg.com/originals/<hash>.<ext>`
   anywhere in the page (also inside JSON with escaped slashes).
7. **Original resolver** (`original-resolver.ts`), per image: the named original → else `HEAD`
   `/originals/<hash>.{jpg,png,webp,gif}` in parallel (a wrong extension returns 403) and take the
   first image/* 200 → else the largest variant, flagged `isOriginal: false`. Variants are kept as
   `fallbackUrls` for the download step.
8. Result cached: `{ id, title, author, images: [{ url, fallbackUrls, width, height, isOriginal }] }`.
9. Response to web (no Pinterest URLs exposed):

   ```json
   { "id": "100000000000000001", "title": "mountain_lake wallpaper",
     "author": { "name": "Example Creator", "avatar": "/api/pins/959…/avatar" },
     "images": [{ "index": 0, "width": 1672, "height": 941, "isOriginal": true,
                  "preview": "/api/pins/959…/preview?i=0" }] }
   ```

### 3.2 Preview

`GET /api/pins/:id/preview?i=0` → pin ID and index validated → cached pin (or re-resolve by ID) →
`safeFetch` the original from `i.pinimg.com` (150 MB cap, 60 s) → the codec checks the file
signature and header → sent with the **decoded** content type (Pinterest's `Content-Type` is never
trusted) and `Cache-Control: private, max-age=900`.

- If the original answers 403/404/410, the two largest variants are tried in order and the image is
  marked `isOriginal: false`. Any other status stops with `UPSTREAM_BLOCKED` (never hidden).
- Bytes are kept in a bounded LRU (100 entries, 300 MB, 15 min) and concurrent requests for the
  same image share one upstream download, so the download that usually follows does not re-fetch.
  Failures are not cached.

### 3.3 Download

`GET /api/pins/:id/download?i=0` → same image bytes → **sharp codec**
(`infrastructure/image/sharp-codec.ts`):

```ts
sniffFormat(bytes); // JPEG/PNG/WebP/GIF signature, else IMAGE_DECODE_FAILED: libvips never sees SVG, TIFF…
sharp(bytes, { limitInputPixels: 268_402_689, failOn: "error", animated: false })
  .autoOrient() // apply EXIF orientation (lossless pixel reorder)
  .keepIccProfile() // pixels untouched, profile kept; EXIF/GPS dropped (CMYK → sRGB instead)
  .png({ compressionLevel: 6, adaptiveFiltering: true }) // lossless; level only trades speed vs size
  .toBuffer();
```

- No resize, ever. Alpha preserved. 16-bit sources stay 16-bit. Verified live: the PNG of the
  sample pin decodes to exactly the pixels of Pinterest's original JPEG.
- Already-PNG sources are re-encoded too (only to strip metadata — pixels are identical).
- Animated GIF → first frame (images only, documented in the UI tooltip).
- Response: `Content-Type: image/png`,
  `Content-Disposition: attachment; filename="pintdown-<id>[-<i>].png"`.

The web fetches it as a blob (shows a spinner + bytes received), then saves via an object URL.

### 3.4 HTTP API

| Route                            | Returns                                                                                    |
| -------------------------------- | ------------------------------------------------------------------------------------------ |
| `POST /api/resolve` `{url}`      | `PinSchema` JSON (`src/shared/api.ts`); only local `/api/...` paths, never Pinterest URLs. |
| `GET /api/pins/:id/preview?i=N`  | Image bytes, decoded type, `inline`, cached 15 min.                                        |
| `GET /api/pins/:id/download?i=N` | PNG, `attachment; filename="pintdown-<id>[-<n>].png"`, `no-store`.                         |
| `GET /api/pins/:id/avatar`       | Author avatar bytes; `NOT_FOUND` when the pin has none.                                    |
| anything else under `/api/`      | `NOT_FOUND`.                                                                               |

- Image responses carry `X-Image-Width`, `X-Image-Height` and `X-Image-Original` (`true`/`false`).
- `:id` must be 1–25 digits, `i` 0–999 (default 0), the body ≤ 4 KB JSON; otherwise `BAD_REQUEST`.
- Errors are always `{ "error": { "code", "message" } }` (`ApiErrorSchema`) with the status below.
- Environment: `PINTDOWN_PORT` (1024–65535, default 7410). `PINTDOWN_DEV=1` (set by
  `pnpm dev:server`) also accepts Host/Origin of the Vite dev server on port 5173. When
  `dist/web/index.html` exists and dev mode is off, the server also serves the UI (dotfiles and
  `._*` files never served, unknown paths fall back to `index.html`).

## 4. Layers and modules

```
interface (Hono routes, middleware)
   │ calls
application (pin-service: resolve, preview, downloadPng, avatar)
   │ depends on ports ↓ (interfaces)            implemented by ↓
domain (Pin, PinId, PinImage, DomainError)   infrastructure (safeFetch, pinterest/*, image/*, cache/*)
```

Ports declared in `application/ports.ts`:

```ts
export interface PinSource {
  resolve(input: string): Promise<Pin>; // pasted text → pin
  resolveById(id: PinId): Promise<Pin>; // re-resolve after the cache expired
}
export interface ImageFetcher {
  fetch(url: string): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; status: number }>;
}
export interface ImageCodec {
  inspect(bytes: Uint8Array): Promise<ImageInfo>; // format, MIME type, size
  toPng(bytes: Uint8Array): Promise<EncodedPng>;
}
export interface Cache<K, V> {
  get(k: K): V | undefined;
  set(k: K, v: V): void;
  delete(k: K): void;
}
```

Adapters: `pinterest-pin-source.ts`, `pinimg-image-fetcher.ts`, `sharp-codec.ts`, `lru-cache.ts`.

`main.ts` is the only place that wires adapters to ports. Swapping Pinterest's parser, the cache or
the encoder touches one file. Adding a new source (e.g. board download later) is a new use case +
adapter, not edits across the codebase.

## 5. Errors and solutions

All errors carry a code from `src/shared/errors.ts`. The server maps code → HTTP status → a
short message; the web shows message + action.

| Code                    | When                                                                                                                                                                | HTTP             | What the user sees                                                      | How the system handles it                                                                           |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `INVALID_URL`           | Not a Pinterest pin / pin.it link                                                                                                                                   | 400              | "That isn't a Pinterest pin link. Copy it from the pin's Share button." | Parsed by the server only; the web never guesses.                                                   |
| `SHORT_LINK_FAILED`     | pin.it redirect chain broken, >3 hops or leaves Pinterest                                                                                                           | 422              | "This short link doesn't open a pin. Paste the full pin link instead."  | Manual redirects, allowlist each hop.                                                               |
| `PIN_NOT_FOUND`         | Deleted, private or secret-board pin. Pinterest answers **HTTP 200**; detected from relay `__typename: "PinNotFound"` or REST `httpStatus: 404` (or a real 404/410) | 404              | "This pin is private or was removed."                                   | No retry.                                                                                           |
| `VIDEO_PIN`             | Pin is a video / idea pin video                                                                                                                                     | 422              | "This pin is a video. PintDown saves images only."                      | `isVideo`/`is_video`, `videos`, or every story page video-only. Mixed story pins keep their images. |
| `NO_IMAGE_FOUND`        | Every extractor failed (Pinterest changed its page)                                                                                                                 | 502              | "Pinterest changed something. Try again later."                         | Fixture tests catch it; new extractor added without touching others.                                |
| `ORIGINAL_UNAVAILABLE`  | `/originals/` returns 403/404 for all extensions                                                                                                                    | — (not an error) | Card shows a small "Largest available" note.                            | Falls back to `1200x`, then `736x`; `isOriginal:false`.                                             |
| `UPSTREAM_RATE_LIMITED` | 429 from Pinterest                                                                                                                                                  | 503              | "Pinterest is busy. Try again in a minute."                             | One retry after `Retry-After` (≤5 s), then error.                                                   |
| `UPSTREAM_BLOCKED`      | 403 on the pin page (bot check)                                                                                                                                     | 502              | "Pinterest refused the request. Try again later."                       | Realistic desktop UA + `Accept-Language`; no cookies, no login.                                     |
| `UPSTREAM_TIMEOUT`      | No response in 15 s (pages, short links), 10 s (probes), 60 s (image bytes)                                                                                         | 504              | "Pinterest didn't answer in time."                                      | `AbortSignal.timeout`.                                                                              |
| `NETWORK_OFFLINE`       | DNS / connection error                                                                                                                                              | 503              | "No internet connection."                                               | Detected from `fetch` cause.                                                                        |
| `IMAGE_TOO_LARGE`       | >150 MB bytes or >268 MP                                                                                                                                            | 413              | "This image is too large to process safely."                            | Streaming byte counter aborts early.                                                                |
| `IMAGE_DECODE_FAILED`   | Corrupt, truncated, empty or unsupported bytes (signature not JPEG/PNG/WebP/GIF)                                                                                    | 422              | "The image file is damaged and can't be saved."                         | Signature check, then sharp with `failOn: "error"`; no partial file sent.                           |
| `BAD_REQUEST`           | Invalid body (not JSON, wrong shape, > 4 KB), pin ID or image index                                                                                                 | 400              | "Invalid request."                                                      | zod `strictObject`, route param patterns, body limit.                                               |
| `NOT_FOUND`             | Unknown route, pin without avatar, hidden file                                                                                                                      | 404              | "Not found."                                                            | —                                                                                                   |
| `FORBIDDEN_REQUEST`     | Wrong Host, cross-site Origin                                                                                                                                       | 403              | (no UI — blocked request)                                               | DNS-rebinding + CSRF guard.                                                                         |
| `INTERNAL`              | Anything unexpected                                                                                                                                                 | 500              | "Something went wrong. Try again."                                      | Logged to the local terminal (stderr) only; no stack or detail to the client.                       |

Operational issues:

| Problem                   | Solution                                                                                         |
| ------------------------- | ------------------------------------------------------------------------------------------------ |
| Port 7410 in use          | `PINTDOWN_PORT` env var; startup error names the port and the variable.                          |
| Clipboard read denied     | Paste button falls back to focusing the input with a "Press ⌘V" hint.                            |
| Huge image freezes the UI | Preview uses the browser's native decoding (`decoding="async"`), PNG work runs server-side only. |
| CMYK JPEG originals       | sharp converts to sRGB before PNG (PNG has no CMYK).                                             |
| Carousel pins             | `images[]` has every slide; thumbnail strip selects which to download.                           |

## 6. Security model

Threats for a local app and their controls:

| Threat                                                                    | Control                                                                                                                                                                                                                    |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Another website calls `http://127.0.0.1:7410/api/...` (CSRF to localhost) | `Origin`/`Sec-Fetch-Site` must be same-origin on every `/api` route; no CORS headers at all.                                                                                                                               |
| A cross-site form POST (no preflight)                                     | Non-GET `/api` requests need an `Origin` (or `Sec-Fetch-Site: same-origin`) and `application/json`, so a form or `text/plain` POST is refused. Body ≤ 4 KB.                                                                |
| DNS rebinding                                                             | `Host` header allowlist (`127.0.0.1:<port>`, `localhost:<port>`).                                                                                                                                                          |
| Exposure to the LAN                                                       | Bind `127.0.0.1` only; never `0.0.0.0`; audit script fails if found.                                                                                                                                                       |
| SSRF via pasted URL                                                       | Input reduced to a numeric ID; server builds URLs; outbound allowlist `www.pinterest.com`, regional `*.pinterest.<tld>`, `pin.it`, `i.pinimg.com`; HTTPS only; manual redirects re-checked.                                |
| Decompression bomb / memory exhaustion                                    | Byte caps while streaming, sharp pixel limit, bounded LRU cache, libvips operation cache off.                                                                                                                              |
| Parser bugs in rarely used decoders                                       | File signature must be JPEG/PNG/WebP/GIF before libvips reads a byte (no SVG/librsvg, TIFF, HEIF…); decoded format must match the signature.                                                                               |
| Tampered API response steering the browser elsewhere                      | Web client checks every response with the shared zod schemas and only accepts `/api/pins/<id>/(preview\|download\|avatar)` paths; audit check "Browser talks only to PintDown" fails on any host in web code or the build. |
| XSS from Pinterest titles                                                 | React escapes text; no raw HTML; strict CSP without `unsafe-inline` scripts.                                                                                                                                               |
| Supply-chain attack                                                       | Exact pins, lockfile, `minimumReleaseAge`, no install scripts by default, `pnpm audit`, few deps.                                                                                                                          |
| Privacy leak                                                              | No telemetry; browser never contacts Pinterest; no logs written to disk; metadata stripped from PNGs.                                                                                                                      |

### 6.1 Dependency policy

Before adding a package (`pnpm add --save-exact <pkg>`, never npm):

1. `node scripts/verify-deps.mjs <pkg>`: the version pnpm will resolve, license (MIT, ISC, Apache-2.0,
   BSD, 0BSD, MIT-0; OFL-1.1 for fonts), registry signature, provenance, install hooks and
   dependencies. The version must be at least 7 days old.
2. No install scripts unless listed in `pnpm-workspace.yaml` → `allowBuilds` (currently none).
3. `pnpm audit --prod` stays clean; `pnpm audit:all` runs everything plus `scripts/audit-local.mjs`.

`pnpm-workspace.yaml` also enforces `minimumReleaseAge` (7 days), `trustPolicy: no-downgrade`,
`blockExoticSubdeps`, `strictDepBuilds` and `engineStrict`.

## 7. Stack and why

| Concern         | Choice                                                                     | Version (2026-12-03)       | Why                                                                                                                                                     |
| --------------- | -------------------------------------------------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Runtime         | Node.js                                                                    | 26 LTS (26.13.1 installed) | LTS, native TS type stripping, built-in `fetch`.                                                                                                        |
| Package manager | pnpm                                                                       | 12.x                       | User rule; strict store, `minimumReleaseAge`, build-script allowlist.                                                                                   |
| Language        | TypeScript strict                                                          | 7.0.x                      | Type safety end to end; shared contract.                                                                                                                |
| HTTP server     | Hono + @hono/node-server                                                   | 4.13.x / 2.1.x             | Tiny, zero runtime deps, web-standard Request/Response, no telemetry. Chosen over Next.js: smaller attack surface, no telemetry, no SSR needed.         |
| Image           | sharp                                                                      | 0.35.x                     | libvips, prebuilt binaries (no install script), lossless PNG, ICC handling.                                                                             |
| Validation      | zod                                                                        | 4.x                        | One schema for server validation and web types.                                                                                                         |
| UI              | React + Vite                                                               | 19.3 / 8.4                 | Modern, fast dev server, static build served by Hono.                                                                                                   |
| Styles          | Tailwind CSS (+ @tailwindcss/vite)                                         | 4.3                        | Token-driven, no runtime.                                                                                                                               |
| Icons           | lucide-react                                                               | 1.x                        | Tree-shaken SVG icons; GitHub mark from Octicons (MIT).                                                                                                 |
| Font            | Instrument Sans Variable (OFL-1.1), `@fontsource-variable/instrument-sans` | 5.3.0                      | Distinct, readable; woff2 bundled into `dist/web`, no Google Fonts request. 0 deps, signed, provenance; OFL-1.1 allowed in `verify-deps.mjs` for fonts. |
| Lint/format     | Biome                                                                      | 2.6                        | One fast tool, no plugin sprawl.                                                                                                                        |
| Tests           | Vitest, Playwright                                                         | 5.1 / 1.65                 | Unit + offline e2e with mocked upstream.                                                                                                                |

Not used, on purpose: Next.js (telemetry, RSC attack surface), Express (more deps), axios/cheerio
(built-in `fetch` + targeted JSON extraction are enough), react-bits animated backgrounds (reads as
AI-made, against the minimal brief), any analytics or error-reporting SaaS.

## 8. UI

```
┌──────────────────────────────────────────────────────────────┐
│ [logo] PintDown                                    ◐ theme   │
│                                                              │
│  Save Pinterest images at full size.                         │
│  ┌──────────────────────────────────────┐ ┌────────────┐     │
│  │ 🔗 Paste a pin link…            [Paste]│ │ Get image  │     │
│  └──────────────────────────────────────┘ └────────────┘     │
│                                                              │
│  ┌─────────────────────────────┬───────────────────────────┐ │
│  │                             │ (avatar) Example Creator  │ │
│  │        image preview        │ mountain_lake wallpaper     │ │
│  │      (rounded, contain)     │ 1672 × 941 · original     │ │
│  │                             │                           │ │
│  │  ▢ ▢ ▢  carousel strip      │ [ ⤓ Download PNG ]        │ │
│  └─────────────────────────────┴───────────────────────────┘ │
└──────────────────────────────────────────────────────────────┘
```

- Paste flow: pasting only fills the field — ⌘V / Ctrl+V anywhere on the page, the Paste button
  (clipboard read, falls back to a keyboard hint when blocked) or the keyboard. The user always
  submits with "Get image" or Enter. A ✕ button clears the field (and an error); a loaded pin stays.
  The shortcut hint follows the OS (`lib/platform.ts`: Client Hints, then the UA string): ⌘V on
  macOS, Ctrl + V on Windows/Linux/ChromeOS, no shortcut on iOS/Android.
- Links out (opened by the user in a new tab, `rel="noopener noreferrer"`, never loaded by the
  page): the card's "Open on Pinterest" icon (`https://www.pinterest.com/pin/<id>/`, built from
  the validated ID) and the footer credit "Made by jotadev27" → `https://github.com/jotadev27`.
- Size: root font 17 px on phones, 18 px from 768 px; the layout is in rem so everything scales.
- States: idle (three facts) → resolving (skeleton card) → ready → downloading (progress bar,
  percent) → saved (check, 2.5 s, filename; a note when only the largest variant was left).
- Errors render inline (`role="alert"`) under the paste bar or the Download button. The text comes
  from `src/shared/errors.ts` by code, never from the server's body. Client-only cases:
  `SERVER_UNREACHABLE` ("start it with pnpm start"), `BAD_RESPONSE`.
- Phone: one column, image first, then author, title, details and a full-width Download button.
- Code: `src/web/app` (App, ThemeToggle), `features/pin` (PasteBar, PinCard, CarouselStrip,
  DownloadButton, PinSkeleton, EmptyState, `use-pin.ts` state machine), `components` (Button, Logo,
  Spinner), `lib/api.ts` (zod-checked client; image paths must match `/api/pins/<id>/…`; filename
  must match `pintdown-<id>[-n].png`; the PNG is fetched as a blob and saved via an object URL).
- Theme: follows the system; the toggle stores `pintdown-theme` in localStorage, applied before
  first paint by `public/theme-init.js` (an external file, since the CSP forbids inline scripts).
- Dev: `pnpm dev` runs `scripts/dev.mjs` (API with `PINTDOWN_DEV=1` + Vite on 127.0.0.1:5173,
  `/api` proxied without changing Host). Build: `pnpm build` → `dist/web` with no inline code, no
  data: fonts, no modulepreload polyfill; `pnpm start` serves it.
- Tokens: `--paper #FAFAF7`, `--ink #161615`, `--muted #6B6A66`, `--line #E6E4DE`,
  `--accent #2E6A4F` (moss); dark: `--paper #111110`, `--ink #F1F0EB`, `--line #2A2A28`,
  `--accent #6FBF97`. Radius 14 px on media, 10 px on controls.
- Logo: a geometric map pin with a download arrow in its head, single 2.25 stroke, ink on paper;
  wordmark "PintDown" in Instrument Sans Semibold (`components/Logo.tsx`, `currentColor`). Files:
  `public/logo.svg` (ink outline), `public/favicon.svg` (filled moss pin, paper arrow — readable on
  light and dark tabs), `public/apple-touch-icon.png` (rendered by `pnpm icons` from the same
  geometry on a moss square).
