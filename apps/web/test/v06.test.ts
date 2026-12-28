import { describe, expect, it } from 'vitest';
import { bestStats, formatCount, type VideoRow } from '../src/lib/model';
import { csvCell, libraryCsv, pipelineCsv, toCsv } from '../src/lib/csv';
import { collectHooks, filterHooks, firstLine, hookTypeStats } from '../src/lib/hooks';
import { accountInsights, localSlot } from '../src/lib/insights';
import { productBoard, sortBoard, type ResearchVideo } from '../src/lib/research';
import { addDays, isOverdue, localDate } from '../src/lib/dates';

const v = (o: Partial<VideoRow>): VideoRow => ({
  id: 'x', platform: 'tiktok', platform_id: '1', format: 'short', source: 'saved', url: 'https://example.com/v', title: null, caption: null,
  notes: null, thumbnail_url: null, published_at: null, created_at: '2026-12-01T00:00:00Z', folder_id: null, account_id: null,
  accounts: null, profiles: null, video_stats: [], video_tags: [], alerts: null, video_products: [], ...o,
});
const stats = (views: unknown, likes: unknown = null) => [{ views, likes, comments: null, taken_at: '2026-12-02T00:00:00Z' }] as VideoRow['video_stats'];

describe('bug: huge counts on library cards', () => {
  it('shows billions with three significant digits (6.28B, not 6.28 or 6.3B)', () => {
    const gangnam = v({ video_stats: stats(6_283_456_789, 32_500_000) });
    const s = bestStats(gangnam);
    expect(`${formatCount(s.views)} views · ${formatCount(s.likes)} likes`).toBe('6.28B views · 32.5M likes');
    expect(formatCount(bestStats(v({ video_stats: stats(1_981_234_567, 19_600_000) })).views)).toBe('1.98B');
  });
  it('reads counts that come back from the database as text and still sorts them as numbers', () => {
    const s = bestStats(v({ video_stats: stats('6283456789', '32500000') }));
    expect(s).toEqual({ views: 6283456789, likes: 32500000, comments: null, shares: null });
    expect(typeof s.views).toBe('number');
  });
});

describe('CSV export', () => {
  it('quotes commas, quotes and new lines, and defuses formulas from other people\'s captions', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('line1\nline2')).toBe('"line1\nline2"');
    expect(csvCell('=HYPERLINK("http://example.com")')).toBe('"\'=HYPERLINK(""http://example.com"")"');
    expect(csvCell('+1 trick')).toBe("'+1 trick");
    expect(csvCell('@made.up')).toBe("'@made.up");
    expect(csvCell(-5)).toBe('-5');
    expect(csvCell(null)).toBe('');
    expect(csvCell(true)).toBe('yes');
    expect(toCsv(['a', 'b'], [[1, 'x']])).toBe('a,b\r\n1,x\r\n');
  });
  it('exports the library with views, hook, tags, folder and link', () => {
    const csv = libraryCsv([v({ caption: 'Made-up, caption', video_stats: stats(1500), folder_id: 'f1', breakdowns: { hook: 'POV: made up' },
      video_tags: [{ added_by: 'member', tags: { id: 't', kind: 'hook', name: 'pov' } }], profiles: { display_name: 'Alex Demo' } })], [{ id: 'f1', name: 'Best hooks' }]);
    const [head, row] = csv.trim().split('\r\n');
    expect(head).toMatch(/^Saved,Platform,Format,Title,Caption/);
    expect(row).toContain('"Made-up, caption"');
    expect(row).toContain(',1500,');
    expect(row).toContain('POV: made up');
    expect(row).toContain('hook: pov');
    expect(row).toContain('Best hooks');
    expect(row).toContain('Alex Demo');
    expect(row!.endsWith('https://example.com/v')).toBe(true);
  });
  it('exports the pipeline with people, products and where it was posted', () => {
    const csv = pipelineCsv([{ title: 'My version', stage: 'scripted', due_date: '2026-12-30', assignee_id: 'u1', platforms: ['tiktok', 'reels'], repurpose: { tiktok: true, reels: false }, hook: 'Stop buying smoothies', product_id: 'p1', notes: null, videos: { url: 'https://example.com/ref' } }],
      [{ user_id: 'u1', display_name: 'Sam Demo' }], [{ id: 'p1', name: 'Made-up blender' }]);
    expect(csv.split('\r\n')[1]).toBe('My version,scripted,2026-12-30,Sam Demo,tiktok; reels,tiktok,Stop buying smoothies,Made-up blender,,https://example.com/ref,,,,,,,');
  });
});

describe('hook swipe file', () => {
  it('takes the first real line of a caption, without trailing hashtags', () => {
    expect(firstLine('POV: you stopped buying smoothies #kitchen #tiktokmademebuyit\nmore text')).toBe('POV: you stopped buying smoothies');
    expect(firstLine('\n\n  This $19 blender replaced my juicer  ')).toBe('This $19 blender replaced my juicer');
    expect(firstLine('#ad #fyp')).toBeNull();
    expect(firstLine('wow')).toBeNull();
    expect(firstLine(null)).toBeNull();
    expect(firstLine('word '.repeat(60))!.length).toBeLessThanOrEqual(160);
  });
  const rows = [
    v({ id: 'a', caption: 'POV: you stopped buying smoothies #fyp', video_stats: stats(9000), breakdowns: { hook: 'Opens on a smoothie bill' }, alerts: { ratio: 5 },
      video_tags: [{ added_by: 'member', tags: { id: 't1', kind: 'hook', name: 'pov' } }, { added_by: 'ai', tags: { id: 't2', kind: 'format', name: 'demo' } }] }),
    v({ id: 'b', caption: 'pov: you stopped buying smoothies!!', video_stats: stats(500) }),
    v({ id: 'c', platform: 'youtube', format: 'long', title: 'I tested 10 viral kitchen gadgets', video_stats: stats(120000) }),
    v({ id: 'd', caption: 'Archived hook line here', archived_at: '2026-12-02T00:00:00Z' }),
    v({ id: 'e', caption: 'Tracked hook line here', source: 'tracked' }),
  ];
  it('collects kept hooks, caption lines and long titles, once each, best version kept', () => {
    const hooks = collectHooks(rows);
    expect(hooks.map((h) => h.text).sort()).toEqual(['I tested 10 viral kitchen gadgets', 'Opens on a smoothie bill', 'POV: you stopped buying smoothies']);
    expect(hooks.find((h) => h.text.startsWith('POV'))!.video.id).toBe('a');
    expect(collectHooks(rows, { includeTracked: true }).some((h) => h.text === 'Tracked hook line here')).toBe(true);
  });
  it('filters by hook type, format, platform and words, sorted by views or outliers', () => {
    const hooks = collectHooks(rows);
    expect(filterHooks(hooks, { sort: 'views' })[0]!.video.id).toBe('c');
    expect(filterHooks(hooks, { sort: 'outlier' })[0]!.video.id).toBe('a');
    expect(filterHooks(hooks, { hookTag: 'pov' }).every((h) => h.video.id === 'a')).toBe(true);
    expect(filterHooks(hooks, { format: 'demo', source: 'breakdown' }).map((h) => h.text)).toEqual(['Opens on a smoothie bill']);
    expect(filterHooks(hooks, { platform: 'youtube' })).toHaveLength(1);
    expect(filterHooks(hooks, { q: 'smoothie bill' })).toHaveLength(1);
  });
  it('ranks hook types by their middle views', () => {
    expect(hookTypeStats(rows)).toEqual([{ name: 'pov', videos: 1, medianViews: 9000, outliers: 1 }]);
  });
});

describe('competitor insights', () => {
  const now = Date.parse('2026-12-27T12:00:00Z');
  // Made-up posts: Tuesday evenings (Sydney time) do best
  const p = (iso: string, views: number, extra: Partial<{ alert: boolean; format: 'long' | 'short'; tags: string[] }> = {}) => ({ published_at: iso, views, format: 'short' as const, ...extra });
  const posts = [
    p('2026-12-22T08:30:00Z', 90000, { alert: true, tags: ['pov'] }), // Tue 19:30 Sydney
    p('2026-12-15T08:00:00Z', 70000, { tags: ['pov'] }), // Tue 19:00
    p('2026-12-17T00:00:00Z', 5000), // Thu 11:00
    p('2026-12-24T00:30:00Z', 7000), // Thu 11:30
    p('2026-12-20T03:00:00Z', 6000, { format: 'long' }),
    p('2026-08-01T00:00:00Z', 999999), // older than 90 days: left out
  ];
  it('finds posting frequency, middle views, outlier rate, best day and time window in the viewer\'s time zone', () => {
    const i = accountInsights(posts, { timeZone: 'Australia/Sydney', now });
    expect(i.posts).toBe(5);
    expect(i.medianViews).toBe(7000);
    expect(i.outlierRate).toBeCloseTo(0.2);
    expect(i.bestDay).toEqual({ day: 'Tue', median: 80000, posts: 2 });
    expect(i.bestTime).toEqual({ from: 18, to: 21, median: 80000, posts: 2 });
    expect(i.perWeek).toBeGreaterThan(1.5);
    expect(i.formats).toEqual([{ format: 'short', posts: 4, median: 38500 }, { format: 'long', posts: 1, median: 6000 }]);
    expect(i.topTags).toEqual([{ name: 'pov', posts: 2 }]);
  });
  it('says nothing about days or times without at least two posts in a slot', () => {
    const i = accountInsights([p('2026-12-22T08:30:00Z', 100)], { timeZone: 'UTC', now });
    expect(i.bestDay).toBeNull();
    expect(i.bestTime).toBeNull();
    expect(i.perWeek).toBeNull(); expect(i.perDay).toBeNull();
    expect(accountInsights([], { timeZone: 'UTC', now }).outlierRate).toBeNull();
  });
  it('turns a moment into a local weekday and hour', () => {
    expect(localSlot('2026-12-22T08:30:00Z', 'Australia/Sydney')).toEqual({ day: 'Tue', hour: 19 });
    expect(localSlot('2026-12-22T08:30:00Z', 'America/Los_Angeles')).toEqual({ day: 'Tue', hour: 0 });
    expect(localSlot('nope', 'UTC')).toBeNull();
  });
});

describe('product research board', () => {
  const rv = (o: Partial<ResearchVideo>): ResearchVideo => ({ id: 'v', title: null, caption: null, platform: 'tiktok', account_id: null, url: 'https://example.com', hook: null, hookTag: null, views: null, gained: null, ...o });
  const products = [
    { id: 'p1', name: 'Made-up blender', url: null, price: 20, currency: 'USD', commission_pct: 15, shop_name: null, notes: null },
    { id: 'p2', name: 'Made-up lamp', url: null, price: 40, currency: 'USD', commission_pct: 10, shop_name: null, notes: null },
    { id: 'p3', name: 'Nothing linked', url: null, price: null, currency: null, commission_pct: null, shop_name: null, notes: null },
  ];
  const links = [
    { product_id: 'p1', video: rv({ id: 'a', views: 10000, gained: 4000, account_id: 'c1', caption: 'This blender is tiny but mighty #fyp' }) },
    { product_id: 'p1', video: rv({ id: 'b', views: 30000, gained: 500, account_id: 'c2', hook: 'Stop buying smoothies' }) },
    { product_id: 'p1', video: rv({ id: 'b', views: 30000, gained: 500, account_id: 'c2' }) },
    { product_id: 'p2', video: rv({ id: 'c', views: 90000, gained: 100, account_id: 'c1', hookTag: 'pov' }) },
  ];
  it('adds up views, creators, momentum and picks the best hook from the most viewed video', () => {
    const [p1, p2, p3] = productBoard(products, links);
    expect(p1).toMatchObject({ total: 40000, avg: 20000, creators: 2, gained: 4500, perSale: 3, bestHook: { text: 'Stop buying smoothies', views: 30000, videoId: 'b' } });
    expect(p1!.videos.map((x) => x.id)).toEqual(['b', 'a']);
    expect(p2!.bestHook!.text).toBe('pov');
    expect(p3).toMatchObject({ total: 0, avg: null, creators: 0, gained: null, perSale: null, bestHook: null });
  });
  it('sorts by momentum, views, earnings and name', () => {
    const rows = productBoard(products, links);
    expect(sortBoard(rows, 'momentum').map((r) => r.product.id)).toEqual(['p1', 'p2', 'p3']);
    expect(sortBoard(rows, 'views').map((r) => r.product.id)).toEqual(['p2', 'p1', 'p3']);
    expect(sortBoard(rows, 'earn').map((r) => r.product.id)).toEqual(['p2', 'p1', 'p3']);
    expect(sortBoard(rows, 'name').map((r) => r.product.id)).toEqual(['p1', 'p2', 'p3']);
  });
});

describe('dates where the person is', () => {
  it('uses the local date, moves by calendar days and flags overdue items', () => {
    expect(localDate(new Date(2026, 11, 27, 0, 30))).toBe('2026-12-27');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(isOverdue('2026-12-26', 'made', '2026-12-27')).toBe(true);
    expect(isOverdue('2026-12-27', 'made', '2026-12-27')).toBe(false);
    expect(isOverdue('2026-12-01', 'posted', '2026-12-27')).toBe(false);
    expect(isOverdue(null, 'saved', '2026-12-27')).toBe(false);
  });
});
