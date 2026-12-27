import { describe, it, expect } from 'vitest';
import { applyFilters, emptyFilters, hookOf, matchesSearch, moveCursor, weeklyDigest, type VideoRow } from '../src/lib/model';

const v = (o: Partial<VideoRow>): VideoRow => ({
  id: 'x', platform: 'tiktok', platform_id: '1', format: 'short', source: 'saved', url: 'https://example.com', title: null, caption: null,
  notes: null, thumbnail_url: null, published_at: null, created_at: '2026-12-01T00:00:00Z', folder_id: null, account_id: null,
  accounts: null, profiles: null, video_stats: [], video_tags: [], alerts: [], video_products: [], ...o,
});
const now = Date.parse('2026-12-27T12:00:00Z');
const day = 86400_000;
const at = (daysAgo: number) => new Date(now - daysAgo * day).toISOString();
const stats = (views: number) => [{ views, likes: null, comments: null, taken_at: at(0) }];

const rows = [
  v({ id: 'a', caption: 'Mini blender for smoothies', created_at: at(1), profiles: { display_name: 'Alex Demo' }, breakdowns: { hook: 'POV: you stopped buying smoothies' }, video_stats: stats(12000), alerts: { ratio: 6.1 },
      video_tags: [{ added_by: 'member', tags: { id: 't1', kind: 'hook', name: 'POV' } }] }),
  v({ id: 'b', platform: 'youtube', title: 'Kitchen gadget review', created_at: at(3), profiles: { display_name: 'Sam Demo' }, video_stats: stats(90000), alerts: { ratio: 3.2 },
      video_tags: [{ added_by: 'ai', tags: { id: 't1', kind: 'hook', name: 'POV' } }, { added_by: 'member', tags: { id: 't2', kind: 'format', name: 'listicle' } }] }),
  v({ id: 'c', caption: 'Unboxing a lamp', created_at: at(10), profiles: { display_name: 'Sam Demo' }, video_stats: stats(400) }),
  v({ id: 'd', caption: 'Old archived', created_at: at(2), archived_at: at(1), profiles: { display_name: 'Alex Demo' } }),
  v({ id: 'e', source: 'tracked', caption: 'Tracked post', created_at: at(1) }),
];

describe('library search and filters', () => {
  it('matches every word anywhere: caption, hook, tags, saver', () => {
    expect(applyFilters(rows, { ...emptyFilters, search: 'pov smoothies' }, now).map((r) => r.id)).toEqual(['a']);
    expect(applyFilters(rows, { ...emptyFilters, search: 'sam' }, now).map((r) => r.id)).toEqual(['b', 'c']);
    expect(applyFilters(rows, { ...emptyFilters, search: '#listicle' }, now).map((r) => r.id)).toEqual(['b']);
    expect(matchesSearch('a b c', '   ')).toBe(true);
  });
  it('filters by who saved it and by when', () => {
    expect(applyFilters(rows, { ...emptyFilters, savedBy: 'Sam Demo' }, now).map((r) => r.id)).toEqual(['b', 'c']);
    expect(applyFilters(rows, { ...emptyFilters, since: '7' }, now).map((r) => r.id)).toEqual(['a', 'b']);
    expect(applyFilters(rows, { ...emptyFilters, since: '1' }, now).map((r) => r.id)).toEqual(['a']);
  });
  it('reads the kept hook in either shape the API returns', () => {
    expect(hookOf({ breakdowns: { hook: ' Wait for it ' } })).toBe('Wait for it');
    expect(hookOf({ breakdowns: [{ hook: 'Stop scrolling' }] })).toBe('Stop scrolling');
    expect(hookOf({ breakdowns: null })).toBeNull();
    expect(hookOf({})).toBeNull();
  });
});

describe('j/k keyboard cursor', () => {
  it('starts at the first card, stays inside the grid', () => {
    expect(moveCursor(-1, 1, 5)).toBe(0);
    expect(moveCursor(-1, -1, 5)).toBe(4);
    expect(moveCursor(4, 1, 5)).toBe(4);
    expect(moveCursor(0, -1, 5)).toBe(0);
    expect(moveCursor(2, 1, 0)).toBe(-1);
  });
});

describe('weekly digest', () => {
  it('ranks this week\'s saves by outlier and views, counts savers and tags, skips archived and tracked', () => {
    const d = weeklyDigest(rows, now);
    expect(d.saved).toBe(2);
    expect(d.topOutliers.map((r) => r.id)).toEqual(['a', 'b']);
    expect(d.mostViewed.map((r) => r.id)).toEqual(['b', 'a']);
    expect(d.savers).toEqual([{ name: 'Alex Demo', count: 1 }, { name: 'Sam Demo', count: 1 }]);
    expect(d.tags[0]).toEqual({ name: 'hook: POV', count: 2 });
    expect(d.platforms).toEqual({ tiktok: 1, youtube: 1 });
  });
  it('a longer period takes in older saves', () => {
    expect(weeklyDigest(rows, now, 30).saved).toBe(3);
  });
});
