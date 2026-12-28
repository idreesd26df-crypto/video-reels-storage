/** Small key-value interface so code can run on chrome.storage or an in-memory map in tests. */
export interface KV {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

export const chromeKV: KV = {
  async get(key) {
    const r = await chrome.storage.local.get(key);
    return (r[key] as string | undefined) ?? null;
  },
  async set(key, value) { await chrome.storage.local.set({ [key]: value }); },
  async remove(key) { await chrome.storage.local.remove(key); },
};

/**
 * chrome.storage.session: kept while the browser runs, gone when it closes (a library picked in the popup for now).
 * Falls back to memory where the browser has no session storage.
 */
export function chromeSessionKV(): KV {
  const area = (globalThis as { chrome?: { storage?: { session?: chrome.storage.StorageArea } } }).chrome?.storage?.session;
  if (!area) return memoryKV();
  return {
    async get(key) { const r = await area.get(key); return (r[key] as string | undefined) ?? null; },
    async set(key, value) { await area.set({ [key]: value }); },
    async remove(key) { await area.remove(key); },
  };
}

export function memoryKV(): KV {
  const m = new Map<string, string>();
  return {
    async get(k) { return m.get(k) ?? null; },
    async set(k, v) { m.set(k, v); },
    async remove(k) { m.delete(k); },
  };
}
