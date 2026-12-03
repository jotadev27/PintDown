#!/usr/bin/env node
// Renders public/apple-touch-icon.png (180×180) from the logo geometry. Run: pnpm icons
// Only our own SVG goes through librsvg here; the app itself never decodes SVG.

import { fileURLToPath } from "node:url";
import sharp from "sharp";

const OUT = fileURLToPath(new URL("../public/apple-touch-icon.png", import.meta.url));
const MOSS = "#2E6A4F";
const PAPER = "#FAFAF7";

// Full-bleed square: iOS rounds the corners itself.
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="180" height="180">
  <rect width="32" height="32" fill="${MOSS}"/>
  <g transform="translate(5.6 4.4) scale(0.65)" fill="none" stroke="${PAPER}" stroke-width="2.6"
     stroke-linecap="round" stroke-linejoin="round">
    <path d="M8.56 18.06A9 9 0 1 1 23.44 18.06L16 29Z"/>
    <path d="M16 8.5v8.5M12.5 13.5 16 17l3.5-3.5"/>
  </g>
</svg>`;

await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toFile(OUT);
console.log(`Wrote ${OUT}`);
