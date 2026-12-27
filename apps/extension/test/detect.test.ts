import { describe, it, expect, vi } from 'vitest';
import { isVideoAddress, readFromUrl, readTab, readTabOf, type TabAccess } from '../lib/detect';
import type { ReadResult } from '@vl/core';

// Made-up ids only
const YT = 'NMmadeup0Ab';
const TT = '7400000000000000001';

describe('video pages are known from the address alone', () => {
  const cases: [string, Partial<ReadResult>][] = [
    [`https://www.youtube.com/watch?v=${YT}`, { platform: 'youtube', platform_id: YT, format: 'long', url: `https://www.youtube.com/watch?v=${YT}` }],
    [`https://www.youtube.com/watch?v=${YT}&t=42s&list=PLmadeup&index=3&pp=madeup`, { platform: 'youtube', platform_id: YT, format: 'long' }],
    [`https://www.youtube.com/watch?app=desktop&feature=share&v=${YT}`, { platform: 'youtube', platform_id: YT }],
    [`https://m.youtube.com/watch?v=${YT}&si=madeuptracking`, { platform: 'youtube', platform_id: YT, url: `https://www.youtube.com/watch?v=${YT}` }],
    [`https://youtube.com/watch?v=${YT}`, { platform: 'youtube', platform_id: YT }],
    [`https://www.youtube.com/shorts/${YT}`, { platform: 'youtube', platform_id: YT, format: 'short', url: `https://www.youtube.com/shorts/${YT}` }],
    [`https://m.youtube.com/shorts/${YT}?feature=share`, { platform: 'youtube', platform_id: YT, format: 'short' }],
    [`https://youtu.be/${YT}?si=madeup`, { platform: 'youtube', platform_id: YT, format: 'long' }],
    [`https://www.youtube.com/live/${YT}`, { platform: 'youtube', platform_id: YT }],
    [`https://www.tiktok.com/@made.up/video/${TT}?is_from_webapp=1&sender_device=pc`, { platform: 'tiktok', platform_id: TT, format: 'short', url: `https://www.tiktok.com/@made.up/video/${TT}` }],
    [`https://m.tiktok.com/@made.up/video/${TT}`, { platform: 'tiktok', platform_id: TT }],
    ['https://www.instagram.com/reel/MadeUp123/?igsh=madeup', { platform: 'instagram', platform_id: 'MadeUp123', url: 'https://www.instagram.com/reel/MadeUp123/' }],
    ['https://www.instagram.com/reels/MadeUp123/', { platform: 'instagram', platform_id: 'MadeUp123' }],
    ['https://www.instagram.com/p/MadeUp456/', { platform: 'instagram', platform_id: 'MadeUp456', url: 'https://www.instagram.com/p/MadeUp456/' }],
    ['https://www.instagram.com/made.up/reel/MadeUp789/', { platform: 'instagram', platform_id: 'MadeUp789' }],
  ];
  for (const [url, want] of cases) {
    it(url, () => {
      const r = readFromUrl(url);
      expect(r).toMatchObject(want);
      expect(r?.unread_fields).toEqual(['title', 'caption', 'stats']);
      expect(isVideoAddress(url)).toBe(true);
    });
  }
  it('YouTube gets its thumbnail from the id; TikTok and Instagram none', () => {
    expect(readFromUrl(`https://www.youtube.com/watch?v=${YT}`)?.thumbnail_url).toBe(`https://i.ytimg.com/vi/${YT}/hqdefault.jpg`);
    expect(readFromUrl(`https://www.tiktok.com/@made.up/video/${TT}`)?.thumbnail_url).toBeUndefined();
  });
  for (const url of ['https://www.youtube.com/', 'https://www.youtube.com/@madeup', 'https://www.youtube.com/results?search_query=x', 'https://www.youtube.com/watch',
    'https://www.tiktok.com/@made.up', 'https://www.tiktok.com/foryou', 'https://www.instagram.com/made.up/', 'https://example.com/watch?v=' + YT,
    'chrome://extensions/', 'not a url', '', undefined]) {
    it(`not a video: ${String(url)}`, () => { expect(readFromUrl(url)).toBeNull(); expect(isVideoAddress(url)).toBe(false); });
  }
});

const pageRead: ReadResult = { platform: 'youtube', platform_id: YT, format: 'long', url: `https://www.youtube.com/watch?v=${YT}`, title: 'Made-up title from the page', stats: { views: 1234 } };
const fast = { answer: 30, inject: 60 };
const never = () => new Promise<never>(() => {});

function tabs(o: { url?: string; id?: number; send?: TabAccess['send']; inject?: TabAccess['inject'] }) {
  return {
    activeTab: vi.fn(async () => ({ id: o.id ?? 7, url: o.url })),
    send: vi.fn(o.send ?? (async () => ({ ok: true, data: pageRead }))),
    inject: vi.fn(o.inject ?? (async () => undefined)),
  };
}

describe('the popup never relies on the page script alone', () => {
  it('uses the page script when it answers in time', async () => {
    const t = tabs({ url: `https://www.youtube.com/watch?v=${YT}&t=5` });
    expect(await readTab(t, fast)).toEqual({ read: pageRead, via: 'page', tabId: 7, url: `https://www.youtube.com/watch?v=${YT}&t=5` });
    expect(t.inject).not.toHaveBeenCalled();
  });

  it('no receiver in the tab (extension reloaded, tab not): puts the script in again and asks once more', async () => {
    let injected = false;
    const t = tabs({
      url: `https://www.youtube.com/watch?v=${YT}`,
      send: async () => { if (!injected) throw new Error('Could not establish connection. Receiving end does not exist.'); return { ok: true, data: pageRead }; },
      inject: async () => { injected = true; },
    });
    const r = await readTab(t, fast);
    expect(r.via).toBe('page');
    expect(r.read?.title).toBe('Made-up title from the page');
    expect(t.inject).toHaveBeenCalledWith(7);
    expect(t.send).toHaveBeenCalledTimes(2);
  });

  it('script hangs and injecting fails: still offers Save from the address, quickly', async () => {
    const t = tabs({ url: `https://www.youtube.com/watch?v=${YT}`, send: () => never(), inject: async () => { throw new Error('Cannot access contents of the page'); } });
    const t0 = Date.now();
    const r = await readTab(t, fast);
    expect(Date.now() - t0).toBeLessThan(500);
    expect(r).toMatchObject({ via: 'url', read: { platform: 'youtube', platform_id: YT, url: `https://www.youtube.com/watch?v=${YT}` } });
  });

  it('injecting that never finishes is also cut off', async () => {
    const t = tabs({ url: `https://www.tiktok.com/@made.up/video/${TT}`, send: () => never(), inject: () => never() });
    const r = await readTab(t, fast);
    expect(r).toMatchObject({ via: 'url', read: { platform: 'tiktok', platform_id: TT } });
  });

  it('a send that throws synchronously is handled like no answer', async () => {
    const t = tabs({ url: `https://www.instagram.com/reel/MadeUp123/`, send: () => { throw new Error('Extension context invalidated.'); }, inject: async () => { throw new Error('no'); } });
    expect(await readTab(t, fast)).toMatchObject({ via: 'url', read: { platform: 'instagram', platform_id: 'MadeUp123' } });
  });

  it('page script still shows the previous video (page swapped without reloading): the address wins', async () => {
    const t = tabs({ url: `https://www.youtube.com/watch?v=${YT}`, send: async () => ({ ok: true, data: { ...pageRead, platform_id: 'oldMadeUp01' } }) });
    expect(await readTab(t, fast)).toMatchObject({ via: 'url', read: { platform_id: YT } });
  });

  it('the page script answers "nothing here" on a video address: the address is used, no injection', async () => {
    const t = tabs({ url: `https://www.youtube.com/watch?v=${YT}`, send: async () => ({ ok: true, data: null }) });
    expect(await readTab(t, fast)).toMatchObject({ via: 'url' });
    expect(t.inject).not.toHaveBeenCalled();
  });

  it('not a video page: no messages sent at all', async () => {
    const t = tabs({ url: 'https://example.com/article' });
    expect(await readTab(t, fast)).toEqual({ read: null, via: 'none', tabId: 7, url: 'https://example.com/article' });
    expect(t.send).not.toHaveBeenCalled();
    expect(t.inject).not.toHaveBeenCalled();
  });

  it('no address (a page the extension may not see) or no tab: none', async () => {
    expect((await readTab(tabs({}), fast)).via).toBe('none');
    const noTab = { activeTab: async () => undefined, send: vi.fn(), inject: vi.fn() };
    expect(await readTab(noTab, fast)).toEqual({ read: null, via: 'none' });
    const broken = { activeTab: async () => { throw new Error('x'); }, send: vi.fn(), inject: vi.fn() };
    expect(await readTab(broken, fast)).toEqual({ read: null, via: 'none' });
  });

  it('readTabOf works for a tab named by the shortcut or menu', async () => {
    const t = tabs({});
    expect(await readTabOf(t, { id: 3, url: `https://youtu.be/${YT}` }, fast)).toMatchObject({ via: 'page', tabId: 3 });
    expect(await readTabOf(t, undefined, fast)).toEqual({ read: null, via: 'none' });
  });
});
