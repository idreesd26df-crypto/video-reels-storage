import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
import { readPage, pickReader } from '../src/readers';

function page(file: string, url: string) {
  const html = readFileSync(join(here, 'fixtures', file), 'utf8');
  const dom = new JSDOM(html, { url });
  return { doc: dom.window.document, url: new URL(url) };
}

describe('pickReader', () => {
  it.each([
    ['https://www.youtube.com/watch?v=abcDEF12345', 'youtube'],
    ['https://www.youtube.com/shorts/abcDEF12345', 'youtube'],
    ['https://youtu.be/abcDEF12345', 'youtube'],
    ['https://www.tiktok.com/@someone/video/7300000000000000001', 'tiktok'],
    ['https://www.instagram.com/reel/Cabc123XYZ/', 'instagram'],
    ['https://www.instagram.com/p/Cabc123XYZ/', 'instagram'],
  ])('%s -> %s', (u, p) => expect(pickReader(new URL(u))?.platform).toBe(p));
  it('returns null on other pages', () => {
    expect(pickReader(new URL('https://www.youtube.com/feed/subscriptions'))).toBeNull();
    expect(pickReader(new URL('https://example.com/watch?v=x'))).toBeNull();
  });
});

describe('YouTube reader', () => {
  it('reads a watch page with matching player data', () => {
    const { doc, url } = page('youtube-watch.html', 'https://www.youtube.com/watch?v=abcDEF12345&t=10');
    const r = readPage(doc, url)!;
    expect(r.platform).toBe('youtube');
    expect(r.platform_id).toBe('abcDEF12345');
    expect(r.format).toBe('long');
    expect(r.url).toBe('https://www.youtube.com/watch?v=abcDEF12345');
    expect(r.title).toBe('Made Up Video Title');
    expect(r.caption).toBe('Made-up description {with braces}');
    expect(r.stats?.views).toBe(98765);
    expect(r.author_handle).toBe('Made Up Channel');
    expect(r.published_at).toBe('2026-12-01');
  });
  it('ignores stale player data from a previous video and marks fields unread', () => {
    const { doc, url } = page('youtube-watch.html', 'https://www.youtube.com/watch?v=OTHERvid999');
    const r = readPage(doc, url)!;
    expect(r.platform_id).toBe('OTHERvid999');
    expect(r.stats).toBeUndefined();
    expect(r.unread_fields).toContain('views');
  });
  it('treats /shorts/ as short format', () => {
    const { doc, url } = page('youtube-watch.html', 'https://www.youtube.com/shorts/abcDEF12345');
    const r = readPage(doc, url)!;
    expect(r.format).toBe('short');
    expect(r.url).toBe('https://www.youtube.com/shorts/abcDEF12345');
  });
});

describe('TikTok reader', () => {
  it('prefers the embedded page data when the ID matches', () => {
    const { doc, url } = page('tiktok-video.html', 'https://www.tiktok.com/@madeupcreator/video/7300000000000000001?lang=en');
    const r = readPage(doc, url)!;
    expect(r).toMatchObject({
      platform: 'tiktok', platform_id: '7300000000000000001', format: 'short',
      url: 'https://www.tiktok.com/@madeupcreator/video/7300000000000000001',
      caption: 'This is a made-up caption for testing #test', author_handle: 'madeupcreator',
      thumbnail_url: 'https://example.com/cover-tt.jpg',
    });
    expect(r.stats).toEqual({ views: 152345, likes: 12010, comments: 341, shares: 96 });
    expect(r.published_at).toBe(new Date(1766534400 * 1000).toISOString());
  });
  it('falls back to meta tags and visible counts', () => {
    const { doc, url } = page('tiktok-dom-only.html', 'https://www.tiktok.com/@madeupcreator/video/7300000000000000002');
    const r = readPage(doc, url)!;
    expect(r.platform_id).toBe('7300000000000000002');
    expect(r.caption).toBe('A DOM-only made-up caption');
    expect(r.author_handle).toBe('madeupcreator');
    expect(r.stats).toEqual({ likes: 1500000, comments: 2345, shares: 10200 });
    expect(r.unread_fields).toContain('views');
    expect(r.thumbnail_url).toBe('https://example.com/thumb-dom.jpg');
  });
  it('does not use embedded data from another video', () => {
    const { doc, url } = page('tiktok-video.html', 'https://www.tiktok.com/@madeupcreator/video/7300000000000000099');
    const r = readPage(doc, url)!;
    expect(r.platform_id).toBe('7300000000000000099');
    expect(r.stats?.views).toBeUndefined();
  });
});

describe('Instagram reader', () => {
  it('reads likes, comments, handle and caption from the preview tags', () => {
    const { doc, url } = page('instagram-reel.html', 'https://www.instagram.com/reel/Cabc123XYZ/?igsh=x');
    const r = readPage(doc, url)!;
    expect(r).toMatchObject({
      platform: 'instagram', platform_id: 'Cabc123XYZ', format: 'short',
      url: 'https://www.instagram.com/reel/Cabc123XYZ/', author_handle: 'madeupbrand',
      caption: 'Made-up reel caption for tests', thumbnail_url: 'https://example.com/thumb-ig.jpg',
    });
    expect(r.stats).toEqual({ likes: 1234, comments: 56 });
    expect(r.unread_fields).toContain('views');
  });
  it('never throws on an empty page', () => {
    const dom = new JSDOM('<html></html>', { url: 'https://www.instagram.com/reel/Zzz999/' });
    const r = readPage(dom.window.document, new URL('https://www.instagram.com/reel/Zzz999/'))!;
    expect(r.platform_id).toBe('Zzz999');
    expect(r.unread_fields).toEqual(expect.arrayContaining(['caption', 'likes', 'views']));
  });
});
