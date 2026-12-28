import { describe, it, expect } from 'vitest';
import { applyFilters, bestStats, emptyFilters, formatCount, monthGrid, parseAccountUrl, timeAgo, initials, type VideoRow } from '../src/lib/model';

const v = (o: Partial<VideoRow>): VideoRow => ({
  id: 'x', platform: 'tiktok', platform_id: '1', format: 'short', source: 'saved', url: 'https://example.com', title: null, caption: null,
  notes: null, thumbnail_url: null, published_at: null, created_at: '2026-12-01T00:00:00Z', folder_id: null, account_id: null,
  accounts: null, profiles: null, video_stats: [], video_tags: [], alerts: [], video_products: [], ...o,
});

const rows = [
  v({ id: 'a', caption: 'Cheap kitchen gadget', created_at: '2026-12-03T00:00:00Z', video_stats: [{ views: 500, likes: 5, comments: 1, taken_at: '2026-12-03T00:00:00Z' }],
      video_tags: [{ added_by: 'member', tags: { id: 't1', kind: 'hook', name: 'question' } }], video_products: [{ products: { id: 'p1', name: 'Gadget' } }] }),
  v({ id: 'b', platform: 'youtube', format: 'long', title: 'Long review', created_at: '2026-12-02T00:00:00Z', alerts: [{ ratio: 4.5 }],
      video_stats: [{ views: 9000, likes: null, comments: null, taken_at: '2026-12-02T00:00:00Z' }] }),
  v({ id: 'c', caption: 'Unboxing', created_at: '2026-12-01T00:00:00Z', folder_id: 'f1', accounts: { handle: 'madeupshop', display_name: null } }),
  v({ id: 'd', source: 'tracked', caption: 'Tracked post', created_at: '2026-12-04T00:00:00Z' }),
];

describe('applyFilters', () => {
  it('hides tracked posts unless asked, newest first', () => {
    expect(applyFilters(rows, emptyFilters).map((r) => r.id)).toEqual(['a', 'b', 'c']);
    expect(applyFilters(rows, { ...emptyFilters, includeTracked: true }).map((r) => r.id)).toEqual(['d', 'a', 'b', 'c']);
  });
  it('sorts by views and by outlier', () => {
    expect(applyFilters(rows, { ...emptyFilters, sort: 'views' }).map((r) => r.id)).toEqual(['b', 'a', 'c']);
    expect(applyFilters(rows, { ...emptyFilters, sort: 'outlier' }).map((r) => r.id)[0]).toBe('b');
  });
  it('filters by platform, format, folder, tag and product', () => {
    expect(applyFilters(rows, { ...emptyFilters, platform: 'youtube' }).map((r) => r.id)).toEqual(['b']);
    expect(applyFilters(rows, { ...emptyFilters, format: 'short' }).map((r) => r.id)).toEqual(['a', 'c']);
    expect(applyFilters(rows, { ...emptyFilters, folder: 'f1' }).map((r) => r.id)).toEqual(['c']);
    expect(applyFilters(rows, { ...emptyFilters, tag: 'hook:question' }).map((r) => r.id)).toEqual(['a']);
    expect(applyFilters(rows, { ...emptyFilters, product: 'p1' }).map((r) => r.id)).toEqual(['a']);
  });
  it('searches caption, title, creator, tags and products, ignoring case', () => {
    expect(applyFilters(rows, { ...emptyFilters, search: 'KITCHEN' }).map((r) => r.id)).toEqual(['a']);
    expect(applyFilters(rows, { ...emptyFilters, search: 'madeupshop' }).map((r) => r.id)).toEqual(['c']);
    expect(applyFilters(rows, { ...emptyFilters, search: 'gadget' }).map((r) => r.id)).toEqual(['a']);
  });
});

describe('helpers', () => {
  it('bestStats keeps the latest known value of each count', () => {
    expect(bestStats(v({ video_stats: [
      { views: 100, likes: 10, comments: null, taken_at: '2026-12-01T00:00:00Z' },
      { views: 300, likes: null, comments: null, taken_at: '2026-12-02T00:00:00Z' },
    ] }))).toEqual({ views: 300, likes: 10, comments: null, shares: null });
  });
  it.each([[null, '—'], [999, '999'], [1500, '1.5K'], [2000000, '2M'], [3100000000, '3.1B']])('formatCount %s', (n, s) => expect(formatCount(n as number | null)).toBe(s));
  it('timeAgo and initials', () => {
    const now = Date.parse('2026-12-24T12:00:00Z');
    expect(timeAgo('2026-12-24T11:30:00Z', now)).toBe('30m ago');
    expect(timeAgo('2026-12-22T12:00:00Z', now)).toBe('2d ago');
    expect(initials('Made Up Person')).toBe('MU');
    expect(initials(null)).toBe('?');
  });
  it('parses pasted account links', () => {
    expect(parseAccountUrl('https://www.tiktok.com/@madeup.shop')).toEqual({ platform: 'tiktok', handle: 'madeup.shop', url: 'https://www.tiktok.com/@madeup.shop' });
    expect(parseAccountUrl('https://instagram.com/madeupbrand/')).toMatchObject({ platform: 'instagram', handle: 'madeupbrand' });
    expect(parseAccountUrl('https://www.youtube.com/channel/UCmadeup0000000000000000')).toMatchObject({ platform: 'youtube', platform_account_id: 'UCmadeup0000000000000000' });
    expect(parseAccountUrl('https://www.instagram.com/reel/abc/')).toBeNull();
    expect(parseAccountUrl('https://www.youtube.com/@SomeHandle/videos')).toEqual({ platform: 'youtube', handle: '@somehandle', url: 'https://www.youtube.com/@somehandle' });
    expect(parseAccountUrl('youtube.com/@madeup.shop')).toMatchObject({ handle: '@madeup.shop' });
    expect(parseAccountUrl('https://www.youtube.com/user/MadeUpOld')).toMatchObject({ handle: 'user:MadeUpOld', url: 'https://www.youtube.com/user/MadeUpOld' });
    expect(parseAccountUrl('https://www.youtube.com/c/MadeUpCustom')).toBeNull();
    expect(parseAccountUrl('https://www.youtube.com/watch?v=abc')).toBeNull();
    expect(parseAccountUrl('https://www.instagram.com/MadeUpBrand/')).toMatchObject({ handle: 'madeupbrand' });
    expect(parseAccountUrl('not a url')).toBeNull();
  });
  it('builds a Monday-first month grid', () => {
    const g = monthGrid(2026, 11); // December 2026 starts on a Tuesday
    expect(g[0]).toEqual({ date: '2026-11-30', inMonth: false });
    expect(g[1]).toEqual({ date: '2026-12-01', inMonth: true });
    expect(g.length % 7).toBe(0);
    expect(g.filter((d) => d.inMonth)).toHaveLength(31);
  });
});

import { outlier } from '../src/lib/model';
describe('outlier', () => {
  it('reads the one-to-one object shape, null and arrays', () => {
    expect(outlier({ alerts: null })).toBeNull();
    expect(outlier({ alerts: { ratio: 4.5 } })).toBe(4.5);
    expect(outlier({ alerts: [{ ratio: 3 }, { ratio: 5 }] })).toBe(5);
    expect(outlier({ alerts: [] })).toBeNull();
  });
});

import { accountLabel } from '../src/lib/model';
describe('accountLabel', () => {
  it('names creators without showing channel IDs', () => {
    expect(accountLabel({ platform: 'youtube', handle: 'UCmadeup0000000000000000', display_name: null })).toBe('YouTube channel');
    expect(accountLabel({ platform: 'youtube', handle: '@madeup', display_name: null })).toBe('@madeup');
    expect(accountLabel({ platform: 'youtube', handle: 'user:MadeUp', display_name: null })).toBe('MadeUp');
    expect(accountLabel({ platform: 'instagram', handle: 'madeup', display_name: 'Made Up' })).toBe('Made Up');
    expect(accountLabel({ platform: 'tiktok', handle: 'madeup', display_name: null })).toBe('@madeup');
  });
});
