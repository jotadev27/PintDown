#!/usr/bin/env node
// Pre-install check for npm packages (docs/ARCHITECTURE.md → Dependency policy).
// Usage: node scripts/verify-deps.mjs <pkg> [<pkg> ...]
// Reads registry metadata only (`pnpm view`); installs and executes nothing.

import { execFileSync } from "node:child_process";

const MIN_AGE_DAYS = 7;
const INSTALL_HOOKS = ["preinstall", "install", "postinstall", "prepare"];
// OFL-1.1: SIL Open Font License, permissive for bundling fonts (Instrument Sans).
const OK_LICENSES = new Set([
  "MIT",
  "ISC",
  "Apache-2.0",
  "BSD-2-Clause",
  "BSD-3-Clause",
  "0BSD",
  "MIT-0",
  "OFL-1.1",
]);

const names = process.argv.slice(2);
if (names.length === 0) {
  console.error("usage: node scripts/verify-deps.mjs <pkg> [<pkg> ...]");
  process.exit(2);
}

/** Runs `pnpm view` with arguments passed as an array (no shell). */
function view(spec) {
  const out = execFileSync("pnpm", ["view", spec, "--json"], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  return JSON.parse(out);
}

/** Compares two plain x.y.z versions numerically. */
function compareSemver(a, b) {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
  return 0;
}

/** Highest non-prerelease version at least MIN_AGE_DAYS old — what pnpm will resolve. */
function pickVersion(meta) {
  const cutoff = Date.now() - MIN_AGE_DAYS * 86_400_000;
  const stable = Object.entries(meta.time ?? {})
    .filter(([v, t]) => /^\d+\.\d+\.\d+$/.test(v) && Date.parse(t) <= cutoff)
    .map(([v]) => v)
    .sort(compareSemver);
  return stable.at(-1);
}

/** True when every license in an SPDX expression ("MIT OR Apache-2.0") is allowed. */
function licenseOk(license) {
  return license
    .replace(/[()]/g, "")
    .split(/\s+(?:OR|AND)\s+/)
    .every((id) => OK_LICENSES.has(id.trim()));
}

let failed = 0;
for (const name of names) {
  const meta = view(name);
  const version = pickVersion(meta);
  if (!version) {
    console.log(`✗ ${name}: no stable version older than ${MIN_AGE_DAYS} days`);
    failed++;
    continue;
  }
  const v = view(`${name}@${version}`);
  const hooks = INSTALL_HOOKS.filter((h) => v.scripts?.[h]);
  const deps = Object.keys(v.dependencies ?? {});
  const license = typeof v.license === "string" ? v.license : JSON.stringify(v.license);
  const repo = v.repository?.url ?? v.repository ?? "none";
  const attested = Boolean(v.dist?.attestations);
  const signed = Array.isArray(v.dist?.signatures) && v.dist.signatures.length > 0;
  const age = Math.floor((Date.now() - Date.parse(meta.time[version])) / 86_400_000);

  const problems = [];
  if (hooks.length) problems.push(`install scripts: ${hooks.join(", ")}`);
  if (!licenseOk(license)) problems.push(`license ${license}`);
  if (repo === "none") problems.push("no repository");
  if (!signed) problems.push("no registry signature");

  const mark = problems.length ? "✗" : "✓";
  if (problems.length) failed++;
  console.log(
    `${mark} ${name}@${version}  age=${age}d  license=${license}  deps=${deps.length}  ` +
      `maintainers=${v.maintainers?.length ?? 0}  provenance=${attested ? "yes" : "no"}  signed=${signed ? "yes" : "no"}`,
  );
  console.log(`    repo: ${repo}`);
  if (deps.length) console.log(`    deps: ${deps.join(", ")}`);
  if (problems.length) console.log(`    PROBLEMS: ${problems.join("; ")}`);
}

process.exit(failed ? 1 : 0);
