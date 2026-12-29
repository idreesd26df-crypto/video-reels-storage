// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://www.tiktok.com/foryou"}
// 0.10.0: downloading a video or cover, and hands-free scrolling. Made-up videos and a faked page only.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FeedItem, VideoFile } from '@vl/core';
import { cleanScrollPrefs, createAutoScroll, glide, SCROLL_DEFAULTS, slides, type ScrollPrefs } from '../lib/auto-scroll';
import { EXPIRED, fetchVideo, fileLabel, fileName, saveBlob } from '../lib/download';
import { FEED_SOURCE, FeedStore } from '../lib/feed-hook';
import { createPageTools } from '../lib/page-tools';

const url = (n: string) => `https://v16-webapp-prime.tiktok.com/${n}`;
const FILES: VideoFile[] = [{ quality: 1080, urls: [url('1080')], codec: 'h265', bytes: 13e6 }, { quality: 720, urls: [url('720a'), url('720b')], codec: 'h264', bytes: 12e6 }];
const ITEM: FeedItem = { platform: 'tiktok', platform_id: '7400000000000000901', handle: 'made.up.kitchen', url: 'x', caption: 'Made-up "soup": 3/4 done? #soup @friend', views: 1, likes: 1, comments: 1, shares: 1, saves: 1, from: 'feed', files: FILES, thumbnail_url: 'https://p16-common-sign.tiktokcdn.com/c.jpeg' };
const file = (n: number, type = 'video/mp4') => new Response(new Uint8Array(n), { headers: { 'content-type': type, 'content-length': String(n) } });
const noJoin = async () => { throw new Error('not needed'); };

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); document.body.innerHTML = ''; });

describe('files', () => {
  it('names files safely', () => {
    expect(fileName(ITEM, '720p.mp4')).toBe('tiktok-@made.up.kitchen-Made up soup 3 4 done-7400000000000000901-720p.mp4');
    expect(fileName({ platform: 'tiktok', platform_id: '1' }, 'cover.jpg')).toBe('tiktok-1-cover.jpg');
    expect(fileName({ platform: 'instagram', platform_id: 'A', caption: 'مرحبا بكم 🎬' }, '720p.mp4')).toBe('instagram-مرحبا بكم-A-720p.mp4');
    expect(fileLabel(FILES[0]!)).toBe('1080p · 13 MB');
  });
  it('tries the next address when one is refused, with cookies only for TikTok’s own servers', async () => {
    const f = vi.fn(async (u: string) => (u.endsWith('720a') ? new Response('', { status: 403 }) : file(10)));
    const parts: number[] = [];
    const b = await fetchVideo({ ...FILES[1]!, bytes: 10 }, f as never, noJoin, (p) => parts.push(p));
    expect(b.size).toBe(10); expect(f).toHaveBeenCalledTimes(2); expect(parts.at(-1)).toBe(0.99);
    expect(f.mock.calls[1]![1 as never]).toMatchObject({ credentials: 'include' });
  });
  it('says so when the links ran out, came as a web page, or stopped half way', async () => {
    await expect(fetchVideo(FILES[0]!, (async () => new Response('', { status: 403 })) as never, noJoin, () => undefined)).rejects.toThrow(EXPIRED);
    await expect(fetchVideo(FILES[0]!, (async () => file(5, 'text/html')) as never, noJoin, () => undefined)).rejects.toThrow(EXPIRED);
    const cut = async () => new Response(new Uint8Array(4), { headers: { 'content-type': 'video/mp4', 'content-length': '9' } });
    await expect(fetchVideo(FILES[0]!, cut as never, noJoin, () => undefined)).rejects.toThrow('cut off');
  });
  it('joins a separate sound file', async () => {
    const base = 'https://scontent-abc1-1.cdninstagram.com/';
    const join = vi.fn(async (p: Blob, a: Blob) => new Blob([p, a]));
    const f = vi.fn(async (u: string) => (u.endsWith('s') ? file(3, 'audio/mp4') : file(7)));
    expect((await fetchVideo({ quality: 1080, urls: [`${base}v`], audio: `${base}s`, codec: 'vp9' }, f as never, async () => join, () => undefined)).size).toBe(10);
    expect(f.mock.calls.every((c) => (c[1 as never] as unknown as { credentials: string }).credentials === 'omit')).toBe(true);
  });
  it('the feed store keeps checked files, and a later list without them does not drop them', () => {
    const s = new FeedStore('tiktok');
    const send = (files: unknown) => s.accept({ source: FEED_SOURCE, platform: 'tiktok', items: [{ ...ITEM, files }] }, null);
    send([...FILES, { quality: 480, urls: ['https://evil.example/x'], codec: 'h264' }]);
    expect(s.byId(ITEM.platform_id)!.files).toHaveLength(2);
    send(undefined);
    expect(s.byId(ITEM.platform_id)!.files).toHaveLength(2);
  });
});

describe('buttons', () => {
  const setup = (item: FeedItem | null, saved: unknown = undefined) => {
    const host = document.createElement('div'); document.body.append(host);
    const root = host.attachShadow({ mode: 'open' });
    const save = vi.fn();
    const t = createPageTools({ root, item: () => item, scrollKind: () => 'feed', grid: () => null, loadJoiner: async () => undefined, load: async () => saved, save,
      saveFile: async (b, n) => saveBlob(document, b, n), creator: () => null, videos: () => [], toGrid: () => undefined, history: { load: async () => [], add: () => undefined } });
    t.layout({ download: true, scroll: true, bottom: 144 });
    const q = (s: string) => root.querySelector<HTMLElement>(s)!;
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { names.push(this.download); });
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined }));
    return { t, q, root, save, names, label: () => q('[data-tool="download"] .label').textContent };
  };
  it('one tap downloads the best quality; another one picked in the menu is remembered', async () => {
    const x = setup(ITEM); const f = vi.fn(async (_u: string) => file(10)); vi.stubGlobal('fetch', f);
    x.q('[data-tool="download"] .run').click();
    await vi.waitFor(() => expect(x.names).toHaveLength(1));
    expect(x.names[0]).toMatch(/1080p\.mp4$/); expect(x.label()).toBe('Downloaded 1080p');
    x.q('[data-tool="download"] .more').click();
    const items = Array.from(x.root.querySelectorAll('.toolmenu button'));
    expect(items.map((b) => b.firstChild!.textContent)).toEqual(['1080p · 13 MB · best', '720p · 12 MB', 'Cover image', 'Copy caption']);
    (items[1] as HTMLElement).click();
    await vi.waitFor(() => expect(x.names).toHaveLength(2));
    expect(x.save).toHaveBeenCalledWith(expect.objectContaining({ quality: 720 }));
    x.q('[data-tool="download"] .run').click();
    await vi.waitFor(() => expect(x.names).toHaveLength(3));
    expect(x.names[2]).toMatch(/720p\.mp4$/);
  });
  it('downloads the cover, and explains when the page listed no video', async () => {
    const x = setup({ ...ITEM, files: undefined }); vi.stubGlobal('fetch', async () => file(9, 'image/jpeg'));
    x.q('[data-tool="download"] .run').click();
    await vi.waitFor(() => expect(x.label()).toMatch(/No video file found/));
    x.q('[data-tool="download"] .more').click();
    x.q('.toolmenu button').click();
    await vi.waitFor(() => expect(x.names[0]).toMatch(/cover\.jpg$/));
  });
  it('keeps speed, waiting time and "finish first"', async () => {
    const x = setup(ITEM, { scroll: { speed: 'slow', wait: 7, finish: false } }); await Promise.resolve();
    x.q('[data-tool="scroll"] .more').click();
    expect(x.q('.toolmenu output').textContent).toBe('7 seconds');
    expect(x.q('[data-speed="slow"]').getAttribute('aria-pressed')).toBe('true');
    x.q('[data-speed="fast"]').click();
    const r = x.q('input[type="range"]') as HTMLInputElement; r.value = '12'; r.dispatchEvent(new Event('input')); r.dispatchEvent(new Event('change'));
    expect(x.save).toHaveBeenLastCalledWith({ quality: null, all: { limit: null, skip: true }, folders: {}, scroll: { ...SCROLL_DEFAULTS, speed: 'fast', wait: 12, finish: false } });
    x.t.layout({ download: false, scroll: false, bottom: 144 });
    expect(x.root.querySelector('.toolmenu')).toBeNull();
  });
});

describe('hands-free scrolling', () => {
  const H = 600; let top = 0; let prefs: ScrollPrefs; let states: { running: boolean; text: string }[]; let videos: any[]; let box: HTMLElement; let stop: () => void = () => undefined;
  const rect = (el: Element, y: () => number, h: number) => { el.getBoundingClientRect = () => ({ top: y(), bottom: y() + h, left: 0, right: 400, width: 400, height: h, x: 0, y: y(), toJSON: () => '' }) as DOMRect; };
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame'] });
    top = 0; states = []; videos = []; prefs = { ...SCROLL_DEFAULTS, speed: 'fast' };
    box = document.createElement('div'); box.style.overflowY = 'scroll'; box.style.scrollSnapType = 'y mandatory'; document.body.append(box);
    rect(box, () => 0, H);
    Object.defineProperties(box, { scrollHeight: { value: H * 3 }, clientHeight: { value: H }, scrollTop: { get: () => top, set: (v) => { top = Math.min(H * 2, v); } } });
    for (let i = 0; i < 3; i++) {
      const a = document.createElement('article'), v = document.createElement('video'); a.append(v); box.append(a);
      rect(a, () => i * H - top, H); rect(v, () => i * H - top, H);
      const s = { duration: 10, currentTime: 0, paused: false, ended: false }; videos.push(s);
      for (const k of Object.keys(s)) Object.defineProperty(v, k, { get: () => s[k as keyof typeof s] });
    }
  });
  afterEach(() => stop());
  const start = () => { const s = createAutoScroll({ doc: document, prefs: () => prefs, kind: () => 'feed', onState: (x) => states.push(x) }); stop = () => s.stop(); s.start(); return s; };
  const text = () => states.at(-1)!.text;

  it('moves like a flick: quick start, soft landing, never backwards', () => {
    const at = Array.from({ length: 21 }, (_, i) => glide(i / 20));
    expect(at[0]).toBe(0); expect(at[20]).toBe(1);
    expect(at.every((v, i) => !i || v >= at[i - 1]!)).toBe(true); expect(at[10]).toBeGreaterThan(0.55);
  });
  it('waits for the end of the video, then the set time, then scrolls one video', () => {
    start(); vi.advanceTimersByTime(5000); expect(top).toBe(0); expect(text()).toBe('Next in 12s');
    videos[0].currentTime = 9.9; vi.advanceTimersByTime(1500); expect(top).toBe(0);
    vi.advanceTimersByTime(2000); expect(top).toBe(H); expect(box.style.scrollSnapType).toBe('y mandatory');
    videos[0].currentTime = 0; vi.advanceTimersByTime(3000); expect(top).toBe(H); // the next one plays to its end too
  });
  it('sees a video that starts over as finished', () => {
    start(); videos[0].currentTime = 9; vi.advanceTimersByTime(400); videos[0].currentTime = 0.2; vi.advanceTimersByTime(4000); expect(top).toBe(H);
  });
  it('goes by time alone when asked, and stops at the end', () => {
    prefs = { ...SCROLL_DEFAULTS, speed: 'fast', wait: 1, finish: false }; const s = start();
    vi.advanceTimersByTime(1100); expect(top).toBeGreaterThanOrEqual(0); vi.advanceTimersByTime(5000); expect(top).toBe(H * 2);
    vi.advanceTimersByTime(30000); expect(s.running).toBe(false); expect(text()).toBe('Reached the end');
  });
  it('holds while the video is paused, while typing, and in a background tab', () => {
    prefs.finish = false; start(); videos[0].paused = true; vi.advanceTimersByTime(9000); expect(top).toBe(0); expect(text()).toBe('Paused with the video');
    videos[0].paused = false; const input = document.createElement('input'); document.body.append(input); input.focus();
    vi.advanceTimersByTime(9000); expect(top).toBe(0); expect(text()).toBe('Paused while you type'); input.blur();
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true); vi.advanceTimersByTime(9000); expect(top).toBe(0); hidden.mockRestore();
    vi.advanceTimersByTime(3500); expect(top).toBe(H);
  });
  it('gives way to your own scroll and stops with Escape', () => {
    prefs.finish = false; const s = start(); vi.advanceTimersByTime(1800); window.dispatchEvent(new Event('wheel')); vi.advanceTimersByTime(1500); expect(top).toBe(0);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); expect(s.running).toBe(false); vi.advanceTimersByTime(9000); expect(top).toBe(0);
  });
  it('stays your own number of seconds on each video, and stops after as many as you set', () => {
    prefs = { ...SCROLL_DEFAULTS, speed: 'fast', finish: false, own: true, times: [1, 6], limit: 2 }; const s = start();
    vi.advanceTimersByTime(3500); expect(top).toBe(H); vi.advanceTimersByTime(3000); expect(top).toBe(H);
    vi.advanceTimersByTime(4000); expect(top).toBe(H * 2); expect(s.running).toBe(false); expect(text()).toBe('Stopped after 2 videos');
  });
  it('finds the videos inside one tall list', () => {
    const list = document.createElement('div'); list.append(...Array.from(box.children)); box.append(list); rect(list, () => -top, H * 3);
    expect(slides(box).next).toBe(list.children[1]);
  });
  it('finds the videos in a box one screen tall that they stick out of (YouTube Shorts)', () => {
    const list = document.createElement('div'); list.append(...Array.from(box.children)); box.append(list); rect(list, () => -top, H);
    expect(slides(box)).toEqual({ now: list.children[0], next: list.children[1] });
    prefs = { ...SCROLL_DEFAULTS, speed: 'fast', wait: 1, finish: false }; start(); vi.advanceTimersByTime(2600); expect(top).toBe(H); expect(text()).not.toMatch(/Waiting/);
    // Further down, that box itself has long left the screen
    top = 2 * H; expect(slides(box).now).toBe(list.children[2]);
  });
  it('reads odd settings as the defaults', () => {
    expect(cleanScrollPrefs(null)).toEqual(SCROLL_DEFAULTS); expect(cleanScrollPrefs({ speed: 'warp', wait: 999, finish: 'x' })).toEqual({ ...SCROLL_DEFAULTS, wait: 60 });
  });
});
