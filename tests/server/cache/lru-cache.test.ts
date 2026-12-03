import { describe, expect, it } from "vitest";
import { createLruCache } from "../../../src/server/infrastructure/cache/lru-cache.ts";

function clock() {
  let time = 0;
  return { now: () => time, advance: (ms: number) => (time += ms) };
}

describe("LRU cache", () => {
  it("returns stored values until the TTL passes", () => {
    const c = clock();
    const cache = createLruCache<string, number>({ maxEntries: 5, ttlMs: 1000, now: c.now });
    cache.set("a", 1);
    c.advance(999);
    expect(cache.get("a")).toBe(1);
    c.advance(1);
    expect(cache.get("a")).toBeUndefined();
  });

  it("evicts the least recently used entry", () => {
    const cache = createLruCache<string, number>({ maxEntries: 2, ttlMs: 1000 });
    cache.set("a", 1);
    cache.set("b", 2);
    cache.get("a"); // a is now newer than b
    cache.set("c", 3);
    expect([cache.get("a"), cache.get("b"), cache.get("c")]).toEqual([1, undefined, 3]);
  });

  it("keeps the total size under the budget", () => {
    const cache = createLruCache<string, Uint8Array>({
      maxEntries: 10,
      ttlMs: 1000,
      maxSize: 10,
      sizeOf: (value) => value.byteLength,
    });
    cache.set("a", new Uint8Array(4));
    cache.set("b", new Uint8Array(4));
    cache.set("c", new Uint8Array(4)); // 12 > 10: a goes
    expect(cache.get("a")).toBeUndefined();
    expect(cache.get("b")?.byteLength).toBe(4);
    expect(cache.get("c")?.byteLength).toBe(4);
  });

  it("never stores a value bigger than the whole budget", () => {
    const cache = createLruCache<string, Uint8Array>({
      maxEntries: 10,
      ttlMs: 1000,
      maxSize: 10,
      sizeOf: (value) => value.byteLength,
    });
    cache.set("small", new Uint8Array(5));
    cache.set("huge", new Uint8Array(11));
    expect(cache.get("huge")).toBeUndefined();
    expect(cache.get("small")).toBeDefined();
  });

  it("replaces and deletes entries, freeing their size", () => {
    const cache = createLruCache<string, Uint8Array>({
      maxEntries: 10,
      ttlMs: 1000,
      maxSize: 10,
      sizeOf: (value) => value.byteLength,
    });
    cache.set("a", new Uint8Array(8));
    cache.set("a", new Uint8Array(2)); // replacing must not count 8 + 2
    cache.set("b", new Uint8Array(8));
    expect(cache.get("a")?.byteLength).toBe(2);
    cache.delete("a");
    expect(cache.get("a")).toBeUndefined();
    cache.set("c", new Uint8Array(2));
    expect(cache.get("b")).toBeDefined();
  });
});
