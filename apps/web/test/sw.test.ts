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

/** Runs a script-file request through the worker with a given cached copy and network answer. */
async function asset(cached: Response | undefined, network: Response) {
  const listeners: Record<string, (e: any) => void> = {};
  const put = vi.fn(async () => {}); const del = vi.fn(async () => true);
  const cache = { put, delete: del, addAll: vi.fn(async () => {}) };
  const ctx = {
    self: { addEventListener: (t: string, f: (e: any) => void) => { listeners[t] = f; }, location: { origin: 'https://app.example.com' }, skipWaiting: () => {}, clients: { claim: () => {} } },
    caches: { open: vi.fn(async () => cache), match: vi.fn(async () => cached), keys: vi.fn(async () => []) },
    fetch: vi.fn(async () => network),
    URL, Response, Promise, console,
  };
  vm.runInNewContext(readFileSync(join(__dirname, '../public/sw.js'), 'utf8'), ctx);
  let answer: Promise<Response> | undefined;
  listeners.fetch!({ request: { method: 'GET', mode: 'cors', url: 'https://app.example.com/assets/links-abc.js' }, respondWith: (p: Promise<Response>) => { answer = p; } });
  const res = await answer!; await new Promise((r) => setTimeout(r, 0));
  return { res, put, del, fetch: ctx.fetch };
}
const js = () => new Response('export const a = 1;', { status: 200, headers: { 'content-type': 'application/javascript' } });
const page = () => new Response('<!doctype html><div id="root"></div>', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });

describe('bug: a blank app after a new version went online (a script file was kept as a web page)', () => {
  it('never keeps a web page answer for a script file', async () => {
    const { put } = await asset(undefined, page());
    expect(put).not.toHaveBeenCalled();
  });
  it('drops a web page kept earlier and fetches the real file', async () => {
    const { res, del, put, fetch } = await asset(page(), js());
    expect(del).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(res.headers.get('content-type')).toContain('javascript');
    expect(put).toHaveBeenCalledTimes(1);
  });
  it('still answers a good saved script without the network', async () => {
    const { res, fetch } = await asset(js(), page());
    expect(fetch).not.toHaveBeenCalled();
    expect(res.headers.get('content-type')).toContain('javascript');
  });
});
