// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FeedItem } from '@vl/core';
import { cleanScrollPrefs, SCROLL_DEFAULTS, waitList } from '../lib/auto-scroll';
import { startBulk } from '../lib/bulk';
import { cleanFolder, fetchVideo } from '../lib/download';
import { createJobs, savePath, type Job } from '../lib/jobs';
import { createPageTools, type Paused, type ToolsOptions } from '../lib/page-tools';

Element.prototype.scrollTo ??= () => undefined;
const online = (on: boolean) => Object.defineProperty(navigator, 'onLine', { value: on, configurable: true });
afterEach(() => { online(true); vi.useRealTimers(); vi.unstubAllGlobals(); document.body.innerHTML = ''; });
const VIDEO = { 'content-type': 'video/mp4' };
const F = { quality: 720, codec: 'h264' as const, urls: ['https://v16.tiktok.com/a'] };
const noJoin = async () => { throw new Error('not needed'); };

describe('waits of your own', () => {
  const p = (v: object) => ({ ...SCROLL_DEFAULTS, own: true, times: [2, 4, 5, 3], ...v });
  it('goes down the list and starts again', () => { const next = waitList(() => p({})); expect(Array.from({ length: 6 }, next)).toEqual([2, 4, 5, 3, 2, 4]); });
  it('mixes each round, using every time once', () => {
    let n = 0; const next = waitList(() => p({ order: 'shuffle' }), () => ((n += 0.37) % 1));
    for (let r = 0; r < 3; r++) expect(Array.from({ length: 4 }, next).sort()).toEqual([2, 3, 4, 5]);
  });
  it('keeps the one wait when the list is off', () => { const next = waitList(() => p({ own: false, wait: 7 })); expect([next(), next()]).toEqual([7, 7]); });
  it('cleans what was stored', () => {
    expect(cleanScrollPrefs({ own: true, times: [1, 'x', 999, -4], order: 'odd', limit: -1 })).toMatchObject({ own: true, times: [1, 60, 0], order: 'repeat', limit: 0 });
    expect(cleanScrollPrefs({ times: Array(50).fill(1) }).times).toHaveLength(20);
  });
});

it('keeps folder names inside Downloads and safe on Windows', () => {
  expect(cleanFolder('Clients/Fashion: "top"')).toBe('Clients/Fashion top'); expect(cleanFolder('C:\\Users\\me')).toBe('C/Users/me');
  expect(cleanFolder('../../secret')).toBe('secret'); expect(cleanFolder('CON/ok.')).toBe('ok'); expect(cleanFolder(' .. ')).toBeNull(); expect(cleanFolder(5)).toBeNull();
  expect(savePath('a/b/c/d/x @e/f.mp4')).toBe('a/b/c/d/x @e/f.mp4');
});

describe('a connection that breaks', () => {
  /** 4 bytes, then the line drops. */
  const broken = () => { let sent = false; return new Response(new ReadableStream({ pull(c) { if (sent) c.error(new TypeError('network error')); else { sent = true; c.enqueue(new Uint8Array([1, 2, 3, 4])); } } }), { headers: { ...VIDEO, 'content-length': '10' } }); };
  const run = async (second: () => Response) => {
    let n = 0; const f = vi.fn(async (_u: string, _o: RequestInit) => (n++ ? second() : broken()));
    return { f, blob: await fetchVideo(F, f as never, noJoin, () => undefined) };
  };
  const bytes = (b: Blob) => new Promise<number[]>((yes) => { const r = new FileReader(); r.onload = () => yes([...new Uint8Array(r.result as ArrayBuffer)]); r.readAsArrayBuffer(b); });
  it('goes on from the bytes already here', async () => {
    const { f, blob } = await run(() => new Response(new Uint8Array([5, 6, 7, 8, 9, 10]), { status: 206, headers: { ...VIDEO, 'content-range': 'bytes 4-9/10', 'content-length': '6' } }));
    expect((f.mock.calls[1]![1].headers as Record<string, string>).Range).toBe('bytes=4-'); expect(await bytes(blob)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });
  it('works without a readable range, by the exact length left', async () => {
    const { blob } = await run(() => new Response(new Uint8Array([5, 6, 7, 8, 9, 10]), { status: 206, headers: { ...VIDEO, 'content-length': '6' } })); expect(blob.size).toBe(10);
  });
  it('starts again when the server sends the whole file', async () => {
    const { blob } = await run(() => new Response(new Uint8Array(10).fill(7), { headers: { ...VIDEO, 'content-length': '10' } })); expect(await bytes(blob)).toEqual(Array(10).fill(7));
  });
  it('never joins two different files', async () => {
    await expect(run(() => new Response(new Uint8Array(3), { status: 206, headers: { ...VIDEO, 'content-range': 'bytes 4-6/7', 'content-length': '3' } }))).rejects.toThrow();
  });
  it('waits for the internet in a long download, and counts nothing as failed', async () => {
    vi.useFakeTimers(); online(false); let tries = 0;
    const b = startBulk({ list: () => [item(1)], more: async () => false, had: () => false, limit: null, onState: () => undefined, save: async () => { tries++; if (!navigator.onLine) throw new TypeError('Failed to fetch'); } });
    await vi.advanceTimersByTimeAsync(60_000); expect(tries).toBe(1); online(true); await vi.advanceTimersByTimeAsync(3000);
    expect(await b.done).toMatchObject({ saved: 1, failed: 0 });
  });
});

const item = (n: number): FeedItem => ({ platform: 'tiktok', platform_id: `740000000000000000${n}`, handle: 'made.up', url: 'x', views: 1, likes: 1, comments: 1, shares: 1, saves: 1, from: 'feed',
  files: [{ quality: 1080, urls: [`https://v16.tiktok.com/${n}-1080`], codec: 'h265', bytes: 9e6 }, { quality: 720, urls: [`https://v16.tiktok.com/${n}-720`], codec: 'h264', bytes: 4e6 }] });

describe('a job that was cut off', () => {
  const setup = () => {
    let kept: Job | null = null, t = 0, on = true;
    const api = { load: async () => structuredClone(kept), store: async (j: Job) => { kept = structuredClone(j); }, open: vi.fn(async () => 7), go: vi.fn(async () => undefined), close: vi.fn(async () => undefined), online: () => on };
    return { api, jobs: createJobs(api, () => t), pass: (ms: number) => { t += ms; }, net: (v: boolean) => { on = v; } };
  };
  const two = { kind: 'creator', links: ['https://www.tiktok.com/@one', 'https://www.tiktok.com/@two'], folder: 'Clients/A' };
  it('goes on at the creator it was on after Chrome was closed, only when asked', async () => {
    const { api, jobs } = setup(); await jobs.start(two); expect(await jobs.here(7)).toMatchObject({ folder: 'Clients/A', resume: false });
    await jobs.done(7, 0, true, 'ok'); expect(await jobs.startup()).toBe(1); expect(api.open).toHaveBeenCalledTimes(1);
    expect(await jobs.status()).toMatchObject({ running: false, paused: true, at: 1 });
    expect(await jobs.resume()).toBe(1); expect(api.open).toHaveBeenLastCalledWith('https://www.tiktok.com/@two'); expect(await jobs.here(7)).toMatchObject({ at: 1, resume: true });
    await jobs.done(7, 1, true, 'ok'); await expect(jobs.resume()).rejects.toThrow(/Nothing/); expect(await jobs.startup()).toBe(0);
  });
  it('is kept by Stop and by closing its window', async () => {
    const { jobs } = setup(); await jobs.start(two); await jobs.stop(); expect(await jobs.status()).toMatchObject({ paused: true }); await jobs.resume();
    await jobs.closed(7); expect(await jobs.status()).toMatchObject({ paused: true, running: false });
  });
  it('gives no page up while there is no internet', async () => {
    const { api, jobs, pass, net } = setup(); await jobs.start(two); net(false); pass(1e6); await jobs.watch(); await jobs.watch();
    expect(await jobs.status()).toMatchObject({ running: true, at: 0, text: 'Waiting for the internet…' }); net(true); await jobs.watch(); expect(api.go).toHaveBeenLastCalledWith(7, 'https://www.tiktok.com/@one');
  });
});

describe('on a creator’s page', () => {
  const page = (o: Partial<ToolsOptions> = {}, items = [item(1), item(2), item(3)]) => {
    const host = document.createElement('div'); document.body.append(host); const root = host.attachShadow({ mode: 'open' });
    let store: Record<string, Paused> = {}; const files: string[] = [], asked: string[] = [], had: string[] = []; const save = vi.fn();
    vi.stubGlobal('fetch', vi.fn(async (u: string) => { asked.push(u); return new Response(new Uint8Array(10), { headers: { ...VIDEO, 'content-length': '10' } }); }));
    const t = createPageTools({ root, item: () => null, scrollKind: () => 'grid', grid: () => null, loadJoiner: async () => undefined, load: async () => null, save, saveFile: async (_b, n) => { files.push(n); },
      creator: () => ({ platform: 'tiktok', handle: 'made.up', total: null }), videos: () => items, toGrid: () => undefined, history: { load: async () => had, add: (id) => { had.push(id); } },
      paused: { load: async () => structuredClone(store), save: (k, p) => { store = { ...store }; if (p) store[k] = structuredClone(p); else delete store[k]; } }, ...o });
    t.layout({ download: true, scroll: true, bottom: 144 });
    return { t, root, files, asked, save, left: () => store['tiktok @made.up'] };
  };
  it('downloads one picked video in the chosen quality into the chosen folder', async () => {
    const { t, files, asked, save, left } = page(); t.settings.setQuality(720); t.settings.setFolder('Clients/Made up');
    const s = await t.selected(new Set([item(2).platform_id]));
    expect(asked).toEqual(['https://v16.tiktok.com/2-720']); expect(files[0]).toMatch(/^Clients\/Made up\/.+-720p\.mp4$/); expect(s.text).toBe('Downloaded 1 video, 720p, in Downloads › Clients › Made up'); expect(left()).toBeUndefined();
    expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ quality: 720, folders: { 'tiktok @made.up': 'Clients/Made up' } }));
    t.settings.setFolder(''); expect(t.settings.folder()).toBe('Video Library/tiktok @made.up');
  });
  it('shows what each quality weighs', () => {
    const { t } = page(); const s = t.settings.sizes([item(1).platform_id, item(2).platform_id]);
    expect(s.find((x) => x.q === 0)).toMatchObject({ bytes: 18e6, real: '1080p' }); expect(s.find((x) => x.q === 720)).toMatchObject({ bytes: 8e6 });
  });
  it('remembers what is left after a stop, and goes on with only that', async () => {
    let n = 0; const files: string[] = []; vi.useFakeTimers();
    const quick = async <T,>(p: Promise<T>) => { let on = true; void p.finally(() => { on = false; }); while (on) await vi.advanceTimersByTimeAsync(500); return p; };
    const { t, left } = page({ saveFile: async (_b, name) => { if (++n > 1 && n < 4) { t.stop(); throw new Error('gone'); } files.push(name); } });
    await quick(t.all(false, () => undefined)); const kept = left()!; expect(kept.done.length).toBeGreaterThan(0); expect(t.settings.paused()).toMatch(/of 3/);
    const before = files.length; n = 9; await quick(t.all(true, () => undefined)); expect(files.length).toBe(3); expect(before).toBeLessThan(3); expect(new Set(files).size).toBe(3); expect(left()).toBeUndefined();
  });
  it('one picked video does not wipe what is left of the whole creator', async () => {
    const old: Paused = { quality: null, limit: null, skip: true, only: null, folder: 'x', done: ['1'], found: 9, at: 1 }; const save = vi.fn();
    const { t } = page({ paused: { load: async () => ({ 'tiktok @made.up': old }), save } }); await new Promise((r) => setTimeout(r, 0));
    await t.selected(new Set([item(1).platform_id, item(2).platform_id])); expect(save).not.toHaveBeenCalled(); expect(t.settings.paused()).toBe('1 of 9');
  });
  it('gives the video under the mouse its own button', async () => {
    const { root, files } = page(); const a = document.createElement('a'); a.href = `/@made.up/video/${item(3).platform_id}`; document.body.append(a);
    a.getBoundingClientRect = () => ({ left: 100, top: 200, width: 200, height: 300, right: 300, bottom: 500 }) as DOMRect;
    a.dispatchEvent(new Event('pointerover', { bubbles: true })); const b = root.querySelector<HTMLButtonElement>('.tiledl')!; expect(b.hidden).toBe(false);
    b.click(); await vi.waitFor(() => expect(files).toHaveLength(1)); expect(files[0]).toContain('Video Library/tiktok @made.up/');
  });
  it('sets up your own waits from the menu', () => {
    const { root, save } = page(); root.querySelector<HTMLElement>('[data-tool=scroll] .more')!.click();
    const press = (t: string) => Array.from(root.querySelectorAll<HTMLElement>('.toolmenu button')).find((b) => b.textContent === t)!.click();
    press('My own times'); press('Add one'); press('Shuffle'); expect(root.querySelectorAll('.times input')).toHaveLength(5);
    const first = root.querySelector<HTMLInputElement>('.times input')!; first.value = '9'; first.dispatchEvent(new Event('change'));
    expect(save.mock.lastCall![0].scroll).toMatchObject({ own: true, finish: false, order: 'shuffle', times: [9, 4, 5, 3, 3] });
  });
});
