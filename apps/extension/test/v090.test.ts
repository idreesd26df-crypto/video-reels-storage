// 0.9.0 extension pieces that need no page: profile pages (Instagram Reels tab), the page-world list reader (it only
// looks: one request in, the same one out), the checks on what it passes on, and the library calls. Made-up data only.
import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { profilePage, trackLabel } from '../lib/profile-page';
import { parseAccountLink } from '../../../supabase/functions/_shared/links';
import { FEED_SOURCE, FeedStore, installFeedHook, isFeedUrl, itemsFromBody } from '../lib/feed-hook';
import { cleanCreatorItems, Service } from '../lib/service';
import { QueueDB } from '../lib/queue';
import { memoryKV } from '../lib/storage';
import { saveConfig } from '../lib/config';
import { kpis, loadedLine, safeLink } from '../lib/creator-panel';
import { PAGE_MESSAGES } from '../lib/account';

describe('profile pages (0.9.0 fix: an Instagram profile’s Reels tab is a profile, not a video)', () => {
  it.each([
    ['https://www.instagram.com/natgeo/reels/', 'natgeo'],
    ['https://www.instagram.com/natgeo/', 'natgeo'],
    ['https://www.instagram.com/natgeo/tagged/', 'natgeo'],
    ['https://www.instagram.com/Made.Up_Travel/reels', 'made.up_travel'],
  ])('%s is the profile of %s', (u, h) => {
    const p = profilePage(u)!;
    expect(p).toMatchObject({ platform: 'instagram', handle: h, url: `https://www.instagram.com/${h}/` });
    expect(trackLabel(p)).toBe(`Track @${h}`);
  });
  it.each([
    'https://www.instagram.com/reel/CmadeUp0001/', 'https://www.instagram.com/reels/CmadeUp0001/', 'https://www.instagram.com/p/CmadeUp0001/',
    'https://www.instagram.com/tv/CmadeUp0001/', 'https://www.instagram.com/natgeo/reel/CmadeUp0001/', 'https://www.instagram.com/natgeo/p/CmadeUp0001/',
    'https://www.instagram.com/reels/', 'https://www.tiktok.com/@made.up/video/7400000000000000001', 'https://www.youtube.com/watch?v=madeupVid01',
  ])('%s is not a profile page', (u) => expect(profilePage(u)).toBeNull());
  it('parseAccountLink takes any profile tab and keeps the profile link', () => {
    expect(parseAccountLink('instagram.com/natgeo/reels/')).toEqual({ platform: 'instagram', handle: 'natgeo', url: 'https://www.instagram.com/natgeo/' });
    expect(parseAccountLink('https://www.instagram.com/natgeo/tagged/')?.handle).toBe('natgeo');
    expect(parseAccountLink('https://www.instagram.com/explore/reels/')).toBeNull();
    expect(parseAccountLink('https://www.tiktok.com/@made.up')).toMatchObject({ platform: 'tiktok', handle: 'made.up' });
  });
});

const TT_LIST = { itemList: [{ id: '7400000000000000001', author: { uniqueId: 'made.up.kitchen' }, createTime: 1766000000, desc: 'Mini blender',
  stats: { playCount: 4200000, diggCount: 310000, commentCount: 1200, shareCount: 5400, collectCount: 22000 } }] };

describe('the page-world list reader', () => {
  it('only reads the profile’s own lists', () => {
    expect(isFeedUrl('tiktok', 'https://www.tiktok.com/api/post/item_list/?aid=1988&count=35&cursor=0', '/@made.up')).toBe(true);
    expect(isFeedUrl('tiktok', '/api/comment/list/?aweme_id=1', '/@made.up')).toBe(false);
    expect(isFeedUrl('instagram', 'https://www.instagram.com/graphql/query', '/natgeo/reels/')).toBe(true);
    expect(isFeedUrl('instagram', 'https://www.instagram.com/api/v1/clips/user/', '/natgeo/reels/')).toBe(true);
    expect(isFeedUrl('instagram', 'https://www.instagram.com/graphql/query', '/')).toBe(false);
    expect(isFeedUrl('instagram', 'https://www.instagram.com/graphql/query', '/reel/CmadeUp0001/')).toBe(true); // 0.9.2: the open video's own cover and numbers
    expect(isFeedUrl('instagram', 'https://www.instagram.com/graphql/query', '/direct/inbox/')).toBe(false);
    expect(itemsFromBody('tiktok', 'not json')).toEqual([]);
    expect(itemsFromBody('tiktok', JSON.stringify(TT_LIST))[0]).toMatchObject({ platform_id: '7400000000000000001', likes: 310000, saves: 22000 });
    expect(itemsFromBody('instagram', 'for (;;);{"data":{"x":{"code":"CmadeUp0001","media_type":2,"play_count":10,"like_count":2}}}')[0]).toMatchObject({ platform_id: 'CmadeUp0001', views: 10 });
  });

  function fakeWindow(host: string, path: string, body: unknown) {
    const posted: any[] = [];
    const calls: string[] = [];
    const response = new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
    const win: any = {
      location: { hostname: host, pathname: path, origin: `https://${host}` },
      fetch: vi.fn(async (input: unknown) => { calls.push(String(input)); return response; }),
      XMLHttpRequest: { prototype: { open() {}, send() {} } },
      postMessage: (m: unknown, origin: string) => posted.push({ m, origin }),
    };
    return { win, posted, calls, response };
  }

  it('passes the page’s own answer through untouched and makes no request of its own', async () => {
    const { win, posted, calls, response } = fakeWindow('www.tiktok.com', '/@made.up.kitchen', TT_LIST);
    expect(installFeedHook(win)).toBe(true);
    expect(installFeedHook(win)).toBe(false); // once per page
    const res = await win.fetch('https://www.tiktok.com/api/post/item_list/?count=35');
    expect(res).toBe(response);
    expect(await res.json()).toEqual(TT_LIST); // the page can still read its own answer
    await new Promise((r) => setTimeout(r, 10));
    expect(calls).toEqual(['https://www.tiktok.com/api/post/item_list/?count=35']);
    expect(posted).toHaveLength(1);
    expect(posted[0].origin).toBe('https://www.tiktok.com');
    expect(posted[0].m).toMatchObject({ source: FEED_SOURCE, platform: 'tiktok' });
    expect(posted[0].m.items[0]).toMatchObject({ platform_id: '7400000000000000001', views: 4200000, comments: 1200 });
    await win.fetch('https://www.tiktok.com/api/comment/list/');
    await new Promise((r) => setTimeout(r, 10));
    expect(posted).toHaveLength(1);
  });

  it('does nothing on other sites', () => {
    const { win } = fakeWindow('www.example.com', '/', {});
    expect(installFeedHook(win)).toBe(false);
  });

  it('the page script keeps only checked videos from messages', () => {
    const store = new FeedStore('tiktok');
    expect(store.accept({ source: 'someone-else', platform: 'tiktok', items: [{ platform_id: '7400000000000000001' }] }, 'made.up')).toBe(0);
    expect(store.accept({ source: FEED_SOURCE, platform: 'instagram', items: [{ platform_id: 'CmadeUp0001' }] }, 'made.up')).toBe(0);
    const n = store.accept({ source: FEED_SOURCE, platform: 'tiktok', items: [
      { platform_id: '7400000000000000001', handle: 'made.up', views: 10, likes: '5', comments: -1, caption: 'x', published_at: 'yesterday', thumbnail_url: 'javascript:alert(1)' },
      { platform_id: '<img src=x>', views: 1 },
      { platform_id: '7400000000000000002', views: 3 },
    ] }, 'made.up');
    expect(n).toBe(2);
    expect(store.seen).toBe(true);
    const items = store.forHandle('made.up');
    expect(items[0]).toEqual({ platform: 'tiktok', platform_id: '7400000000000000001', handle: 'made.up', url: 'https://www.tiktok.com/@made.up/video/7400000000000000001', caption: 'x',
      views: 10, likes: null, comments: null, shares: null, saves: null, from: 'feed' });
    expect(items[1]!.url).toBe('https://www.tiktok.com/@made.up/video/7400000000000000002');
    expect(store.forHandle('someone.else')).toEqual([]);
  });
});

describe('the Sort panel’s words', () => {
  it('names each platform’s totals and why one is missing', () => {
    const base = { handle: 'made.up', items: [], feedSeen: true };
    expect(kpis({ ...base, platform: 'tiktok', stats: { followers: 1_234_567, following: 321, total_likes: null, video_count: 456, total_views: null } })
      .map((k) => [k.label, k.value, !!k.why])).toEqual([['Followers', '1.23M', false], ['Following', '321', false], ['Total likes', '—', true], ['Videos', '456', false]]);
    expect(kpis({ ...base, platform: 'youtube', stats: null }).map((k) => k.label)).toEqual(['Subscribers', 'Videos', 'Total views', 'Following']);
    expect(kpis({ ...base, platform: 'instagram', stats: null }).find((k) => k.label === 'Total likes')!.why).toMatch(/no account total/);
    expect(loadedLine({ ...base, platform: 'tiktok', stats: null, items: Array(47).fill({}) })).toBe('47 videos loaded — keep scrolling to load more');
    expect(safeLink('https://www.tiktok.com/@made.up/video/7400000000000000001', 'tiktok')).toBeTruthy();
    expect(safeLink('javascript:alert(1)', 'tiktok')).toBeNull();
    expect(safeLink('https://evil.example.com/@x', 'tiktok')).toBeNull();
  });
  it('the page script may ask for creator info and send stats', () => {
    for (const t of ['creator-info', 'creator-send', 'creator-check']) expect(PAGE_MESSAGES.has(t)).toBe(true);
  });
});

const LIB = '11111111-1111-4111-8111-111111111111';
function client(opts: { role?: string; rpc?: (fn: string, args: any) => Promise<{ data: unknown; error: any }>; rows?: any[]; videos?: any[] } = {}) {
  const rpc = vi.fn(opts.rpc ?? (async () => ({ data: { account_id: 'acc-1', library_name: 'viral', videos: 2, saved: 1, already: 0, tracked: false, saved_video_ids: ['vid-1'] }, error: null })));
  const invoke = vi.fn().mockResolvedValue({ data: {}, error: null });
  const chain = (rows: any[]) => { const q: any = { select: () => q, eq: () => q, is: () => q, order: () => q, limit: async () => ({ data: rows, error: null }) }; return q; };
  const c: any = {
    auth: { getUser: async () => ({ data: { user: { id: 'user-1' } } }), getSession: async () => ({ data: { session: { user: { id: 'user-1', email: 'made.up@example.com' } } } }) },
    from: (t: string) => t === 'library_members' ? { select: () => ({ eq: async () => ({ data: [{ role: opts.role ?? 'editor', libraries: { id: LIB, name: 'viral' } }], error: null }) }) }
      : t === 'accounts' ? chain(opts.rows ?? []) : chain(opts.videos ?? []),
    rpc, functions: { invoke },
  };
  return { c, rpc, invoke };
}

describe('Service: creator stats', () => {
  let db: QueueDB; let kv: ReturnType<typeof memoryKV>;
  beforeEach(async () => {
    db = new QueueDB(`v9-${Math.random()}`); await db.open(); kv = memoryKV();
    await saveConfig(kv, { supabaseUrl: 'https://abcd1234.supabase.co', anonKey: 'x'.repeat(40), defaultLibraryId: LIB });
  });

  it('checks what a page sends before it goes anywhere', () => {
    const items = cleanCreatorItems('tiktok', [
      { platform_id: '7400000000000000001', views: 12, likes: null, comments: '7', shares: -2, saves: 1.6, caption: '  a   b ', published_at: '2026-12-01T00:00:00.000Z', thumbnail_url: 'https://p16.example.com/a.jpg' },
      { platform_id: '7400000000000000001', views: 99 }, { platform_id: 'DROP TABLE', views: 1 }, null,
    ]);
    expect(items).toEqual([{ platform_id: '7400000000000000001', caption: 'a b', published_at: '2026-12-01T00:00:00.000Z', thumbnail_url: 'https://p16.example.com/a.jpg',
      views: 12, likes: null, comments: 7, shares: null, saves: 2 }]);
    expect(cleanCreatorItems('instagram', [{ platform_id: 'CmadeUp0001', views: 5 }, { platform_id: '7400000000000000001' }]).map((i) => i.platform_id)).toEqual(['CmadeUp0001', '7400000000000000001']);
    expect(cleanCreatorItems('tiktok', 'nope')).toEqual([]);
  });

  it('sends totals and loaded videos in one call, saving only the picked ones', async () => {
    const f = client();
    const s = new Service(kv, db, () => f.c);
    const r = await s.sendCreatorStats({ platform: 'tiktok', handle: '@Made.Up', stats: { followers: 10, following: null, total_likes: 5, video_count: 2 },
      items: [{ platform_id: '7400000000000000001', views: 50, likes: 5, comments: null, shares: null, saves: null }, { platform_id: '7400000000000000002', views: null, likes: null, comments: null, shares: null, saves: null }],
      save_ids: ['7400000000000000002', '9999999999999999999'] });
    expect(r).toEqual({ ok: true, libraryName: 'viral', accountId: 'acc-1', videos: 2, saved: 1, already: 0, tracked: false });
    expect(f.rpc).toHaveBeenCalledTimes(1);
    expect(f.rpc.mock.calls[0]![0]).toBe('record_creator_stats');
    expect(f.rpc.mock.calls[0]![1].p).toMatchObject({ library_id: LIB, platform: 'tiktok', handle: 'made.up', save_ids: ['7400000000000000002'], track: false,
      stats: { followers: 10, following: null, total_likes: 5, video_count: 2 } });
    await new Promise((res) => setTimeout(res, 0));
    expect(f.invoke).toHaveBeenCalledWith('enrich-video', { body: { videoId: 'vid-1' } });
  });

  it('refuses YouTube numbers from a page, a viewer library, and says when the database update is missing', async () => {
    const s = new Service(kv, db, () => client().c);
    expect(await s.sendCreatorStats({ platform: 'youtube' as any, handle: 'x', items: [] })).toMatchObject({ ok: false });
    const v = new Service(kv, db, () => client({ role: 'viewer' }).c);
    expect(await v.sendCreatorStats({ platform: 'tiktok', handle: 'made.up', items: [{ platform_id: '7400000000000000001', views: 1, likes: null, comments: null, shares: null, saves: null }] }))
      .toEqual({ ok: false, error: 'You can view this library but not save to it' });
    const old = new Service(kv, db, () => client({ rpc: async () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function public.record_creator_stats(p)' } }) }).c);
    const r = await old.sendCreatorStats({ platform: 'tiktok', handle: 'made.up', items: [{ platform_id: '7400000000000000001', views: 1, likes: null, comments: null, shares: null, saves: null }] });
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/0\.9\.0 database update/) });
  });

  it('shows YouTube numbers only while they are under 30 days old', async () => {
    const fresh = new Date(Date.now() - 2 * 86400_000).toISOString(); const old = new Date(Date.now() - 31 * 86400_000).toISOString();
    const f = client({ rows: [{ id: 'acc-9', tracked: true, last_error: null, followers: '1230000', following: null, total_likes: null, video_count: 340, total_views: '98000000', stats_source: 'youtube_api', stats_checked_at: fresh }],
      videos: [{ id: 'v1', platform_id: 'madeupV0001', url: 'https://www.youtube.com/watch?v=madeupV0001', title: 'Made-up', views: 900, likes: 9, comments: 1, counts_source: 'youtube_api', counts_checked_at: fresh },
               { id: 'v2', platform_id: 'madeupV0002', url: 'https://www.youtube.com/watch?v=madeupV0002', title: 'Old', views: 500, likes: 5, comments: 0, counts_source: 'youtube_api', counts_checked_at: old }] });
    const s = new Service(kv, db, () => f.c);
    const info = (await s.creatorInfo('https://www.youtube.com/channel/UCmadeupmadeupmadeup0001'))!;
    expect(info).toMatchObject({ platform: 'youtube', accountId: 'acc-9', tracked: true, libraryName: 'viral' });
    expect(info.stats).toMatchObject({ followers: 1_230_000, video_count: 340, total_views: 98_000_000, source: 'youtube_api' });
    expect(info.videos.map((v) => v.views)).toEqual([900, null]);
  });
});
