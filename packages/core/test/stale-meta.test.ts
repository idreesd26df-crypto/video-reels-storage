import { describe, expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { readPage } from '../src/readers';

// Made-up pages only. TikTok and Instagram change videos without reloading, so the <head> tags written at page load
// can describe the first video while the address already shows another one.
const doc = (head: string, url: string) => new JSDOM(`<html><head>${head}</head><body></body></html>`, { url }).window.document;

describe('bug: after moving to another video without a reload, the first video\'s caption and picture were saved', () => {
  const tiktokHead = (ogUrlId: string, embeddedId?: string) => `
    <meta name="description" content="Made Up Creator (@firstcreator) on TikTok: “Caption of the first video”. original sound.">
    <meta property="og:image" content="https://example.com/first-cover.jpg">
    <meta property="og:url" content="https://www.tiktok.com/@firstcreator/video/${ogUrlId}">
    ${embeddedId ? `<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify({ __DEFAULT_SCOPE__: { 'webapp.video-detail': { itemInfo: { itemStruct: { id: embeddedId, desc: 'Caption of the first video' } } } } })}</script>` : ''}`;

  it('TikTok: ignores head tags that belong to another video (og:url names another id)', () => {
    const url = 'https://www.tiktok.com/@secondcreator/video/7300000000000000222';
    const r = readPage(doc(tiktokHead('7300000000000000111'), url), new URL(url))!;
    expect(r.platform_id).toBe('7300000000000000222');
    expect(r.caption).toBeUndefined();
    expect(r.thumbnail_url).toBeUndefined();
    expect(r.author_handle).toBe('secondcreator'); // from the address
  });
  it('TikTok: ignores head tags when the embedded data shows the page was loaded for another video', () => {
    const url = 'https://www.tiktok.com/@secondcreator/video/7300000000000000222';
    const head = tiktokHead('7300000000000000111', '7300000000000000111').replace(/<meta property="og:url"[^>]*>/, '');
    const r = readPage(doc(head, url), new URL(url))!;
    expect(r.caption).toBeUndefined();
    expect(r.thumbnail_url).toBeUndefined();
  });
  it('TikTok: still uses head tags that belong to this video', () => {
    const url = 'https://www.tiktok.com/@firstcreator/video/7300000000000000111';
    const r = readPage(doc(tiktokHead('7300000000000000111'), url), new URL(url))!;
    expect(r.caption).toBe('Caption of the first video');
    expect(r.thumbnail_url).toBe('https://example.com/first-cover.jpg');
  });
  it('Instagram: ignores preview tags that name another post', () => {
    const head = `<meta property="og:description" content="1,234 likes, 56 comments - firstbrand on December 20, 2026: &quot;First reel caption&quot;. ">
      <meta property="og:image" content="https://example.com/first-ig.jpg"><meta property="og:url" content="https://www.instagram.com/reel/FirstCode1/">`;
    const url = 'https://www.instagram.com/reel/SecondCode2/';
    const r = readPage(doc(head, url), new URL(url))!;
    expect(r.platform_id).toBe('SecondCode2');
    expect(r.caption).toBeUndefined();
    expect(r.stats).toBeUndefined();
    expect(r.thumbnail_url).toBeUndefined();
    const same = readPage(doc(head, 'https://www.instagram.com/reel/FirstCode1/'), new URL('https://www.instagram.com/reel/FirstCode1/'))!;
    expect(same.caption).toBe('First reel caption');
  });
});
