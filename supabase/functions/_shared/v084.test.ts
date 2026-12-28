// 0.8.4: titles keep hashtags whole, and TikTok saves get their title and thumbnail from TikTok's public oEmbed.
// Made-up videos, creators and links only (the TikTok link format is real, the ids and handles are invented).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cutText, stripTrailingTags, tidyHashtags, tidyTitle } from './titles';
import { enrichVideo, tiktokOembed, tiktokOembedTarget } from './enrich-run';
import { alertMessage, parseTikTokOembed, parseYouTubeVideo } from './enrich';

afterEach(() => vi.unstubAllGlobals());

describe('titles with hashtags', () => {
  const garbled = 'I bought the first 3 made-up shop products I saw… #m#madeupcreatortech #';
  it('repairs a cut-off hashtag glued to the one it came from, and drops a lone #', () => {
    expect(tidyHashtags(garbled)).toBe('I bought the first 3 made-up shop products I saw… #madeupcreatortech');
    expect(tidyTitle(garbled)).toBe('I bought the first 3 made-up shop products I saw… #madeupcreatortech');
  });
  it('keeps whole hashtags as they are', () => {
    expect(tidyTitle('Made-up gadget test #madeupcreatortech #shorts')).toBe('Made-up gadget test #madeupcreatortech #shorts');
    expect(tidyTitle('#ai #aitools made-up tips')).toBe('#ai #aitools made-up tips'); // a short tag that starts another stays
    expect(tidyTitle('Café #été #日本')).toBe('Café #été #日本');
  });
  it('splits different hashtags glued together and keeps one of each', () => {
    expect(tidyHashtags('Made-up haul #tiktokshop#gadgets #TikTokShop')).toBe('Made-up haul #tiktokshop #gadgets');
    expect(tidyHashtags('Made-up #ai#ai')).toBe('Made-up #ai');
  });
  it('never touches words, @mentions or emails', () => {
    expect(tidyHashtags('Ask @made.up.shop or sam@example.com, item #1 is best')).toBe('Ask @made.up.shop or sam@example.com, item #1 is best');
  });
  it('drops trailing hashtags whole for hooks', () => {
    expect(stripTrailingTags(garbled)).toBe('I bought the first 3 made-up shop products I saw…');
    expect(stripTrailingTags('Made-up line #one #two @someone')).toBe('Made-up line');
    expect(stripTrailingTags('#only #tags')).toBe('');
  });
  it('cuts on a word boundary, never in the middle of a word or hashtag', () => {
    const t = 'I bought the first 3 made-up shop products I saw #madeupcreatortech #shorts';
    for (let max = 10; max < t.length; max++) {
      const c = cutText(t, max);
      expect(c.length, `max ${max}`).toBeLessThanOrEqual(max);
      expect(c.endsWith('…')).toBe(true);
      const body = c.slice(0, -1);
      // every word in the cut text is a whole word of the original
      for (const w of body.split(' ').filter(Boolean)) expect(t.split(' '), `max ${max}: "${c}"`).toContain(w);
      expect(body).not.toMatch(/#\S*$/);
    }
    expect(cutText('Short title', 40)).toBe('Short title');
    expect(cutText('Supercalifragilisticexpialidocious', 10)).toBe('Supercali…');
  });
  it('no title at all stays empty', () => {
    expect(tidyTitle('  #  ')).toBeUndefined();
    expect(tidyTitle(null)).toBeUndefined();
  });
  it('the YouTube API and oEmbed answers are tidied the same way', () => {
    expect(parseYouTubeVideo({ items: [{ snippet: { title: garbled } }] })!.title).toBe('I bought the first 3 made-up shop products I saw… #madeupcreatortech');
    expect(parseTikTokOembed({ title: 'Made-up blender #c#cooking #' }).title).toBe('Made-up blender #cooking');
    expect(alertMessage({ library: 'viral', account: 'Made Up', title: `${'word '.repeat(30)}#madeupcreatortech`, ratio: 3, url: 'https://www.youtube.com/watch?v=x' })).not.toMatch(/#\w*"/);
  });
});

describe('TikTok details from the public oEmbed', () => {
  const VIDEO = { id: 'vid-1', library_id: 'lib-1', platform: 'tiktok', platform_id: '7400000000000000841', url: 'https://www.tiktok.com/@made.up.shop/video/7400000000000000841', title: null, thumbnail_url: null, account_id: null };
  const oembed = { version: '1.0', type: 'video', title: 'Made-up 3 gadgets under $20 #tiktokshop', author_name: 'Made Up Shop', author_unique_id: 'made.up.shop', thumbnail_url: 'https://example.com/made-up-thumb.jpg', provider_name: 'TikTok' };

  it('asks oEmbed about the video page itself, without tracking', () => {
    expect(tiktokOembedTarget({ url: 'https://www.tiktok.com/@made.up.shop/video/7400000000000000841?_t=abc&is_from_webapp=1', platform_id: '7400000000000000841' }))
      .toBe('https://www.tiktok.com/@made.up.shop/video/7400000000000000841');
    expect(tiktokOembedTarget({ url: 'https://m.tiktok.com/v/7400000000000000841.html', platform_id: '7400000000000000841' }))
      .toBe('https://www.tiktok.com/@/video/7400000000000000841');
    expect(tiktokOembedTarget({ url: null, platform_id: '7400000000000000841' })).toBe('https://www.tiktok.com/@/video/7400000000000000841');
  });

  it('fills the title, thumbnail and creator of a web save', async () => {
    const fetchMock = vi.fn(async (_u: URL | string, _i?: RequestInit) => new Response(JSON.stringify(oembed), { headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    const updates: [string, string, Record<string, unknown>][] = [];
    const db = { update: async (t: string, f: string, p: Record<string, unknown>) => { updates.push([t, f, p]); }, upsert: async () => [{ id: 'acc-9' }] } as never;
    const r = await enrichVideo(db, VIDEO);
    const [asked, init] = fetchMock.mock.calls[0]!;
    const u = new URL(String(asked));
    expect(u.origin + u.pathname).toBe('https://www.tiktok.com/oembed');
    expect(u.searchParams.get('url')).toBe('https://www.tiktok.com/@made.up.shop/video/7400000000000000841');
    expect((init!.headers as Record<string, string>).Accept).toBe('application/json');
    expect(r.filled.sort()).toEqual(['account_id', 'thumbnail_url', 'title']);
    expect(updates).toHaveLength(1);
    expect(updates[0]![2]).toMatchObject({ title: 'Made-up 3 gadgets under $20 #tiktokshop', thumbnail_url: 'https://example.com/made-up-thumb.jpg', account_id: 'acc-9' });
  });

  it('still fills the title and thumbnail when the creator can\'t be written', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(oembed))));
    const updates: Record<string, unknown>[] = [];
    const db = { update: async (_t: string, _f: string, p: Record<string, unknown>) => { updates.push(p); }, upsert: async () => { throw new Error('permission denied for table accounts'); } } as never;
    const r = await enrichVideo(db, VIDEO);
    expect(r.filled.sort()).toEqual(['thumbnail_url', 'title']);
    expect(updates[0]).toMatchObject({ title: oembed.title, thumbnail_url: oembed.thumbnail_url });
    expect(updates[0]).not.toHaveProperty('account_id');
  });

  it('says why when oEmbed refuses or answers an error', async () => {
    const db = { update: vi.fn(), upsert: vi.fn() } as never;
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"code":400,"message":"Something went wrong"}', { status: 400 })));
    expect(await enrichVideo(db, VIDEO)).toEqual({ filled: [], note: 'TikTok oEmbed answered 400' });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"code":400,"message":"Made-up error"}')));
    expect(await enrichVideo(db, VIDEO)).toEqual({ filled: [], note: 'TikTok oEmbed: Made-up error' });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>made-up page</html>')));
    expect(await enrichVideo(db, VIDEO)).toEqual({ filled: [], note: 'TikTok oEmbed did not answer with JSON' });
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed'); }));
    expect((await enrichVideo(db, VIDEO)).note).toMatch(/lookup failed/);
  });

  it('can be given its own fetch', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify(oembed))) as unknown as typeof fetch;
    expect(await tiktokOembed(VIDEO, f)).toEqual({ title: oembed.title, author_handle: 'made.up.shop', thumbnail_url: oembed.thumbnail_url });
  });
});
