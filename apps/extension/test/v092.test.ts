// 0.9.2: covers kept with the library, creator details, gaps in a read filled from the page's lists, CSV and summary.
// Made-up data only.
import 'fake-indexeddb/auto';
import { describe, it, expect, vi } from 'vitest';
import { Service } from '../lib/service';
import { QueueDB } from '../lib/queue';
import { memoryKV } from '../lib/storage';
import { saveConfig } from '../lib/config';
import { pictureUrl, smallCover } from '../lib/cover';
import { FEED_READY, FEED_SOURCE, FeedStore, installFeedHook, isFeedUrl, profileFromBody } from '../lib/feed-hook';

const VID = '22222222-2222-4222-8222-222222222222'; const LIB = '11111111-1111-4111-8111-111111111111';
const PIC = 'https://p16-made-up.tiktokcdn.com/cover.jpg?x-expires=1';
const jpeg = () => new Response(new Blob([new Uint8Array([255, 216, 255])], { type: 'image/jpeg' }), { status: 200 });

async function service(video: Record<string, unknown> | null, o: { fetcher?: typeof fetch; uploadError?: boolean } = {}) {
  const update = vi.fn(() => ({ eq: async () => ({ error: null }) }));
  const upload = vi.fn(async () => ({ error: o.uploadError ? { message: 'Bucket not found' } : null }));
  const client: any = {
    auth: {}, from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: video, error: null }) }) }), update }),
    storage: { from: () => ({ upload, getPublicUrl: (p: string) => ({ data: { publicUrl: `https://abcd1234.supabase.co/storage/v1/object/public/covers/${p}` } }) }) },
  };
  const kv = memoryKV(); await saveConfig(kv, { supabaseUrl: 'https://abcd1234.supabase.co', anonKey: 'x'.repeat(40), defaultLibraryId: LIB });
  const fetcher = o.fetcher ?? (vi.fn(async () => jpeg()) as unknown as typeof fetch);
  return { s: new Service(kv, new QueueDB(`c-${Math.random()}`), () => client, undefined, undefined, fetcher), update, upload, fetcher };
}

describe('covers', () => {
  it('fetches only from TikTok’s and Instagram’s picture servers', () => {
    expect(pictureUrl(PIC)).toBe(PIC);
    expect(pictureUrl('https://scontent-fra3-2.cdninstagram.com/v/a.jpg')).toBeTruthy();
    for (const bad of ['http://p16.tiktokcdn.com/a.jpg', 'https://tiktokcdn.com.evil.example/a.jpg', 'https://eviltiktokcdn.com/a.jpg', 'https://127.0.0.1/a.jpg', 'https://me@p16.tiktokcdn.com/a', 'javascript:1', null, 5]) expect(pictureUrl(bad)).toBeNull();
  });
  it('keeps a small copy in the library’s storage and points the video at it', async () => {
    const t = await service({ id: VID, library_id: LIB, platform: 'tiktok', thumbnail_url: null });
    expect(await t.s.saveCover(VID, { url: PIC })).toBe(true);
    expect((t.upload.mock.calls as any)[0][0]).toBe(`${LIB}/${VID}.jpg`);
    expect((t.update.mock.calls as any)[0][0]).toEqual({ thumbnail_url: `https://abcd1234.supabase.co/storage/v1/object/public/covers/${LIB}/${VID}.jpg` });
  });
  it('leaves a kept cover and YouTube videos alone', async () => {
    for (const v of [{ platform: 'tiktok', thumbnail_url: 'https://abcd1234.supabase.co/storage/v1/object/public/covers/a/b.jpg' }, { platform: 'youtube', thumbnail_url: null }]) {
      const t = await service({ id: VID, library_id: LIB, ...v });
      expect(await t.s.saveCover(VID, { url: PIC })).toBe(false);
      expect(t.fetcher).not.toHaveBeenCalled(); expect(t.update).not.toHaveBeenCalled();
    }
  });
  it('before the database update: the site’s own link, and never over one that is there', async () => {
    const t = await service({ id: VID, library_id: LIB, platform: 'tiktok', thumbnail_url: null }, { uploadError: true });
    expect(await t.s.saveCover(VID, { url: PIC })).toBe(true);
    expect((t.update.mock.calls as any)[0][0]).toEqual({ thumbnail_url: PIC });
    const u = await service({ id: VID, library_id: LIB, platform: 'tiktok', thumbnail_url: 'https://example.com/old.jpg' }, { uploadError: true });
    expect(await u.s.saveCover(VID, { url: PIC })).toBe(false);
  });
  it('sending a creator’s stats keeps the cover of every saved video, not only the most viewed ones', async () => {
    const t = await service(null);
    const items = Array.from({ length: 40 }, (_, i) => ({ platform_id: `70000000000000000${10 + i}`, views: 1000 - i, thumbnail_url: PIC }));
    const rows = items.map((i, n) => ({ id: `row-${n}`, platform_id: i.platform_id, thumbnail_url: PIC, source: n === 39 ? 'saved' : 'tracked' }));
    let asked: string[] = [];
    const q: any = { eq: () => q, in: async (_c: string, ids: string[]) => { asked = ids; return { data: rows.filter((r) => ids.includes(r.platform_id)), error: null }; } };
    (t.s as any).sb = async () => ({ from: () => ({ select: () => q }) });
    const kept = vi.spyOn(t.s, 'saveCover').mockResolvedValue(true);
    await (t.s as any).keepCreatorDetails(LIB, 'tiktok', VID, null, items, []);
    expect(asked).toHaveLength(40);
    expect(kept.mock.calls[0]![0]).toBe('row-39');          // the saved one, first
    expect(kept).toHaveBeenCalledTimes(13);                 // and the 12 most viewed, no more
  });
  it('uses the still of the playing video when the picture can’t be copied; refuses anything that isn’t a picture', async () => {
    const refused = (async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch;
    expect((await smallCover({ url: PIC, frame: 'data:image/jpeg;base64,/9j/' }, refused))?.type).toBe('image/jpeg');
    expect(await smallCover({ frame: 'data:text/html;base64,PGI+' }, refused)).toBeNull();
    expect(await smallCover({ url: PIC }, (async () => new Response('<b>', { headers: { 'Content-Type': 'text/html' } })) as unknown as typeof fetch)).toBeNull();
  });
});

describe('the page’s own answers', () => {
  it('reads the lists behind the open video and the profile’s details, no other requests', () => {
    expect(isFeedUrl('tiktok', '/api/recommend/item_list/?a=1', '/@a/video/1')).toBe(true);
    expect(isFeedUrl('tiktok', '/api/user/detail/?a=1', '/@a')).toBe(true);
    expect(isFeedUrl('tiktok', '/api/im/list', '/@a')).toBe(false);
    expect(isFeedUrl('instagram', '/graphql/query', '/reel/CmadeUp0001/')).toBe(true);
    expect(isFeedUrl('instagram', '/graphql/query', '/direct/inbox/')).toBe(false);
  });
  it('sends answers that came before the page script was ready again, once', async () => {
    const sent: any[] = []; let on: (e: any) => void = () => undefined;
    const body = { itemList: [{ id: '7400000000000000001', author: { uniqueId: 'made.up' }, stats: { playCount: 10, diggCount: 2 } }] };
    const win: any = { location: { hostname: 'www.tiktok.com', pathname: '/@made.up', origin: 'https://www.tiktok.com' }, fetch: async () => new Response(JSON.stringify(body)),
      XMLHttpRequest: undefined, postMessage: (m: unknown) => sent.push(m), addEventListener: (_: string, f: typeof on) => { on = f; } };
    installFeedHook(win);
    await win.fetch('https://www.tiktok.com/api/post/item_list/'); await new Promise((r) => setTimeout(r, 10));
    expect(sent).toHaveLength(1);
    on({ data: { source: 'someone-else' } }); expect(sent).toHaveLength(1);
    on({ data: { source: FEED_READY } }); expect(sent).toHaveLength(2); expect(sent[1]).toEqual(sent[0]);
    on({ data: { source: FEED_READY } }); expect(sent).toHaveLength(2);
  });
  it('passes on a creator’s details, checked field by field', () => {
    const p = profileFromBody('instagram', '{"data":{"user":{"username":"made.up","biography":"Made-up trips"}}}', '/made.up/');
    expect(p).toEqual({ handle: 'made.up', profile: { bio: 'Made-up trips' } });
    const store = new FeedStore('instagram');
    store.accept({ source: FEED_SOURCE, platform: 'instagram', handle: 'made.up', profile: { bio: 'x'.repeat(5000), link: 'javascript:alert(1)', extra: 1 } }, null);
    expect(store.profileOf('Made.Up')).toEqual({ bio: 'x'.repeat(1000) });
  });
});

