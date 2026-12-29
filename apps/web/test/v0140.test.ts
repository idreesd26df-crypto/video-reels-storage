import { describe, expect, it } from 'vitest';
import { gain, lateCheck, monthlyRate, parseHistory } from '../src/lib/growth';
import { whatWorks } from '../src/lib/what-works';
import { cleanOffers, priceRange, productResults, profit } from '../src/lib/shop';
import { dropFilter, keepFilter, readFilters, sameFilters } from '../src/lib/saved-filters';
import { emptyFilters, sortRows, viewsPerDay, type VideoRow } from '../src/lib/model';
import type { CreatorVideo } from '../src/lib/creators';

const NOW = Date.parse('2027-01-31T12:00:00Z');
const day = (n: number) => new Date(NOW - n * 86400_000).toISOString();

describe('growth', () => {
  const h = parseHistory({ a: [['2027-01-01', 1000, '50000', 10, null], ['2027-01-24', 1500, '60000', 12, null], ['2027-01-31', 1600, '64000', 13, null]], b: [['2027-01-31', 5, null, null, null]] });
  it('compares with the reading closest to 7 or 30 days before', () => {
    expect(gain(h.get('a'), 'followers', 7, NOW)).toEqual({ gained: 100, days: 7, from: 1500 });
    expect(gain(h.get('a'), 'views', 30, NOW)).toEqual({ gained: 14000, days: 30, from: 50000 });
  });
  it('says nothing with one reading, no reading, or only old ones', () => {
    expect(gain(h.get('b'), 'followers', 7, NOW)).toBeNull();
    expect(gain(undefined, 'followers', 7, NOW)).toBeNull();
    expect(gain(h.get('a'), 'likes', 7, NOW)).toBeNull();
    expect(gain(h.get('a'), 'followers', 7, NOW + 20 * 86400_000)).toBeNull();
  });
  it('says how many days it really covers, and loses as well as gains', () => {
    const p = parseHistory({ a: [['2027-01-29', 100, null, null, null], ['2027-01-31', 90, null, null, null]] }).get('a');
    expect(gain(p, 'followers', 7, NOW)).toEqual({ gained: -10, days: 2, from: 100 });
  });
  it('compares big and small creators by share', () => {
    expect(monthlyRate({ gained: 10, days: 15, from: 100 })).toBeCloseTo(0.2);
    expect(monthlyRate(null)).toBeNull();
  });
  it('notices a daily check that stopped, for tracked YouTube channels only', () => {
    const yt = { platform: 'youtube', tracked: true, last_checked_at: day(3) };
    expect(lateCheck([yt], NOW)).toEqual({ count: 1, last: day(3) });
    expect(lateCheck([{ ...yt, last_checked_at: day(1) }], NOW)).toBeNull();
    expect(lateCheck([{ ...yt, platform: 'tiktok' }, { ...yt, tracked: false }], NOW)).toBeNull();
    expect(lateCheck([{ ...yt, last_checked_at: null, added_at: day(0.5) }], NOW)).toBeNull();
    expect(lateCheck([{ ...yt, last_checked_at: null, added_at: day(4) }], NOW)).toEqual({ count: 1, last: null });
  });
});

describe('what works', () => {
  const v = (i: number, title: string, views: number, o: Partial<CreatorVideo> = {}) => ({ id: `v${i}`, platform: 'youtube', format: 'long', url: 'https://www.youtube.com/watch?v=x', title, caption: null, thumbnail_url: null, views, likes: null, comments: null, shares: null, saves: null,
    published_at: day(10 + i), checked_at: null, ...o }) as unknown as CreatorVideo;
  const list = [...Array.from({ length: 6 }, (_, i) => v(i, `Is this pan worth it?`, 3000, { duration_s: 200 })), ...Array.from({ length: 6 }, (_, i) => v(10 + i, `Kitchen tour`, 1000, { duration_s: 900 }))];
  it('finds what the better videos share', () => {
    const w = whatWorks(list, { timeZone: 'UTC', now: NOW })!;
    expect(w.videos).toBe(12);
    expect(w.better.find((t) => t.label === 'Asks a question')).toMatchObject({ videos: 6, median: 3000, rest: 1000, times: 3 });
    expect(w.better.some((t) => t.label === 'Under 5 minutes')).toBe(true);
    expect(w.worse.some((t) => t.label === '10 to 20 minutes')).toBe(true);
  });
  it('needs 10 videos that are at least 3 days old', () => {
    expect(whatWorks(list.slice(0, 9), { timeZone: 'UTC', now: NOW })).toBeNull();
    expect(whatWorks(list.map((x) => ({ ...x, published_at: day(1) })), { timeZone: 'UTC', now: NOW })).toBeNull();
  });
  it('claims nothing when all do the same', () => {
    const w = whatWorks(list.map((x) => ({ ...x, views: 1000 })), { timeZone: 'UTC', now: NOW })!;
    expect([...w.better, ...w.worse]).toEqual([]);
  });
});

describe('product money', () => {
  it('works out profit, margin and break-even from the costs', () => {
    expect(profit({ price: 30, cost: 8, shipping: 4, fee_pct: 10, commission_pct: null })).toEqual({ perSale: 15, margin: 0.5, own: true, breakEven: 2 });
  });
  it('uses the commission without a cost, and says nothing without a price', () => {
    expect(profit({ price: 20, commission_pct: 15 })).toMatchObject({ perSale: 3, own: false });
    expect(profit({ price: null, commission_pct: 15, cost: 3 })).toBeNull();
    expect(profit({ price: 20, commission_pct: null })).toBeNull();
  });
  it('shows a loss as a loss', () => expect(profit({ price: 10, cost: 9, shipping: 3, commission_pct: null })).toMatchObject({ perSale: -2, breakEven: null }));
  it('adds up the results of its own videos and names the best', () => {
    const it1 = { product_id: 'p', title: 'A', hook: 'Hook A', work: { result: { views: 1000, spend: 50, sales: 60 } } }, it2 = { product_id: 'p', title: 'B', hook: null, work: { result: { views: 500, spend: 50, sales: 240 } } };
    const r = productResults([it1, it2, { product_id: 'p', title: 'C', hook: null, work: {} }, { ...it1, product_id: 'q' }] as never, [{ id: 'p', price: 30, cost: 8, shipping: 4, fee_pct: 10, commission_pct: null }]).get('p')!;
    expect(r).toMatchObject({ videos: 2, views: 1500, spend: 100, sales: 300, roas: 3, left: 50, best: { title: 'B' } });
  });
  it('does not guess what is left without a margin', () =>
    expect(productResults([{ product_id: 'p', title: 'A', hook: null, work: { result: { sales: 60 } } }] as never, [{ id: 'p', price: 30, commission_pct: null }]).get('p')).toMatchObject({ left: null, roas: null }));
  it('keeps offers tidy', () => {
    const l = cleanOffers([{ kind: 'supplier', name: '', price: '2.5', url: '' }, { kind: 'shop', name: ' ', price: '', url: '' }, { kind: 'supplier', name: 'Made-up', price: '', url: 'https://example.com' }]);
    expect(l).toEqual([{ kind: 'supplier', name: 'Supplier', price: 2.5, url: null }, { kind: 'supplier', name: 'Made-up', price: null, url: 'https://example.com' }]);
    expect(priceRange(l, 'supplier')).toEqual({ low: 2.5, high: 2.5, count: 1 });
    expect(priceRange(l, 'shop')).toBeNull();
  });
});

describe('Library', () => {
  const row = (id: string, views: number, daysOld: number) => ({ id, platform: 'tiktok', created_at: day(0), published_at: day(daysOld), video_stats: [{ views, likes: null, comments: null, shares: null, taken_at: day(0) }], alerts: null }) as unknown as VideoRow;
  it('sorts by views per day, so a new fast video comes before an old big one', () => {
    const fast = row('fast', 50000, 2), big = row('big', 300000, 300);
    expect(viewsPerDay(fast, NOW)).toBe(25000);
    expect(sortRows([big, fast], 'per_day', NOW).map((r) => r.id)).toEqual(['fast', 'big']);
  });
  it('does not blow up a video under a day old, nor guess without a date', () => {
    expect(viewsPerDay(row('x', 500, 0.1), NOW)).toBe(500);
    expect(viewsPerDay({ ...row('x', 500, 1), published_at: null }, NOW)).toBeNull();
  });
  it('keeps filters under a name, for each library', () => {
    const m = new Map<string, string>(); const store = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
    keepFilter('a', 'Fast', { ...emptyFilters, sort: 'per_day' }, store);
    expect(readFilters('b', store)).toEqual([]);
    expect(sameFilters(readFilters('a', store)[0]!.f, { ...emptyFilters, sort: 'per_day' })).toBe(true);
    expect(keepFilter('a', 'fast', emptyFilters, store)).toHaveLength(1);
    expect(dropFilter('a', 'fast', store)).toEqual([]);
    m.set('vl-filters-a', '{broken'); expect(readFilters('a', store)).toEqual([]);
  });
});
