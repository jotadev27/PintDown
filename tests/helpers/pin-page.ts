// Builders for synthetic pin pages that mirror the real markup in tests/fixtures/pinterest.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const HASH_A = "a1b2c3d4e5f60718293a4b5c6d7e8f90";
export const HASH_B = "0f1e2d3c4b5a69788796a5b4c3d2e1f0";
export const HASH_C = "c0ffee00c0ffee00c0ffee00c0ffee00";

/** https://i.pinimg.com/<size>/<aa>/<bb>/<cc>/<hash>.<ext> */
export const pinimg = (size: string, hash: string, ext = "jpg") =>
  `https://i.pinimg.com/${size}/${hash.slice(0, 2)}/${hash.slice(2, 4)}/${hash.slice(4, 6)}/${hash}.${ext}`;

export const fixture = (name: string) =>
  readFileSync(fileURLToPath(new URL(`../fixtures/pinterest/${name}`, import.meta.url)), "utf8");

export const page = (...parts: string[]) =>
  `<!DOCTYPE html><html><head>${parts.join("\n")}</head><body></body></html>`;

export const relayScript = (pinId: string, result: unknown) => {
  const key = encodeURIComponent(JSON.stringify({ queryID: "test", variables: { pinId } }));
  const payload = JSON.stringify({ data: { v3GetPinQueryv2: result } });
  return `<script data-relay-completed-request="true" type="text/javascript">window.__PWS_RELAY_REGISTER_COMPLETED_REQUEST__(${JSON.stringify(key)}, ${payload});</script>`;
};

/** Relay (camelCase) pin data. */
export const relayPin = (pinId: string, data: Record<string, unknown>) =>
  relayScript(pinId, { __typename: "PinResponse", data: { __typename: "Pin", entityId: pinId, ...data } });

export const relayNotFound = (pinId: string) =>
  relayScript(pinId, { __typename: "PinNotFound", __isError: "PinNotFound" });

/** REST (snake_case) pin data inside __PWS_INITIAL_PROPS__. */
export const resourceScript = (entries: ReadonlyArray<{ id: string; data?: unknown; error?: unknown }>) => {
  const PinResource = Object.fromEntries(
    entries.map((entry) => [
      JSON.stringify([
        ["field_set_key", "unauth_react_main_pin"],
        ["id", entry.id],
      ]),
      { fetching: false, data: entry.data ?? null, ...(entry.error ? { error: entry.error } : {}) },
    ]),
  );
  return `<script id="__PWS_INITIAL_PROPS__" type="application/json">${JSON.stringify({ initialReduxState: { resources: { PinResource } } })}</script>`;
};

export const ldScript = (data: unknown) =>
  `<script type="application/ld+json">${JSON.stringify(data)}</script>`;

export const ogImage = (url: string) => `<meta property="og:image" content="${url}" data-app="true"/>`;
