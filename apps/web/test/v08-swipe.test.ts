import { describe, expect, it } from 'vitest';
import type { HookEntry } from '../src/lib/hooks';
import type { VideoRow } from '../src/lib/model';
import { groupSwipe, swipeCsv, swipeHtml, swipeMarkdown, swipeText, UNTYPED } from '../src/lib/swipe';

// Made-up hooks only
const video = (id: string, platform: VideoRow['platform'] = 'tiktok'): VideoRow => ({
  id, platform, platform_id: id, format: 'short', source: 'saved', url: `https://example.com/v/${id}`, title: null, caption: null, notes: null,
  thumbnail_url: null, published_at: null, created_at: '2026-12-01T00:00:00Z', folder_id: null, account_id: null,
  accounts: { handle: 'made.up.shop', display_name: null }, profiles: null, video_stats: [], video_tags: [], alerts: null, video_products: [],
});
const h = (id: string, text: string, hookTags: string[], views: number | null, o: Partial<HookEntry> = {}): HookEntry =>
  ({ key: `${id}:caption`, text, source: 'caption', video: video(id), views, outlier: null, hookTags, formatTags: ['demo'], ...o });

const list = [
  h('a', 'POV: you stopped buying smoothies', ['pov'], 120_000, { outlier: 4.5 }),
  h('b', 'Nobody tells you this about air fryers', ['secret'], 9_000),
  h('c', 'This $19 blender replaced my juicer', [], 50_000),
  h('d', 'POV: your dorm has a smoothie bar', ['pov', 'secret'], 300_000),
  h('e', '=HYPERLINK("https://example.com") steal this hook', ['secret'], null),
];

describe('hook swipe file', () => {
  it('groups by hook type (first type), biggest group first, untyped last, best hooks first in each group', () => {
    const g = groupSwipe(list);
    expect(g.map((x) => x.type)).toEqual(['pov', 'secret', UNTYPED]);
    expect(g[0]!.hooks.map((x) => x.video.id)).toEqual(['d', 'a']);
    expect(g[1]!.hooks.map((x) => x.video.id)).toEqual(['b', 'e']);
    expect(g[2]!.hooks.map((x) => x.video.id)).toEqual(['c']);
  });
  it('Markdown has a heading per type, numbered hooks with views, outlier, platform and the link', () => {
    const md = swipeMarkdown('Kitchen swipe file', list, '2026-12-28');
    expect(md).toContain('# Kitchen swipe file');
    expect(md).toContain('5 hooks · 2026-12-28');
    expect(md).toContain('## pov (2)');
    expect(md).toContain('1. “POV: your dorm has a smoothie bar”');
    expect(md).toContain('300K views');
    expect(md).toContain('4.5x usual');
    expect(md).toContain('[TikTok](https://example.com/v/a)');
    expect(md).toContain(`## ${UNTYPED} (1)`);
    expect(md.indexOf('## pov')).toBeLessThan(md.indexOf('## secret'));
  });
  it('Markdown escapes characters that would break the list (brackets, stars, backticks)', () => {
    const md = swipeMarkdown('T', [h('x', 'Use *this* [trick] `now` today please', ['t'], 1)], '2026-12-28');
    expect(md).toContain('“Use \\*this\\* \\[trick\\] \\`now\\` today please”');
  });
  it('CSV has the type column and neutralises formula-like text', () => {
    const csv = swipeCsv(list);
    const lines = csv.trim().split('\r\n');
    expect(lines[0]).toBe('Hook type,Hook,Views,Outlier (x usual),Platform,Formats,From,Creator,Link');
    expect(lines).toHaveLength(6);
    expect(csv).toContain(`"'=HYPERLINK(""https://example.com"") steal this hook"`);
  });
  it('plain text (Copy all) lists the hooks under each type, nothing else', () => {
    const t = swipeText(list);
    expect(t.split('\n')[0]).toBe('POV (2)');
    expect(t).toContain('- POV: your dorm has a smoothie bar');
    expect(t).not.toContain('example.com/v/'); // no video links, just the lines
  });
  it('printable HTML escapes hook text', () => {
    const html = swipeHtml('Swipe <file>', [h('x', '<img src=x onerror=alert(1)> hook line here', ['t'], 1)], '2026-12-28');
    expect(html).toContain('Swipe &lt;file&gt;');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).not.toContain('<img');
  });
});
