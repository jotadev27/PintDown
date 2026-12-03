#!/usr/bin/env node
// Local security audit: enforces the rules in docs/ARCHITECTURE.md (Security model) that linters and
// `pnpm audit` cannot see.
// Usage: node scripts/audit-local.mjs   (exit 1 on any FAIL)
// Reads files only. No network, no installs.

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

/** Hosts the code may reference. Everything else in src/ or the built web bundle fails the audit. */
const ALLOWED_HOSTS = [
  /^(www\.)?pinterest\.[a-z.]{2,6}$/, // www.pinterest.com and regional domains (pinterest.co.uk, …)
  /^[a-z]{2}\.pinterest\.[a-z.]{2,6}$/, // es.pinterest.com, uk.pinterest.com, …
  /^pin\.it$/,
  /^i\.pinimg\.com$/,
  /^api\.pinterest\.com$/, // pin.it short-link redirect hop
  /^127\.0\.0\.1$/,
  /^localhost$/,
  // Inert strings that never trigger a request:
  /^www\.w3\.org$/, // SVG / XML namespaces
  /^react\.dev$/, // links inside React's production error messages
  /^tailwindcss\.com$/, // license banner comment in the built CSS
  /^json-schema\.org$/, // zod's "$schema" identifier string
  /^github\.com$/, // footer credit link, opened by the user in a new tab
];

/** Packages that phone home or tie the app to a cloud. */
const BANNED_PACKAGES = [
  /^posthog/,
  /^@sentry\//,
  /^@segment\//,
  /^analytics-node$/,
  /^mixpanel/,
  /^@vercel\//,
  /^dd-trace$/,
  /^@datadog\//,
  /^newrelic$/,
  /^@amplitude\//,
  /^applicationinsights$/,
  /^aws-sdk$/,
  /^@aws-sdk\//,
  /^firebase/,
  /^@google-cloud\//,
  /^@azure\//,
  /^@supabase\//,
  /^@opentelemetry\//,
];

const INSTALL_HOOKS = ["preinstall", "install", "postinstall"];

const results = [];
const record = (status, check, detail = "") => results.push({ status, check, detail });

/** Recursively lists files, skipping node_modules and macOS AppleDouble "._*" files. */
function walk(dir, exts) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith("._") || entry.name === "node_modules") continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(path, exts));
    else if (exts.some((ext) => entry.name.endsWith(ext))) out.push(path);
  }
  return out;
}

// Forward slashes on every OS, so path checks below also work on Windows.
const rel = (path) => relative(ROOT, path).split(sep).join("/");
/** Turns regex-escaped URLs in source (https:\/\/i\.pinimg\.com) back into plain text before scanning. */
const unescapeRegex = (text) => text.replace(/\\+([./])/g, "$1");
const sourceFiles = walk(join(ROOT, "src"), [".ts", ".tsx", ".js", ".mjs", ".css", ".html"]);
const webBuildFiles = walk(join(ROOT, "dist", "web"), [".js", ".css", ".html"]);

// 1. Server binds to loopback only.
{
  const exposed = sourceFiles.filter((f) => /\b0\.0\.0\.0\b|["']::["']/.test(readFileSync(f, "utf8")));
  const main = join(ROOT, "src", "server", "main.ts");
  if (exposed.length) record("FAIL", "Loopback-only binding", `public bind address in ${exposed.map(rel)}`);
  else if (!existsSync(main)) record("SKIP", "Loopback-only binding", "src/server/main.ts not written yet");
  else if (!readFileSync(main, "utf8").includes("127.0.0.1"))
    record("FAIL", "Loopback-only binding", "main.ts does not bind to 127.0.0.1");
  else record("PASS", "Loopback-only binding");
}

// 2. No outbound hosts outside the allowlist (source and built bundle).
{
  const offenders = new Set();
  for (const file of [...sourceFiles, ...webBuildFiles]) {
    for (const [, host] of unescapeRegex(readFileSync(file, "utf8")).matchAll(/https?:\/\/([a-z0-9.-]+)/gi)) {
      if (!ALLOWED_HOSTS.some((re) => re.test(host.toLowerCase()))) offenders.add(`${host} (${rel(file)})`);
    }
  }
  if (offenders.size) record("FAIL", "Outbound host allowlist", [...offenders].join(", "));
  else
    record("PASS", "Outbound host allowlist", `${sourceFiles.length + webBuildFiles.length} files scanned`);
}

// 3. No telemetry, analytics or cloud SDKs anywhere in the dependency tree.
{
  const lockfile = join(ROOT, "pnpm-lock.yaml");
  if (!existsSync(lockfile)) record("FAIL", "No telemetry / cloud packages", "pnpm-lock.yaml missing");
  else {
    const names = new Set(
      [...readFileSync(lockfile, "utf8").matchAll(/^ {2}'?(@?[a-z0-9._-]+(?:\/[a-z0-9._-]+)?)@/gim)].map(
        (m) => m[1],
      ),
    );
    const banned = [...names].filter((n) => BANNED_PACKAGES.some((re) => re.test(n)));
    if (banned.length) record("FAIL", "No telemetry / cloud packages", banned.join(", "));
    else record("PASS", "No telemetry / cloud packages", `${names.size} packages in lockfile`);
  }
}

// 4. No dependency runs install scripts unless explicitly allowed in pnpm-workspace.yaml.
{
  const workspace = readFileSync(join(ROOT, "pnpm-workspace.yaml"), "utf8");
  const allowed = new Set(
    [...workspace.matchAll(/^ {2}'?(@?[a-z0-9._/-]+)'?:\s*true\s*$/gim)].map((m) => m[1]),
  );
  const store = join(ROOT, "node_modules", ".pnpm");
  const withHooks = [];
  if (existsSync(store)) {
    for (const entry of readdirSync(store)) {
      const modules = join(store, entry, "node_modules");
      if (entry.startsWith(".") || !existsSync(modules)) continue;
      for (const pkgDir of walkPackageDirs(modules)) {
        const manifestPath = join(pkgDir, "package.json");
        if (!existsSync(manifestPath)) continue;
        const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
        const hooks = INSTALL_HOOKS.filter((h) => manifest.scripts?.[h]);
        if (existsSync(join(pkgDir, "binding.gyp"))) hooks.push("binding.gyp");
        if (hooks.length && !allowed.has(manifest.name)) withHooks.push(`${manifest.name} (${hooks})`);
      }
    }
  }
  const unique = [...new Set(withHooks)];
  if (!existsSync(store)) record("FAIL", "No unapproved install scripts", "node_modules missing");
  else if (unique.length) record("FAIL", "No unapproved install scripts", unique.join(", "));
  else record("PASS", "No unapproved install scripts", `allowed: ${[...allowed].join(", ") || "none"}`);
}

/** Package folders directly inside a node_modules dir (handles @scope/name). */
function walkPackageDirs(modulesDir) {
  const dirs = [];
  for (const entry of readdirSync(modulesDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
    const path = join(modulesDir, entry.name);
    if (entry.name.startsWith("@")) {
      for (const scoped of readdirSync(path, { withFileTypes: true })) {
        if (scoped.isDirectory() && !scoped.name.startsWith(".")) dirs.push(join(path, scoped.name));
      }
    } else dirs.push(path);
  }
  return dirs;
}

// 5. Our own package.json has no lifecycle hooks that would run on install.
{
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
  const hooks = [...INSTALL_HOOKS, "prepare"].filter((h) => pkg.scripts?.[h]);
  if (hooks.length) record("FAIL", "No lifecycle hooks in package.json", hooks.join(", "));
  else record("PASS", "No lifecycle hooks in package.json");
}

// 6. Strict Content-Security-Policy once the server exists.
{
  const hasHttpServer =
    existsSync(join(ROOT, "src", "server", "interface")) ||
    existsSync(join(ROOT, "src", "server", "main.ts"));
  const serverFiles = sourceFiles.filter((f) => rel(f).startsWith("src/server/"));
  const cspFile = serverFiles.find((f) => readFileSync(f, "utf8").includes("Content-Security-Policy"));
  if (!hasHttpServer) record("SKIP", "Strict CSP header", "HTTP server not written yet (Phase 2)");
  else if (!cspFile)
    record("FAIL", "Strict CSP header", "no Content-Security-Policy header found in src/server");
  else {
    const text = readFileSync(cspFile, "utf8");
    if (/unsafe-(eval|inline)/.test(text))
      record("FAIL", "Strict CSP header", `unsafe-eval or unsafe-inline in ${rel(cspFile)}`);
    else if (!/default-src 'self'/.test(text))
      record("FAIL", "Strict CSP header", `default-src 'self' missing in ${rel(cspFile)}`);
    else record("PASS", "Strict CSP header", rel(cspFile));
  }
}

// 8. The browser never contacts anyone but PintDown: web code and its build reference no host at all
//    (Pinterest included) other than inert namespace / error-message strings.
{
  const INERT = [/^www\.w3\.org$/, /^react\.dev$/, /^tailwindcss\.com$/, /^json-schema\.org$/];
  // Links the user clicks (new tab, rel="noopener noreferrer"). The CSP (connect/img/script/style/
  // font-src 'self') stops the page itself from ever loading anything from these hosts.
  const NAVIGATION_ONLY = [/^www\.pinterest\.com$/, /^github\.com$/];
  const webFiles = [
    ...walk(join(ROOT, "src", "web"), [".ts", ".tsx", ".css", ".html"]),
    ...walk(join(ROOT, "public"), [".js", ".svg", ".html", ".json"]),
    ...webBuildFiles,
  ];
  const offenders = new Set();
  for (const file of webFiles) {
    for (const [, host] of readFileSync(file, "utf8").matchAll(
      /(?:https?:|["'`(=\s])\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)/gi,
    )) {
      const lower = host.toLowerCase();
      if (![...INERT, ...NAVIGATION_ONLY].some((re) => re.test(lower)))
        offenders.add(`${host} (${rel(file)})`);
    }
  }
  if (offenders.size) record("FAIL", "Browser talks only to PintDown", [...offenders].join(", "));
  else record("PASS", "Browser talks only to PintDown", `${webFiles.length} web files scanned`);
}

// 9. Built HTML has no inline code the CSP would have to allow.
{
  const pages = webBuildFiles.filter((f) => f.endsWith(".html"));
  const inline = [];
  for (const page of pages) {
    const html = readFileSync(page, "utf8");
    if (/<script\b(?![^>]*\bsrc=)[^>]*>/i.test(html)) inline.push(`${rel(page)}: inline <script>`);
    if (/<style\b/i.test(html)) inline.push(`${rel(page)}: <style>`);
    if (/\sstyle\s*=/i.test(html)) inline.push(`${rel(page)}: style attribute`);
    if (/\son[a-z]+\s*=/i.test(html)) inline.push(`${rel(page)}: inline event handler`);
  }
  if (!pages.length) record("SKIP", "No inline code in built HTML", "web UI not built (pnpm build)");
  else if (inline.length) record("FAIL", "No inline code in built HTML", inline.join(", "));
  else record("PASS", "No inline code in built HTML", pages.map(rel).join(", "));
}

// 7. The only git remote allowed is the project's own repository (nothing is pushed automatically).
{
  const ALLOWED_REMOTES = [
    /^https:\/\/github\.com\/jotadev27\/PintDown(?:\.git)?$/,
    /^git@github\.com:jotadev27\/PintDown(?:\.git)?$/,
  ];
  let urls = [];
  try {
    urls = execFileSync("git", ["remote", "-v"], { cwd: ROOT, encoding: "utf8" })
      .split("\n")
      .map((line) => line.split(/\s+/)[1])
      .filter(Boolean);
  } catch {
    record("SKIP", "Only the project remote", "not a git repository");
  }
  const foreign = [...new Set(urls)].filter((url) => !ALLOWED_REMOTES.some((re) => re.test(url)));
  if (foreign.length) record("FAIL", "Only the project remote", `unexpected remotes: ${foreign.join(", ")}`);
  else if (!results.some((r) => r.check === "Only the project remote"))
    record("PASS", "Only the project remote", urls.length ? "github.com/jotadev27/PintDown" : "no remote");
}

// Report.
const width = Math.max(...results.map((r) => r.check.length));
for (const { status, check, detail } of results) {
  console.log(`${status.padEnd(4)}  ${check.padEnd(width)}  ${detail}`);
}
const failures = results.filter((r) => r.status === "FAIL").length;
console.log(failures ? `\naudit-local: ${failures} FAIL` : "\naudit-local: all checks passed");
process.exit(failures ? 1 : 0);
