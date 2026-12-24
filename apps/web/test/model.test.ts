import { describe, it, expect } from 'vitest';
import { applyFilters, bestStats, emptyFilters, formatCount, type VideoRow } from '../src/model';

const v = (o: Partial<VideoRow>): VideoRow => ({
  id: 'x', platform: 'tiktok', platform_id: '1', format: 'short', url: 'https://example.com', title: null, caption: null,
  notes: null, thumbnail_url: null, published_at: null, created_at: '2026-12-01T00:00:00Z', folder_id: null,
  accounts: null, profiles: null, video_stats: [], video_tags: [], ...o,
});

const rows = [
  v({ id: 'a', caption: 'Cheap kitchen gadget', created_at: '2026-12-03T00:00:00Z', video_stats: [{ views: 500, likes: 5, comments: 1, taken_at: '2026-12-03T00:00:00Z' }],
      video_tags: [{ added_by: 'member', tags: { kind: 'hook', name: 'question' } }] }),
  v({ id: 'b', platform: 'youtube', format: 'long', title: 'Long review', created_at: '2026-12-02T00:00:00Z',
      video_stats: [{ views: 9000, likes: null, comments: null, taken_at: '2026-12-02T00:00:00Z' }] }),
  v({ id: 'c', caption: 'Unboxing', created_at: '2026-12-01T00:00:00Z', folder_id: 'f1', accounts: { handle: 'madeupshop', display_name: null } }),
];

describe('applyFilters', () => {
  it('sorts newest first by default', () => expect(applyFilters(rows, emptyFilters).map((r) => r.id)).toEqual(['a', 'b', 'c']));
  it('sorts by views with unknown views last', () => expect(applyFilters(rows, { ...emptyFilters, sort: 'views' }).map((r) => r.id)).toEqual(['b', 'a', 'c']));
  it('filters by platform, format, folder and tag', () => {
    expect(applyFilters(rows, { ...emptyFilters, platform: 'youtube' }).map((r) => r.id)).toEqual(['b']);
    expect(applyFilters(rows, { ...emptyFilters, format: 'short' }).map((r) => r.id)).toEqual(['a', 'c']);
    expect(applyFilters(rows, { ...emptyFilters, folder: 'f1' }).map((r) => r.id)).toEqual(['c']);
    expect(applyFilters(rows, { ...emptyFilters, tag: 'hook:question' }).map((r) => r.id)).toEqual(['a']);
  });
  it('searches caption, title, creator and tags, ignoring case', () => {
    expect(applyFilters(rows, { ...emptyFilters, search: 'KITCHEN' }).map((r) => r.id)).toEqual(['a']);
    expect(applyFilters(rows, { ...emptyFilters, search: 'madeupshop' }).map((r) => r.id)).toEqual(['c']);
    expect(applyFilters(rows, { ...emptyFilters, search: 'question' }).map((r) => r.id)).toEqual(['a']);
  });
});

describe('bestStats', () => {
  it('keeps the latest known value of each count', () => {
    const r = v({ video_stats: [
      { views: 100, likes: 10, comments: null, taken_at: '2026-12-01T00:00:00Z' },
      { views: 300, likes: null, comments: null, taken_at: '2026-12-02T00:00:00Z' },
    ] });
    expect(bestStats(r)).toEqual({ views: 300, likes: 10, comments: null });
  });
});

describe('formatCount', () => {
  it.each([[null, '—'], [999, '999'], [1500, '1.5K'], [2000000, '2M'], [3100000000, '3.1B']])('%s', (n, s) => expect(formatCount(n as number | null)).toBe(s));
});
