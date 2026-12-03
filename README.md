<div align="center">

<img src="docs/images/icon.png" width="96" height="96" alt="PintDown logo">

# PintDown

**The original file, not the thumbnail.**
Paste a Pinterest pin link and save the image exactly as it was uploaded, as a lossless PNG.

[![Version](https://img.shields.io/github/package-json/v/jotadev27/PintDown?label=version&color=2E6A4F)](https://github.com/jotadev27/PintDown/releases)
[![Node](https://img.shields.io/badge/node-%E2%89%A526-2E6A4F?logo=nodedotjs&logoColor=white)](https://nodejs.org)
[![pnpm](https://img.shields.io/badge/pnpm-only-F69220?logo=pnpm&logoColor=white)](https://pnpm.io)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![React](https://img.shields.io/badge/React-UI-61DAFB?logo=react&logoColor=black)](https://react.dev)
[![License: MIT](https://img.shields.io/badge/license-MIT-2E6A4F)](LICENSE)
<br>
[![100% local](https://img.shields.io/badge/runs-100%25%20local-2E6A4F)](#privacy-and-security)
[![No telemetry](https://img.shields.io/badge/telemetry-none-2E6A4F)](#privacy-and-security)
[![Lossless PNG](https://img.shields.io/badge/output-lossless%20PNG-2E6A4F)](#how-it-works)
[![Platforms](https://img.shields.io/badge/macOS%20%C2%B7%20Windows%20%C2%B7%20Linux-supported-555)](#run-it)

<img src="docs/images/hero-light.jpg" width="800" alt="PintDown home screen with a pin link pasted">

</div>

## Why

Pinterest shows you a resized copy, usually 736 px wide. PintDown finds the **original upload**,
converts it to **PNG without losing a pixel** and hands it to you. No account, no extension, no ads.

|                                   |                                                                                     |
| --------------------------------- | ----------------------------------------------------------------------------------- |
| 🖼️ **Biggest file Pinterest has** | Asks for `/originals/`, falls back to the largest size only if the original is gone |
| 🎯 **Lossless PNG**               | Never resized or recompressed, colour profile kept, camera and GPS data removed     |
| 🔒 **Stays on your computer**     | Runs on `127.0.0.1`, your browser only talks to PintDown                            |
| 🌗 **Light and dark**             | Follows your system, one click to switch                                            |

## How it works

```mermaid
flowchart LR
  A["You paste a pin link"] --> B["PintDown on 127.0.0.1"]
  B -- "reads the pin page" --> C["pinterest.com"]
  B -- "downloads the original" --> D["i.pinimg.com"]
  B --> E["sharp: decode → PNG"]
  E --> F["Download PNG"]
```

1. **Paste** a link (`pinterest.com/pin/…` or `pin.it/…`) and press **Get image**
2. PintDown reads the pin, finds the original file and shows a preview
3. **Download PNG** saves `pintdown-<pin id>.png`, carousels let you pick each image

<table>
  <tr>
    <td><img src="docs/images/card-light.jpg" alt="Pin card in light mode"></td>
    <td><img src="docs/images/card-dark.jpg" alt="Pin card in dark mode after saving"></td>
  </tr>
</table>

## Run it

**1. Install Node.js 26+ and pnpm** (once)

| OS      | Node.js                                                          | pnpm                                                |
| ------- | ---------------------------------------------------------------- | --------------------------------------------------- |
| macOS   | `brew install node`                                              | `brew install pnpm`                                 |
| Windows | `winget install OpenJS.NodeJS.LTS`                               | `winget install pnpm.pnpm`                          |
| Linux   | [nodejs.org](https://nodejs.org/en/download) or `fnm install 26` | `curl -fsSL https://get.pnpm.io/install.sh \| sh -` |

**2. Get the code and start it**

```bash
git clone https://github.com/jotadev27/PintDown.git
```

```bash
cd PintDown
```

```bash
pnpm install
```

```bash
pnpm build
```

```bash
pnpm start
```

**3. Open** [http://127.0.0.1:7410](http://127.0.0.1:7410) and paste a pin link.

> [!TIP]
> Port 7410 busy? Pick another one:
> - macOS / Linux: `PINTDOWN_PORT=8080 pnpm start`
> - Windows (PowerShell): `$env:PINTDOWN_PORT=8080; pnpm start`

## Privacy and security

- **Local only.** The server listens on `127.0.0.1`, never on your network
- **No telemetry, trackers or CDNs.** Fonts and icons are bundled, the page loads nothing from other sites
- **Only Pinterest is contacted,** and only by the server: `www.pinterest.com`, `pin.it`, `i.pinimg.com`
- **Hardened:** strict CSP, DNS-rebinding and cross-site guards, size and time limits, only JPEG/PNG/WebP/GIF decoded
- **Audited:** `pnpm audit:all` runs lint, types, 220+ tests, `pnpm audit` and a local privacy audit

Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

## For developers

| Command          | What it does                                                         |
| ---------------- | -------------------------------------------------------------------- |
| `pnpm dev`       | API + web with live reload ([127.0.0.1:5173](http://127.0.0.1:5173)) |
| `pnpm test`      | Unit and integration tests (offline)                                 |
| `pnpm check`     | Biome lint + TypeScript                                              |
| `pnpm audit:all` | Everything above plus dependency and privacy audit                   |

Built with Node.js (native TypeScript), Hono, sharp, zod, React, Vite, Tailwind CSS and Lucide icons.

## Good to know

PintDown is not affiliated with Pinterest. Save only images you have the right to use and credit
the people who made them.

## License

[MIT](LICENSE) © jotadev27

<div align="center">

Made by [jotadev27](https://github.com/jotadev27)

</div>
