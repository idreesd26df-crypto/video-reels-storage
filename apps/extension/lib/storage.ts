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

export function memoryKV(): KV {
  const m = new Map<string, string>();
  return {
    async get(k) { return m.get(k) ?? null; },
    async set(k, v) { m.set(k, v); },
    async remove(k) { m.delete(k); },
  };
}
