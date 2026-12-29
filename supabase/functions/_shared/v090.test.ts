// 0.9.0 server side: YouTube channel totals and top videos within quota, Instagram counts, the 30-day refresh, and the
// fallbacks before the migration is run. Made-up channels and numbers; the APIs and the database are faked.
import { describe, it, expect } from 'vitest';
import { accountStatsPatch, apiCount, chunks, isMissingSchema, parseChannelStats, parseIgCounts, parsePlaylistPage, uploadsToRead, youtubeUnits, YT_SCAN_MAX } from './creator';
import { readYouTubeChannel, refreshOldYouTubeCounts, refreshSavedYouTube, storeInstagram, storeTrackedVideos, storeYouTubeChannel } from './creator-run';
import { parseIgDiscovery } from './enrich';

const CH = 'UCmadeupmadeupmadeup0001';

describe('YouTube API answers', () => {
  it('reads channel totals; a hidden subscriber count is unknown, not 0', () => {
    expect(parseChannelStats({ items: [{ id: CH, snippet: { title: 'Made-up Channel' }, statistics: { subscriberCount: '1230000', videoCount: '340', viewCount: '98000000', hiddenSubscriberCount: false } }] }))
      .toEqual({ id: CH, title: 'Made-up Channel', subscribers: 1_230_000, video_count: 340, total_views: 98_000_000, hidden_subscribers: false });
    expect(parseChannelStats({ items: [{ id: CH, statistics: { subscriberCount: '0', videoCount: '3', viewCount: '10', hiddenSubscriberCount: true } }] })!.subscribers).toBeNull();
    expect(parseChannelStats({ items: [{ id: CH, snippet: { description: 'Made-up tips', thumbnails: { default: { url: 'https://example.com/a.jpg' } } }, statistics: {} }] })).toMatchObject({ bio: 'Made-up tips', avatar_url: 'https://example.com/a.jpg' }); // 0.9.2
    expect(parseChannelStats({ items: [] })).toBeNull();
    expect(parseChannelStats({ items: [{ id: 'not-a-channel' }] })).toBeNull();
  });
  it('pages playlists', () => {
    expect(parsePlaylistPage({ items: [{ contentDetails: { videoId: 'madeupVid01' } }, { contentDetails: {} }], nextPageToken: 'CDIQAA' })).toEqual({ ids: ['madeupVid01'], next: 'CDIQAA' });
    expect(parsePlaylistPage({})).toEqual({ ids: [] });
  });
  it('reads 200 uploads once a week, else the newest post_limit; never more than 9 units a channel', () => {
    const now = Date.parse('2026-12-28T00:00:00Z');
    expect(uploadsToRead(null, 20, now)).toEqual({ count: YT_SCAN_MAX, full: true });
    expect(uploadsToRead('2026-12-27T00:00:00Z', 20, now)).toEqual({ count: 20, full: false });
    expect(uploadsToRead('2026-12-20T00:00:00Z', 20, now)).toEqual({ count: 200, full: true });
    expect(youtubeUnits(200)).toBe(9); expect(youtubeUnits(20)).toBe(3); expect(youtubeUnits(0)).toBe(1);
    expect(chunks([1, 2, 3], 2)).toEqual([[1, 2], [3]]);
  });
  it('account patches never invent numbers', () => {
    expect(accountStatsPatch('youtube_api', { followers: null, video_count: 3, total_views: 9 }, 'T')).toEqual({ stats_source: 'youtube_api', stats_checked_at: 'T', followers: null, video_count: 3, total_views: 9 });
    expect(accountStatsPatch('instagram_api', { followers: 50, video_count: null }, 'T')).toEqual({ stats_source: 'instagram_api', stats_checked_at: 'T', followers: 50 });
    expect(apiCount('12')).toBe(12); expect(apiCount('x')).toBeNull();
  });
  it('knows a missing column or function (migration not run yet)', () => {
    expect(isMissingSchema(Object.assign(new Error('Could not find the function public.upsert_tracked_videos(items)'), { code: 'PGRST202' }))).toBe(true);
    expect(isMissingSchema(new Error('column accounts.uploads_scanned_at does not exist'))).toBe(true);
    expect(isMissingSchema(new Error('permission denied'))).toBe(false);
  });
});

/** A fake YouTube API: a channel with `n` uploads, numbers made up. Counts the calls (each is 1 unit). */
function fakeYouTube(n: number) {
  const calls: { path: string; params: Record<string, string> }[] = [];
  const ids = Array.from({ length: n }, (_, i) => `madeupV${String(i).padStart(4, '0')}`);
  const yt = async (path: string, params: Record<string, string>) => {
    calls.push({ path, params });
    if (path === 'channels') return { items: [{ id: CH, snippet: { title: 'Made-up Channel' }, statistics: { subscriberCount: '1230000', videoCount: String(n), viewCount: '98000000' } }] };
    if (path === 'playlistItems') {
      const start = params.pageToken ? Number(params.pageToken.slice(1)) : 0;
      const page = ids.slice(start, start + Number(params.maxResults));
      return { items: page.map((videoId) => ({ contentDetails: { videoId } })), ...(start + page.length < ids.length ? { nextPageToken: `p${start + page.length}` } : {}) };
    }
    if (path === 'videos') return { items: params.id!.split(',').map((id, i) => ({ id, snippet: { title: `Made-up ${id}`, publishedAt: new Date(Date.parse('2026-12-01') - i * 86400_000).toISOString() },
      statistics: { viewCount: String(1000 + Number(id.slice(7))), likeCount: '10' }, contentDetails: { duration: 'PT10M' }, player: { embedWidth: '1280', embedHeight: '720' } })) };
    throw new Error(`unexpected ${path}`);
  };
  return { yt, calls };
}

/** A fake PostgREST: records writes; can pretend the 0.9.0 migration isn't run. */
function fakeDb(opts: { oldSchema?: boolean } = {}) {
  const writes: { op: string; table: string; body: any; filter?: string }[] = [];
  const missing = () => Object.assign(new Error('Could not find the function'), { code: 'PGRST202' });
  const db: any = {
    select: async (table: string, q: string) => { writes.push({ op: 'select', table, body: q }); return db.rows?.[table] ?? []; },
    insert: async (table: string, body: any) => {
      if (opts.oldSchema && table === 'account_snapshots' && 'video_count' in body) throw Object.assign(new Error('column "video_count" does not exist'), { code: '42703' });
      writes.push({ op: 'insert', table, body });
    },
    update: async (table: string, filter: string, body: any) => {
      if (opts.oldSchema && 'stats_source' in body) throw Object.assign(new Error('column accounts.stats_source does not exist'), { code: 'PGRST204' });
      writes.push({ op: 'update', table, filter, body });
    },
    rpc: async (fn: string, args: any) => {
      if (opts.oldSchema && fn === 'upsert_tracked_videos') throw missing();
      writes.push({ op: 'rpc', table: fn, body: args });
      return fn === 'upsert_tracked_video' ? '00000000-0000-4000-8000-000000000001' : 1;
    },
  };
  return { db, writes };
}

describe('reading and storing a channel', () => {
  it('a full read of a big channel stops at 200 uploads in 9 calls', async () => {
    const { yt, calls } = fakeYouTube(500);
    const r = await readYouTubeChannel(yt, CH, 200);
    expect(r.videos).toHaveLength(200);
    expect(r.units).toBe(9); expect(calls).toHaveLength(9);
    expect(calls.some((c) => c.path === 'search')).toBe(false);
    expect(r.stats).toMatchObject({ subscribers: 1_230_000, video_count: 500, total_views: 98_000_000 });
  });
  it('a small channel reads only what it has', async () => {
    const { yt, calls } = fakeYouTube(12);
    const r = await readYouTubeChannel(yt, CH, 200);
    expect(r.videos).toHaveLength(12); expect(calls).toHaveLength(3);
  });
  it('stores totals, history and all videos in one batch call', async () => {
    const { yt } = fakeYouTube(60);
    const read = await readYouTubeChannel(yt, CH, 200);
    const { db, writes } = fakeDb();
    const posts = await storeYouTubeChannel(db, [{ id: 'acc1', library_id: 'lib1', post_limit: 20 }], read, true);
    expect(posts).toBe(60);
    const upd = writes.find((w) => w.op === 'update' && w.table === 'accounts')!;
    expect(upd.body).toMatchObject({ followers: 1_230_000, video_count: 60, total_views: 98_000_000, stats_source: 'youtube_api' });
    expect(upd.body.uploads_scanned_at).toBeTruthy();
    expect(writes.find((w) => w.table === 'account_snapshots')!.body).toMatchObject({ followers: 1_230_000, video_count: 60, total_views: 98_000_000, detail_source: 'youtube_api', source: 'api' });
    const batch = writes.filter((w) => w.op === 'rpc' && w.table === 'upsert_tracked_videos');
    expect(batch).toHaveLength(1);
    expect(batch[0]!.body.items[0]).toMatchObject({ platform: 'youtube', format: 'long', stats: { views: 1000, likes: 10, comments: null } });
  });
  it('falls back to the older one-by-one writes before the migration', async () => {
    const { yt } = fakeYouTube(3);
    const read = await readYouTubeChannel(yt, CH, 200);
    const { db, writes } = fakeDb({ oldSchema: true });
    expect(await storeYouTubeChannel(db, [{ id: 'acc1', library_id: 'lib1' }], read, true)).toBe(3);
    expect(writes.filter((w) => w.table === 'upsert_tracked_video')).toHaveLength(3);
    expect(writes.find((w) => w.table === 'account_snapshots')!.body).toEqual({ library_id: 'lib1', account_id: 'acc1', followers: 1_230_000, source: 'api' });
  });
});

describe('Instagram', () => {
  it('stores followers and posts with per-Reel counts; photo posts are not videos', async () => {
    const body = { business_discovery: { username: 'made.up.travel', name: 'Made-up Travel', followers_count: 266000, media_count: 3200, media: { data: [
      { id: '1', media_type: 'VIDEO', media_product_type: 'REELS', permalink: 'https://www.instagram.com/reel/CmadeUp0001/', like_count: 900, comments_count: 12, view_count: 50000, timestamp: '2026-12-20T00:00:00+0000' },
      { id: '2', media_type: 'IMAGE', permalink: 'https://www.instagram.com/p/CmadeUp0002/', like_count: 40, comments_count: 1 },
    ] } } };
    expect(parseIgCounts(body)).toEqual({ followers: 266000, media_count: 3200 });
    const { db, writes } = fakeDb();
    expect(await storeInstagram(db, [{ id: 'acc2', library_id: 'lib1' }], parseIgDiscovery(body)!, parseIgCounts(body))).toBe(1);
    expect(writes.find((w) => w.op === 'update' && w.body.stats_source)!.body).toMatchObject({ followers: 266000, video_count: 3200, stats_source: 'instagram_api' });
    expect(writes.find((w) => w.table === 'upsert_tracked_videos')!.body.items).toEqual([expect.objectContaining({ platform_id: 'CmadeUp0001', stats: { views: 50000, likes: 900, comments: 12 } })]);
  });
});

describe('30-day refresh', () => {
  it('asks YouTube again for numbers 25+ days old, 50 per call', async () => {
    const { yt, calls } = fakeYouTube(0);
    const { db, writes } = fakeDb();
    db.rows = { videos: Array.from({ length: 120 }, (_, i) => ({ id: `v${i}`, library_id: 'lib1', platform_id: `madeupV${String(i).padStart(4, '0')}` })) };
    const n = await refreshOldYouTubeCounts(db, yt, 500, Date.parse('2026-12-28T00:00:00Z'));
    expect(n).toBe(120);
    expect(calls.filter((c) => c.path === 'videos')).toHaveLength(3);
    expect(calls[0]!.params.part).toBe('statistics');
    expect(writes[0]!.body).toContain('counts_checked_at=lt.2026-12-03');
    expect(writes.filter((w) => w.table === 'video_stats').flatMap((w) => w.body)[0]).toMatchObject({ video_id: 'v0', views: 1000, source: 'api' });
  });
  it('0.14: reads saved videos of the last 90 days again, unless read in the last 20 hours', async () => {
    const { yt, calls } = fakeYouTube(0);
    const { db, writes } = fakeDb();
    db.rows = { videos: Array.from({ length: 60 }, (_, i) => ({ id: `v${i}`, library_id: 'lib1', platform_id: `madeupV${String(i).padStart(4, '0')}` })) };
    expect(await refreshSavedYouTube(db, yt, 500, Date.parse('2026-12-28T00:00:00Z'))).toBe(60);
    expect(calls.filter((c) => c.path === 'videos')).toHaveLength(2);
    expect(writes[0]!.body).toContain('source=eq.saved&created_at=gt.2026-09-29');
    expect(writes[0]!.body).toContain('or=(counts_checked_at.is.null,counts_checked_at.lt.2026-12-27T04:00:00.000Z)');
  });
  it('does nothing before the migration', async () => {
    const { yt, calls } = fakeYouTube(0);
    const db: any = { select: async () => { throw Object.assign(new Error('column videos.counts_source does not exist'), { code: '42703' }); } };
    expect(await refreshOldYouTubeCounts(db, yt)).toBe(0);
    expect(calls).toHaveLength(0);
  });
  it('an empty batch writes nothing', async () => {
    const { db, writes } = fakeDb();
    expect(await storeTrackedVideos(db, [])).toBe(0);
    expect(writes).toHaveLength(0);
  });
});
