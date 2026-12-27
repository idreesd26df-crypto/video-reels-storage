import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

/** Runs public/sw.js with fake service worker globals and returns its fetch handler. */
function loadWorker() {
  const listeners: Record<string, (e: any) => void> = {};
  const put = vi.fn(async () => {});
  const cache = { put, addAll: vi.fn(async () => {}) };
  const ctx = {
    self: { addEventListener: (t: string, f: (e: any) => void) => { listeners[t] = f; }, location: { origin: 'https://app.example.com' }, skipWaiting: () => {}, clients: { claim: () => {} } },
    caches: { open: vi.fn(async () => cache), match: vi.fn(async () => undefined), keys: vi.fn(async () => []) },
    fetch: vi.fn(async () => new Response('<html>page</html>', { status: 200 })),
    URL, Response, Promise, console,
  };
  vm.runInNewContext(readFileSync(join(__dirname, '../public/sw.js'), 'utf8'), ctx);
  return { onFetch: listeners.fetch!, put };
}
async function navigate(path: string) {
  const { onFetch, put } = loadWorker();
  let answer: Promise<Response> | undefined;
  onFetch({ request: { method: 'GET', mode: 'navigate', url: `https://app.example.com${path}` }, respondWith: (p: Promise<Response>) => { answer = p; } });
  await answer; await new Promise((r) => setTimeout(r, 0));
  return put;
}

describe('bug: opening /download replaced the saved app shell', () => {
  it('keeps the app page as the offline shell', async () => {
    expect(await navigate('/')).toHaveBeenCalledTimes(1);
    expect(await navigate('/index.html')).toHaveBeenCalledTimes(1);
  });
  it('never saves another page (the download page) as the shell', async () => {
    expect(await navigate('/download')).not.toHaveBeenCalled();
    expect(await navigate('/download.html')).not.toHaveBeenCalled();
  });
});
