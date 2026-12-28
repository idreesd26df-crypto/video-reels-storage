// @vitest-environment jsdom
// 0.9.2, the parts that read a page: gaps in a read filled from the page's lists, and the sorted grid. Made-up data only.
import { describe, it, expect } from 'vitest';
import type { FeedItem, ReadResult } from '@vl/core';
import { fillRead } from '../lib/cover';
import { bestLine, median, panelCsv, scrollerOf, summaryLine, type PanelItem } from '../lib/creator-panel';

describe('filling a read from the lists the page loaded', () => {
  const read: ReadResult = { platform: 'instagram', platform_id: 'CmadeUp0001', format: 'short', url: 'https://www.instagram.com/reel/CmadeUp0001/', stats: { likes: 7 }, unread_fields: ['caption', 'thumbnail_url', 'title'] };
  const item = { platform: 'instagram', platform_id: 'CmadeUp0001', url: read.url, caption: 'Made-up caption', handle: 'made.up', thumbnail_url: 'https://x.cdninstagram.com/a.jpg', views: 900, likes: 5, comments: 0, shares: null, saves: null, from: 'feed' } as FeedItem;
  it('adds what was missing and never replaces what the page said', () => {
    expect(fillRead(read, item, document)).toMatchObject({ caption: 'Made-up caption', author_handle: 'made.up', thumbnail_url: 'https://x.cdninstagram.com/a.jpg', stats: { views: 900, likes: 7, comments: 0 }, unread_fields: ['title'] });
  });
  it('leaves unknown numbers out, never 0', () => { expect(fillRead(read, undefined, document).stats).toEqual({ views: undefined, likes: 7, comments: undefined, shares: undefined }); });
});

describe('the sorted grid', () => {
  const v = (n: number, o: Partial<PanelItem> = {}): PanelItem => ({ platform_id: `v${n}`, url: `https://www.tiktok.com/@a/video/${n}`, caption: `Video ${n}`, views: n * 1000, likes: n * 100, comments: 0, shares: null, saves: null, published_at: new Date(Date.UTC(2026, 0, n)).toISOString(), ...o } as PanelItem);
  it('sums up a creator only from enough videos, without pinned ones', () => {
    expect(median([1, 2, 3])).toBeNull();
    const ten = Array.from({ length: 9 }, (_, i) => v(i + 1));
    expect(summaryLine([...ten, v(5000, { pinned: true })], Date.UTC(2026, 0, 15))).toBe('Typical video 5K views · 10.0% engagement · 0.6 posts a day (4.5 a week)');
    expect(summaryLine(ten.slice(0, 3))).toBe('');
  });
  it('writes CSV with unknown numbers empty and captions never run as formulas', () => {
    const csv = panelCsv([v(1, { caption: '=HYPERLINK("x")' })]).split('\r\n');
    expect(csv[1]).toBe(`"'=HYPERLINK(""x"")",https://www.tiktok.com/@a/video/1,2026-01-01,,1000,100,0,,,10`);
  });
  it('names the hashtag that beats the creator’s own middle, never from a couple of videos', () => {
    const plain = Array.from({ length: 9 }, (_, i) => v(1, { platform_id: `p${i}`, published_at: null as never }));
    const hot = Array.from({ length: 3 }, (_, i) => v(4, { platform_id: `h${i}`, caption: 'Made-up #AirFryer tip', published_at: null as never }));
    expect(bestLine([...plain, ...hot])).toBe('Works best: #airfryer 4.0×');
    expect(bestLine([...plain, ...hot.slice(0, 2)])).toBe('');
    expect(bestLine(hot)).toBe('');
  });
  it('finds what scrolls the site’s grid', () => {
    document.body.innerHTML = '<div id="s" style="overflow-y:auto"><div id="g"></div></div>';
    const s = document.getElementById('s')!; Object.defineProperty(s, 'scrollHeight', { value: 2000 }); Object.defineProperty(s, 'clientHeight', { value: 500 });
    expect(scrollerOf(document.getElementById('g'))).toBe(s);
    expect(scrollerOf(null)).toBe(document.scrollingElement ?? document.documentElement);
  });
});
