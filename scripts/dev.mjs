#!/usr/bin/env node
// `pnpm dev`: runs the API (node --watch, PINTDOWN_DEV=1) and the Vite dev server together.
// `pnpm dev:server` runs only the API. Pure Node, so it works the same on macOS, Linux and Windows.
// Everything listens on 127.0.0.1 only. Ctrl+C stops all; if one exits, the others stop too.

import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const VITE = fileURLToPath(new URL("../node_modules/vite/bin/vite.js", import.meta.url));

const ALL = [
  { name: "api", args: ["--watch", "src/server/main.ts"], env: { PINTDOWN_DEV: "1" } },
  { name: "web", args: [VITE], env: {} },
];
const only = process.argv[2];
if (only !== undefined && !ALL.some((p) => p.name === only)) {
  console.error(`Unknown target "${only}". Use: node scripts/dev.mjs [api|web]`);
  process.exit(1);
}

const processes = ALL.filter((p) => only === undefined || p.name === only).map(({ name, args, env }) => {
  const child = spawn(process.execPath, args, {
    cwd: ROOT,
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const prefix = (stream, out) =>
    stream.on("data", (chunk) => {
      for (const line of chunk.toString().split("\n")) if (line.trim()) out.write(`[${name}] ${line}\n`);
    });
  prefix(child.stdout, process.stdout);
  prefix(child.stderr, process.stderr);
  return { name, child };
});

let stopping = false;
function stopAll(code) {
  if (stopping) return;
  stopping = true;
  for (const { child } of processes) if (child.exitCode === null) child.kill("SIGTERM");
  process.exitCode = code;
}

for (const { name, child } of processes) {
  child.on("exit", (code) => {
    if (!stopping) console.error(`[${name}] exited with code ${code ?? "null"}; stopping the other process.`);
    stopAll(code ?? 1);
  });
}
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => stopAll(0));
