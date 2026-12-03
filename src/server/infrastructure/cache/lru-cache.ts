// In-memory LRU cache with TTL and an optional total-size budget. Process memory only: nothing is
// written to disk, everything is gone when the server stops.

import type { Cache } from "../../application/ports.ts";

export interface LruOptions<V> {
  readonly maxEntries: number;
  readonly ttlMs: number;
  /** Total budget in the units `sizeOf` returns (bytes for images). */
  readonly maxSize?: number;
  readonly sizeOf?: (value: V) => number;
  /** Injected for tests. */
  readonly now?: () => number;
}

interface Entry<V> {
  readonly value: V;
  readonly size: number;
  readonly expiresAt: number;
}

export function createLruCache<K, V>(options: LruOptions<V>): Cache<K, V> {
  const now = options.now ?? Date.now;
  const maxSize = options.maxSize ?? Number.POSITIVE_INFINITY;
  const entries = new Map<K, Entry<V>>(); // insertion order = recency order
  let totalSize = 0;

  const remove = (key: K) => {
    const entry = entries.get(key);
    if (!entry) return;
    entries.delete(key);
    totalSize -= entry.size;
  };

  return {
    get(key) {
      const entry = entries.get(key);
      if (!entry) return undefined;
      if (entry.expiresAt <= now()) {
        remove(key);
        return undefined;
      }
      entries.delete(key);
      entries.set(key, entry); // mark as most recently used
      return entry.value;
    },

    set(key, value) {
      remove(key);
      const size = options.sizeOf?.(value) ?? 0;
      if (size > maxSize) return; // never cache something bigger than the whole budget
      entries.set(key, { value, size, expiresAt: now() + options.ttlMs });
      totalSize += size;
      for (const oldest of entries.keys()) {
        if (entries.size <= options.maxEntries && totalSize <= maxSize) break;
        remove(oldest);
      }
    },

    delete: remove,
  };
}
