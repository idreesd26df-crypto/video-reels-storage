// 0.9.0 web: Library orders (most and fewest, engagement, outlier) with unknown numbers last both ways, YouTube Shorts
// filter, YouTube numbers older than 30 days left out, and the Competitors card numbers with reasons. Made-up data only.
import { describe, expect, it } from 'vitest';
import { applyFilters, bestStats, emptyFilters, engagementOf, isLibrarySort, LIBRARY_SORTS, sortRows, type VideoRow } from '../src/lib/model';
import { creatorCells, missingUpdate, sortCreatorVideos, sourceLabel, staleYouTube, type CreatorVideo } from '../src/lib/creators';

const NOW = Date.parse('2026-12-28T12:00:00Z');
const day = 86400_000;
const v = (id: string, o: Partial<VideoRow> & { views?: number | null; likes?: number | null; comments?: number | null; age?: number } = {}): VideoRow => ({
  id, platform: 'tiktok', platform_id: id, format: 'short', source: 'saved', url: `https://www.tiktok.com/@made.up/video/${id}`, title: id, caption: null,
  notes: null, thumbnail_url: null, published_at: null, created_at: new Date(NOW - (o.age ?? 1) * day).toISOString(), folder_id: null, account_id: null,
  accounts: null, profiles: null, video_tags: [], alerts: null, video_products: [],
  video_stats: o.views === undefined && o.likes === undefined ? [] : [{ views: o.views ?? null, likes: o.likes ?? null, comments: o.comments ?? null, taken_at: new Date(NOW - day).toISOString() }],
  ...o,
});

describe('Library orders', () => {
  const rows = () => [v('a', { views: 500, likes: 50, age: 3 }), v('b', { views: null, likes: 5, age: 1 }), v('c', { views: 9000, likes: 90, age: 2 }), v('d', { age: 4 }), v('e', { views: 20, likes: 10, comments: 5, age: 5 })];
  const ids = (sort: any) => applyFilters(rows(), { ...emptyFilters, sort }, NOW).map((r) => r.id);
  it('most and fewest views, unknown last both ways', () => {
    expect(ids('views')).toEqual(['c', 'a', 'e', 'b', 'd']);
    expect(ids('views_asc')).toEqual(['e', 'a', 'c', 'b', 'd']);
  });
  it('likes, comments, engagement, newest and oldest saves', () => {
    expect(ids('likes')).toEqual(['c', 'a', 'e', 'b', 'd']);
    expect(ids('likes_asc')).toEqual(['b', 'e', 'a', 'c', 'd']);
    expect(ids('comments')).toEqual(['e', 'b', 'c', 'a', 'd']);
    expect(ids('engagement')).toEqual(['e', 'a', 'c', 'b', 'd']);
    expect(ids('newest')).toEqual(['b', 'c', 'a', 'd', 'e']);
    expect(ids('oldest')).toEqual(['e', 'd', 'a', 'c', 'b']);
  });
  it('outlier score with no alert last', () => {
    const r = [v('x', { alerts: { ratio: 3 } }), v('y'), v('z', { alerts: [{ ratio: 7 }] })];
    expect(sortRows(r, 'outlier', NOW).map((x) => x.id)).toEqual(['z', 'x', 'y']);
  });
  it('an old saved order still works; every order is listed', () => {
    expect(isLibrarySort('views')).toBe(true); expect(isLibrarySort('nonsense')).toBe(false);
    expect(applyFilters(rows(), { ...emptyFilters, sort: 'nonsense' as any }, NOW).map((r) => r.id)[0]).toBe('b');
    expect(LIBRARY_SORTS.map((s) => s.id)).toEqual(['newest', 'oldest', 'views', 'views_asc', 'likes', 'likes_asc', 'comments', 'engagement', 'outlier', 'per_day']);
  });
  it('YouTube Shorts filter', () => {
    const list = [v('s', { platform: 'youtube', url: 'https://www.youtube.com/shorts/madeupS0001' }), v('l', { platform: 'youtube', format: 'long', url: 'https://www.youtube.com/watch?v=madeupL0001' }), v('t')];
    expect(applyFilters(list, { ...emptyFilters, platform: 'shorts' }, NOW).map((r) => r.id)).toEqual(['s']);
  });
  it('YouTube numbers older than 30 days are not current', () => {
    const yt = v('y', { platform: 'youtube', video_stats: [{ views: 900, likes: 9, comments: 1, taken_at: new Date(NOW - 31 * day).toISOString() }] });
    expect(bestStats(yt, NOW).views).toBeNull();
    const tt = v('t', { video_stats: [{ views: 900, likes: 9, comments: 1, taken_at: new Date(NOW - 31 * day).toISOString() }] });
    expect(bestStats(tt, NOW).views).toBe(900);
    expect(engagementOf(tt, NOW)).toBeCloseTo(10 / 900);
  });
});

describe('Competitors cards', () => {
  const fresh = new Date(NOW - day).toISOString();
  it('TikTok: followers, videos, total likes from the page; unknown with a reason', () => {
    const c = creatorCells({ platform: 'tiktok', tracked: true, followers: '1234567', following: 321, total_likes: null, video_count: 456, total_views: null, stats_source: 'tiktok_page', stats_checked_at: fresh, account_snapshots: [] }, NOW);
    expect(c.map((x) => [x.label, x.value])).toEqual([['Followers', 1234567], ['Videos', 456], ['Total likes', null]]);
    expect(c[2]!.why).toMatch(/TikTok/);
  });
  it('YouTube: subscribers, videos, total views; older than 30 days is not shown', () => {
    const base = { platform: 'youtube' as const, tracked: true, followers: 1230000, following: null, total_likes: null, video_count: 340, total_views: '98000000', stats_source: 'youtube_api', account_snapshots: [] };
    expect(creatorCells({ ...base, stats_checked_at: fresh }, NOW).map((x) => x.value)).toEqual([1230000, 340, 98000000]);
    const old = creatorCells({ ...base, stats_checked_at: new Date(NOW - 40 * day).toISOString() }, NOW);
    expect(old.map((x) => x.value)).toEqual([null, null, null]);
    expect(old[0]!.why).toMatch(/30 days/);
    expect(staleYouTube('youtube_api', fresh, NOW)).toBe(false);
  });
  it('Instagram: followers, posts, following; before the update only the follower history', () => {
    expect(creatorCells({ platform: 'instagram', tracked: true, followers: 266000, following: 151, total_likes: null, video_count: 32325, total_views: null, stats_source: 'instagram_api', stats_checked_at: fresh, account_snapshots: [] }, NOW)
      .map((x) => [x.label, x.value])).toEqual([['Followers', 266000], ['Posts', 32325], ['Following', 151]]);
    const pre = creatorCells({ platform: 'instagram', tracked: true, account_snapshots: [{ followers: 5100, taken_at: fresh }] } as any, NOW);
    expect(pre.map((x) => x.value)).toEqual([5100, null, null]);
    expect(pre[1]!.why).toBe('Waiting for the first check');
    expect(sourceLabel('tiktok_page')).toMatch(/TikTok page/);
    expect(missingUpdate({ code: '42703', message: 'column accounts.followers does not exist' })).toBe(true);
    expect(missingUpdate({ code: '42501', message: 'permission denied' })).toBe(false);
  });
  it('a creator’s videos sort either way with unknown last', () => {
    const cv = (id: string, views: number | null, published_at: string | null): CreatorVideo => ({ id, platform: 'youtube', platform_id: id, format: 'long', url: 'https://www.youtube.com/watch?v=' + id,
      title: id, caption: null, thumbnail_url: null, published_at, created_at: fresh, source: 'tracked', views, likes: null, comments: null, shares: null, saves: null, checked_at: fresh });
    const list = [cv('a', 10, '2026-12-01T00:00:00Z'), cv('b', null, '2026-12-03T00:00:00Z'), cv('c', 99, null)];
    expect(sortCreatorVideos(list, 'views', 'desc').map((x) => x.id)).toEqual(['c', 'a', 'b']);
    expect(sortCreatorVideos(list, 'views', 'asc').map((x) => x.id)).toEqual(['a', 'c', 'b']);
    expect(sortCreatorVideos(list, 'date', 'desc').map((x) => x.id)).toEqual(['b', 'a', 'c']);
  });
});
