// @vitest-environment jsdom
// 0.11.0: whole-creator downloads, and the work the web app asks for. Made-up creators and files only.
import { describe, expect, it, vi } from 'vitest';
import type { FeedItem } from '@vl/core';
import { gridLoader, startBulk } from '../lib/bulk';
import { fetchVideo, STALL_MS } from '../lib/download';
import { allowedSender } from '../lib/account';
import { cleanJob, createJobs, jobLink, ownBlob, savePath, SILENT_MS, type Job } from '../lib/jobs';

const item = (n: number, day = n): FeedItem => ({ platform: 'tiktok', platform_id: `74000000000000000${10 + n}`, handle: 'made.up', url: 'x', views: 1, likes: 1, comments: 1, shares: 1, saves: 1, from: 'feed',
  published_at: `2026-01-${String(28 - day).padStart(2, '0')}T00:00:00.000Z`, files: [{ quality: 720, urls: ['https://v16.tiktok.com/a'], codec: 'h264' }] });
/** Pages of 4 videos, 10 in all. */
const pages = (all = Array.from({ length: 10 }, (_, i) => item(i))) => { let n = 4; return { list: () => all.slice(0, n), more: vi.fn(async () => { if (n >= all.length) return false; n += 4; return true; }) }; };

describe('all videos of a creator', () => {
  it('downloads every one once, at most four at a time', async () => {
    const p = pages(); let now = 0, most = 0; const got: string[] = [];
    const r = await startBulk({ ...p, had: () => false, limit: null, onState: () => undefined, save: async (i) => { most = Math.max(most, ++now); await new Promise((x) => setTimeout(x, 5)); now--; got.push(i.platform_id); } }).done;
    expect(new Set(got).size).toBe(10); expect(got).toHaveLength(10); expect(most).toBe(4);
    expect(r).toMatchObject({ running: false, saved: 10, failed: 0, text: 'Downloaded 10 videos' });
  });
  it('loads further only when few are left to download (covers loading at once slow the files)', async () => {
    const p = pages(Array.from({ length: 18 }, (_, i) => item(i))); let saved = 0; const at: number[] = [];
    p.more.mockImplementation(((real) => async () => { at.push(p.list().length - saved); return real(); })(p.more.getMockImplementation()!));
    await startBulk({ ...p, had: () => false, limit: null, onState: () => undefined, save: async () => { await new Promise((x) => setTimeout(x, 40)); saved++; } }).done;
    expect(saved).toBe(18); expect(Math.max(...at)).toBeLessThanOrEqual(6 + 4);
  });
  it('takes the newest N by date (an old pinned one comes first on the page), without loading everything', async () => {
    const p = pages([item(0, 27), ...Array.from({ length: 19 }, (_, i) => item(i + 1, i))]); const got: string[] = [];
    await startBulk({ ...p, had: () => false, limit: 3, onState: () => undefined, save: async (i) => { got.push(i.platform_id); } }).done;
    expect(got.sort()).toEqual([1, 2, 3].map((n) => item(n).platform_id)); expect(p.more).toHaveBeenCalledTimes(1);
  });
  it('skips earlier downloads, tries a failed one twice, and says what was left', async () => {
    const p = pages(); const save = vi.fn(async (i: FeedItem) => { if (i.platform_id === item(5).platform_id) throw new Error('refused'); });
    const r = await startBulk({ ...p, had: (id) => id === item(0).platform_id, limit: null, onState: () => undefined, save }).done;
    expect(save).toHaveBeenCalledTimes(10); expect(r.text).toBe('Downloaded 8 videos (1 already downloaded, 1 failed: run it again for those)');
  });
  it('only the picked ones, and Stop ends it', async () => {
    const only = new Set([item(1).platform_id, item(6).platform_id]); const got: string[] = [];
    await startBulk({ ...pages(), had: () => false, limit: null, only, onState: () => undefined, save: async (i) => { got.push(i.platform_id); } }).done;
    expect(new Set(got)).toEqual(only);
    const b = startBulk({ ...pages(), had: () => false, limit: null, onState: () => undefined, save: async () => { b.stop(); } });
    const r = await b.done; expect(r.saved).toBeLessThan(10); expect(r.text).toMatch(/^Stopped\. Downloaded/);
  });
  it('scrolls for more, and gives up after three waits without any', async () => {
    const box = document.createElement('div'); let n = 5; const scrollTo = vi.fn(() => { if (n < 9) setTimeout(() => { n += 4; }, 20); }); box.scrollTo = scrollTo as never;
    const more = gridLoader({ doc: document, box: () => box, count: () => n, gone: () => false, hidden: () => undefined, waitMs: 300 });
    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
    expect(await more()).toBe(true); expect([await more(), await more(), await more()]).toEqual([true, true, false]);
  });
});

it('gives up a file whose server goes quiet, and takes its next address', async () => {
  vi.useFakeTimers();
  const quiet = (signal: AbortSignal) => new Response(new ReadableStream({ start(c) { c.enqueue(new Uint8Array(5)); signal.addEventListener('abort', () => c.error(new Error('aborted'))); } }), { headers: { 'content-type': 'video/mp4', 'content-length': '10' } });
  const f = vi.fn(async (u: string, o: RequestInit) => (u.endsWith('/a') ? quiet(o.signal!) : new Response(new Uint8Array(10), { headers: { 'content-type': 'video/mp4', 'content-length': '10' } })));
  const got = fetchVideo({ quality: 720, codec: 'h264', urls: ['https://v16.tiktok.com/a', 'https://v16.tiktok.com/b'] }, f as never, async () => { throw new Error(); }, () => undefined);
  await vi.advanceTimersByTimeAsync(STALL_MS + 100); vi.useRealTimers();
  expect((await got).size).toBe(10); expect(f).toHaveBeenCalledTimes(2);
});

describe('work from the web app', () => {
  it('opens only TikTok and Instagram videos or profiles', () => {
    expect(jobLink('video', 'https://www.tiktok.com/@made.up/video/7400000000000000901?x=1')).toBe('https://www.tiktok.com/@made.up/video/7400000000000000901');
    expect(jobLink('video', 'https://www.instagram.com/made.up/reel/MadeUp12345/')).toBe('https://www.instagram.com/reel/MadeUp12345/');
    expect(jobLink('creator', 'https://www.instagram.com/made.up/')).toBe('https://www.instagram.com/made.up/');
    expect(jobLink('refresh', 'https://www.instagram.com/made.up')).toBe('https://www.instagram.com/made.up/reels/');
    for (const bad of ['https://www.tiktok.com/@made.up', 'https://evil.example/@a/video/7400000000000000901', 'javascript:alert(1)', 'https://www.youtube.com/watch?v=madeupid001', 5]) expect(jobLink('video', bad)).toBeNull();
    for (const bad of ['https://www.instagram.com/accounts/', 'https://www.tiktok.com/@made.up/video/7400000000000000901', 'http://www.tiktok.com/@made.up']) expect(jobLink('creator', bad)).toBeNull();
    expect(cleanJob({ kind: 'creator', links: Array.from({ length: 50 }, (_, i) => `https://www.tiktok.com/@made${i}`), limit: -1, quality: 'x' }, 1)).toMatchObject({ limit: null, quality: null, skip: true });
    expect(cleanJob({ kind: 'creator', links: Array.from({ length: 50 }, (_, i) => `https://www.tiktok.com/@made${i}`) })!.links).toHaveLength(50);
    expect(cleanJob({ kind: 'delete', links: ['https://www.tiktok.com/@made'] })).toBeNull();
  });
  const setup = () => {
    let kept: Job | null = null, t = 0;
    const api = { load: async () => structuredClone(kept), store: async (j: Job) => { kept = structuredClone(j); }, open: vi.fn(async () => 7), go: vi.fn(async () => undefined), close: vi.fn(async () => undefined) };
    return { api, jobs: createJobs(api, () => t), pass: (ms: number) => { t += ms; } };
  };
  const two = { kind: 'creator', links: ['https://www.tiktok.com/@one', 'https://www.tiktok.com/@two'] };
  it('goes through the creators one after the other in one window, then closes it', async () => {
    const { api, jobs } = setup();
    expect(await jobs.start(two)).toBe(2); await expect(jobs.start(two)).rejects.toThrow(/still running/);
    expect(await jobs.here(8)).toBeNull(); expect(await jobs.here(7)).toMatchObject({ kind: 'creator', at: 0 });
    await jobs.progress(7, 0, '3 of 10+'); expect((await jobs.status())!.text).toBe('3 of 10+');
    await jobs.done(8, 0, true, 'another tab'); expect((await jobs.status())!.at).toBe(0);
    await jobs.done(7, 0, true, 'Downloaded 10 videos'); expect(api.go).toHaveBeenCalledWith(7, 'https://www.tiktok.com/@two');
    await jobs.done(7, 0, true, 'said twice'); expect((await jobs.status())!.at).toBe(1);
    await jobs.done(7, 1, false, 'Private'); expect(api.close).toHaveBeenCalledWith(7);
    expect(await jobs.status()).toMatchObject({ running: false, text: 'Finished: 1 done, 1 failed', results: [{ ok: true }, { ok: false, text: 'Private' }] });
  });
  it('gives up a silent page, and stops with its window', async () => {
    const { api, jobs, pass } = setup(); await jobs.start(two);
    await jobs.watch(); expect(api.go).not.toHaveBeenCalled(); pass(SILENT_MS + 1); await jobs.watch();
    // Opened once more first, then given up
    expect(api.go).toHaveBeenLastCalledWith(7, 'https://www.tiktok.com/@one'); expect((await jobs.status())!.at).toBe(0);
    pass(SILENT_MS + 1); await jobs.watch(); expect(api.go).toHaveBeenLastCalledWith(7, 'https://www.tiktok.com/@two');
    await jobs.closed(3); expect((await jobs.status())!.running).toBe(true); await jobs.closed(7);
    expect(await jobs.status()).toMatchObject({ running: false, text: 'Stopped: the window was closed' });
    await jobs.start(two); await jobs.stop(); expect(api.close).toHaveBeenCalledWith(7);
  });
  it('saves only files the page itself made, inside Downloads', () => {
    expect(savePath('Video Library/tiktok @made.up/tiktok-@made.up-1-720p.mp4')).toBe('Video Library/tiktok @made.up/tiktok-@made.up-1-720p.mp4');
    expect(savePath('Video Library/instagram @made.up./a.mp4')).toBe('Video Library/instagram @made.up/a.mp4');
    for (const bad of ['../../x.mp4', '/etc/x.mp4', 'a.exe', 'a/b/c/d/e/f/g.mp4', 4]) expect(savePath(bad)).toBeNull();
    expect(ownBlob('blob:https://www.tiktok.com/1', 'https://www.tiktok.com/@a')).toBe(true);
    for (const [u, p] of [['https://www.tiktok.com/a.mp4', 'https://www.tiktok.com/'], ['blob:https://evil.example/1', 'https://www.tiktok.com/'], ['blob:https://www.youtube.com/1', 'https://www.youtube.com/'], ['blob:http://a.example/1', 'http://a.example/']]) expect(ownBlob(u, p)).toBe(false);
    expect(ownBlob('blob:https://any.example/1', 'https://any.example/')).toBe(true); // 0.16.0: any site, only after Download in the popup
    const page = { id: 'x', tab: {}, url: 'https://www.tiktok.com/' };
    expect(allowedSender('save-file', page, 'x')).toBe(true); expect(allowedSender('sign-out', page, 'x')).toBe(false);
  });
});
