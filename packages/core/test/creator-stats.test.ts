// 0.9.0 creator stats: compact counts, TikTok's profile JSON, Instagram's header, grid tiles, the feed answers a page
// fetched itself, merging, and sorting with unknown values last. Made-up accounts and numbers only.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  engagementRate, filterMinViews, instagramIdTime, instagramProfileName, jsonCount, mergeFeedItems, parseCompactCount, parseInstagramFeed,
  coverOnPage, parseInstagramHeader, parseTikTokItemList, parseTikTokUserInfo, percent, readInstagramCreator, readInstagramTiles, readTikTokCreator,
  readTikTokTiles, shortCount, sortByStat, statReason, tiktokProfileName, type FeedItem,
} from '../src/creator-stats';
import { guessNiche, parseCreatorProfile, readCreatorProfile } from '../src/creator-profile';

const here = dirname(fileURLToPath(import.meta.url));
function page(file: string, url: string) {
  const dom = new JSDOM(readFileSync(join(here, 'fixtures', file), 'utf8'), { url });
  return { doc: dom.window.document, url: new URL(url) };
}

describe('parseCompactCount', () => {
  it.each([
    ['4.2m', 4_200_000], ['1.2M', 1_200_000], ['12,345', 12_345], ['987', 987], ['18.6K', 18_600], ['266m followers', 266_000_000],
    ['32,325 posts', 32_325], ['1.2M views', 1_200_000], ['1,234,567', 1_234_567], ['1 234', 1234], ['4,2M', 4_200_000], ['1.5B', 1_500_000_000],
    ['6.28B', 6_280_000_000], ['0', 0], ['12', 12], ['1.234.567', 1_234_567], ['  7K ', 7000],
  ])('%s -> %d', (t, n) => expect(parseCompactCount(t)).toBe(n));
  it.each([[''], ['views'], [null], [undefined], ['—']])('%s -> null (never 0)', (t) => expect(parseCompactCount(t as string)).toBeNull());
  it('does not read a word starting with k/m/b as a suffix', () => expect(parseCompactCount('3 months ago')).toBe(3));
  it('jsonCount takes numbers and digit strings only', () => {
    expect(jsonCount('98765432')).toBe(98765432); expect(jsonCount(12)).toBe(12);
    expect(jsonCount('12K')).toBeNull(); expect(jsonCount(-1)).toBeNull(); expect(jsonCount(null)).toBeNull();
  });
});

describe('TikTok profile', () => {
  it('reads totals from the page JSON (statsV2 strings), with name, verified and video count', () => {
    const { doc, url } = page('tiktok-profile-stats.html', 'https://www.tiktok.com/@made.up.kitchen');
    expect(readTikTokCreator(doc, url)).toEqual({ platform: 'tiktok', handle: 'made.up.kitchen', name: 'Made-up Kitchen', verified: true, private: false,
      followers: 1_234_567, following: 321, total_likes: 98_765_432, video_count: 456, total_views: null, source: 'tiktok_page' });
  });
  it('ignores JSON for another profile (TikTok moved pages) and falls back to the header', () => {
    const { doc } = page('tiktok-profile-stats.html', 'https://www.tiktok.com/@made.up.kitchen');
    const data = JSON.parse(doc.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__')!.textContent!);
    expect(parseTikTokUserInfo(data, 'someone.else')).toBeNull();
    doc.getElementById('__UNIVERSAL_DATA_FOR_REHYDRATION__')!.remove();
    const r = readTikTokCreator(doc, new URL('https://www.tiktok.com/@made.up.kitchen'))!;
    expect([r.followers, r.following, r.total_likes, r.video_count]).toEqual([1_200_000, 321, 98_700_000, null]);
  });
  it('reads only the right profile tiles, with views and the pinned badge', () => {
    const { doc } = page('tiktok-profile-stats.html', 'https://www.tiktok.com/@made.up.kitchen');
    const t = readTikTokTiles(doc, 'made.up.kitchen');
    expect(t.map((i) => [i.platform_id, i.views, !!i.pinned])).toEqual([['7400000000000000001', 4_200_000, true], ['7400000000000000002', 12_300, false], ['7400000000000000003', 987, false]]);
    expect(t[0]!.likes).toBeNull();
    expect(t[0]!.caption).toBe('Mini blender for dorm smoothies');
  });
  it('knows profile pages', () => {
    expect(tiktokProfileName(new URL('https://www.tiktok.com/@Made.Up'))).toBe('made.up');
    expect(tiktokProfileName(new URL('https://www.tiktok.com/@made.up/video/7400000000000000001'))).toBeNull();
  });
  it('parses item_list answers (all three spellings), counts as numbers or strings', () => {
    const body = { itemList: [
      { id: '7400000000000000001', desc: 'Mini blender', createTime: 1766000000, author: { uniqueId: 'Made.Up.Kitchen' }, isPinnedItem: true,
        stats: { playCount: 4200000, diggCount: 310000, commentCount: 1200, shareCount: 5400, collectCount: 22000 }, video: { cover: 'https://p16.example.com/c.jpg' } },
      { id: '7400000000000000002', author: 'made.up.kitchen', statsV2: { playCount: '12300', diggCount: '800', commentCount: '12', shareCount: '3', collectCount: '40' } },
      { id: 'not-an-id', stats: { playCount: 1 } },
    ] };
    const items = parseTikTokItemList(body);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ platform_id: '7400000000000000001', handle: 'made.up.kitchen', views: 4_200_000, likes: 310_000, comments: 1200, shares: 5400, saves: 22_000, pinned: true, from: 'feed',
      url: 'https://www.tiktok.com/@made.up.kitchen/video/7400000000000000001', thumbnail_url: 'https://p16.example.com/c.jpg' });
    expect(items[0]!.published_at).toBe(new Date(1766000000 * 1000).toISOString());
    expect(items[1]).toMatchObject({ views: 12300, likes: 800, saves: 40 });
    expect(parseTikTokItemList({ item_list: [{ id: '7400000000000000005', statistics: { play_count: 5 } }] })[0]!.views).toBe(5);
    expect(parseTikTokItemList({ aweme_list: [{ aweme_id: '7400000000000000006', statistics: { digg_count: 9 } }] })[0]!.likes).toBe(9);
    expect(parseTikTokItemList({ nothing: true })).toEqual([]);
  });
});

describe('Instagram profile', () => {
  it('parses header text and the page description', () => {
    expect(parseInstagramHeader('32,325 posts 266m followers 151 following')).toEqual({ posts: 32_325, followers: 266_000_000, following: 151 });
    expect(parseInstagramHeader('266M Followers, 151 Following, 32K Posts - See Instagram photos')).toEqual({ posts: 32_000, followers: 266_000_000, following: 151 });
    expect(parseInstagramHeader('1 post 12 followers 0 following')).toEqual({ posts: 1, followers: 12, following: 0 });
    expect(parseInstagramHeader('')).toEqual({ posts: null, followers: null, following: null });
  });
  it('reads the header of the open profile, exact followers from the title', () => {
    const { doc, url } = page('instagram-profile-reels.html', 'https://www.instagram.com/made.up.travel/reels/');
    expect(readInstagramCreator(doc, url)).toEqual({ platform: 'instagram', handle: 'made.up.travel', followers: 266_123_456, following: 151, total_likes: null, video_count: 32_325, total_views: null, source: 'instagram_page' });
  });
  it('reads Reels tab tiles with views, skipping other accounts', () => {
    const { doc } = page('instagram-profile-reels.html', 'https://www.instagram.com/made.up.travel/reels/');
    expect(readInstagramTiles(doc, 'made.up.travel').map((i) => [i.platform_id, i.views])).toEqual([['CmadeUp0001', 4_200_000], ['CmadeUp0002', 18_600], ['CmadeUp0003', 1204]]);
  });
  it('knows profile pages, any tab', () => {
    expect(instagramProfileName(new URL('https://www.instagram.com/natgeo/reels/'))).toBe('natgeo');
    expect(instagramProfileName(new URL('https://www.instagram.com/natgeo/tagged/'))).toBe('natgeo');
    expect(instagramProfileName(new URL('https://www.instagram.com/natgeo/'))).toBe('natgeo');
    expect(instagramProfileName(new URL('https://www.instagram.com/reels/'))).toBeNull();
    expect(instagramProfileName(new URL('https://www.instagram.com/natgeo/reel/CmadeUp0001/'))).toBeNull();
  });
  it('parses GraphQL / clips answers wherever the media sit, Reels only, hidden likes as unknown', () => {
    const body = { data: { xdt_api__v1__clips__user__connection_v2: { edges: [
      { node: { media: { code: 'CmadeUp0001', pk: '3500000000000000001', media_type: 2, product_type: 'clips', play_count: 4200000, like_count: 120000, comment_count: 800, user: { username: 'Made.Up.Travel' }, taken_at: 1766000000,
        caption: { text: 'Made-up cliffs' }, image_versions2: { candidates: [{ url: 'https://scontent.example.com/t.jpg' }] } } } },
      { node: { media: { code: 'CmadeUp0002', media_type: 2, ig_play_count: 18600, like_count: 900, comment_count: 4, like_and_view_counts_disabled: false } } },
      { node: { media: { code: 'CmadeUp0004', media_type: 2, play_count: 500, like_count: 3, like_and_view_counts_disabled: true } } },
      { node: { media: { code: 'CphotoOnly1', media_type: 1, like_count: 77, comment_count: 1 } } },
    ] } } };
    const items = parseInstagramFeed(body);
    expect(items.map((i) => i.platform_id)).toEqual(['CmadeUp0001', 'CmadeUp0002', 'CmadeUp0004']);
    expect(items[0]).toMatchObject({ handle: 'made.up.travel', views: 4_200_000, likes: 120_000, comments: 800, caption: 'Made-up cliffs', thumbnail_url: 'https://scontent.example.com/t.jpg', saves: null });
    expect(items[1]).toMatchObject({ views: 18_600, likes: 900 });
    expect(items[2]).toMatchObject({ views: null, likes: null });
  });
  it('dates a Reel from its id when the answer has no time', () => {
    const t = instagramIdTime('3500000000000000001')!;
    expect(Date.parse(t)).toBeGreaterThan(Date.parse('2024-01-01'));
    expect(instagramIdTime('abc')).toBeUndefined();
  });
});

const item = (id: string, views: number | null, likes: number | null, extra: Partial<FeedItem> = {}): FeedItem =>
  ({ platform: 'tiktok', platform_id: id, url: `https://www.tiktok.com/@made.up/video/${id}`, views, likes, comments: null, shares: null, saves: null, from: 'feed', ...extra });

describe('merging and sorting', () => {
  it('merges tiles and feed answers without losing known numbers', () => {
    const tiles = [item('1', 4_200_000, null, { from: 'tile' }), item('2', 900, null, { from: 'tile' })];
    const feed = [item('1', null, 310_000, { comments: 5 })];
    const m = mergeFeedItems(tiles, feed);
    expect(m).toHaveLength(2);
    expect(m[0]).toMatchObject({ views: 4_200_000, likes: 310_000, comments: 5, from: 'feed' });
  });
  it('sorts most and fewest first with unknown values last both ways', () => {
    const list = [item('a', 50, 1), item('b', null, 2), item('c', 900, null), item('d', 10, 3)];
    expect(sortByStat(list, 'views', 'desc').map((i) => i.platform_id)).toEqual(['c', 'a', 'd', 'b']);
    expect(sortByStat(list, 'views', 'asc').map((i) => i.platform_id)).toEqual(['d', 'a', 'c', 'b']);
    expect(sortByStat(list, 'likes', 'asc').map((i) => i.platform_id)).toEqual(['a', 'b', 'd', 'c']);
    expect(sortByStat(list, 'engagement', 'desc').map((i) => i.platform_id)).toEqual(['d', 'a', 'b', 'c']);
  });
  it('sorts by date with undated last', () => {
    const list = [item('x', 1, 1, { published_at: '2026-12-01T00:00:00Z' }), item('y', 1, 1), item('z', 1, 1, { published_at: '2026-12-20T00:00:00Z' })];
    expect(sortByStat(list, 'date', 'desc').map((i) => i.platform_id)).toEqual(['z', 'x', 'y']);
    expect(sortByStat(list, 'date', 'asc').map((i) => i.platform_id)).toEqual(['x', 'z', 'y']);
  });
  it('engagement is calculated from known parts and needs views and likes', () => {
    expect(engagementRate({ views: 1000, likes: 50, comments: 10, shares: null, saves: 40 })).toBeCloseTo(0.1);
    expect(engagementRate({ views: 0, likes: 5 })).toBeNull();
    expect(engagementRate({ views: 100, likes: null, comments: 5 })).toBeNull();
    expect(percent(0.1)).toBe('10.0%'); expect(percent(0.0432)).toBe('4.3%'); expect(percent(null)).toBe('—');
  });
  it('min views keeps only known views at or above it', () => {
    const list = [item('a', 50, 1), item('b', null, 2), item('c', 900, null)];
    expect(filterMinViews(list, 100).map((i) => i.platform_id)).toEqual(['c']);
    expect(filterMinViews(list, 0)).toHaveLength(3);
  });
  it('short counts and reasons', () => {
    expect(shortCount(1_234_567)).toBe('1.23M'); expect(shortCount(null)).toBe('—'); expect(shortCount(999)).toBe('999');
    expect(statReason('tiktok', 'total_views')).toMatch(/TikTok doesn’t share/);
    expect(statReason('instagram', 'views', { fromTile: true })).toMatch(/Reels tab/);
    expect(statReason('instagram', 'saves')).toMatch(/saves/);
    expect(statReason('youtube', 'following')).toMatch(/YouTube/);
  });
});

describe('tile covers', () => {
  const page = (html: string) => new DOMParser().parseFromString(html, 'text/html');
  it('reads the picture of a TikTok tile and of an Instagram Reels tile (a background picture), https only', () => {
    const tt = page('<div data-e2e="user-post-item"><a href="/@made.up/video/7400000000000000001"><img src="https://cdn.example.com/a.jpg?x=1&amp;y=2" alt="A"></a></div><div data-e2e="user-post-item"><a href="/@made.up/video/7400000000000000002"><img src="data:image/gif;base64,AAAA" alt="B"></a></div>');
    expect(readTikTokTiles(tt, 'made.up').map((i) => i.thumbnail_url)).toEqual(['https://cdn.example.com/a.jpg?x=1&y=2', undefined]);
    const ig = page('<main><a href="/made.up/reel/CmadeUp0001/"><div style="background-image: url(&quot;https://cdn.example.com/b.jpg&quot;)"></div><span>4.2m</span></a></main>');
    expect(readInstagramTiles(ig, 'made.up')[0]).toMatchObject({ views: 4_200_000, thumbnail_url: 'https://cdn.example.com/b.jpg' });
  });
  it('reads a Reels tile\'s views, not the likes and comments shown while the pointer is on it', () => {
    const ig = page('<main><a href="/made.up/reel/CmadeUp0001/"><ul><li><span>457k</span></li><li><span>10k</span></li></ul><div><svg aria-label="View count icon"><title>View count icon</title></svg><span>74m</span></div></a><a href="/made.up/reel/CmadeUp0002/"><span>12k</span><span>300</span><svg></svg><span>1,204</span></a></main>');
    expect(readInstagramTiles(ig, 'made.up').map((i) => i.views)).toEqual([74_000_000, 1_204]);
  });
  it('finds the cover of the open video in a tile of it', () => {
    const d = page('<a href="/@made.up/video/7400000000000000001"><img src="https://cdn.example.com/a.jpg"></a>');
    expect(coverOnPage(d, '7400000000000000001')).toBe('https://cdn.example.com/a.jpg');
    expect(coverOnPage(d, '7400000000000000002')).toBeUndefined();
  });
});

describe('creator profile', () => {
  const page = (html: string) => new DOMParser().parseFromString(html, 'text/html');
  it('reads the bio, picture, category and link from the data the page loaded, only for this creator', () => {
    const tt = { userInfo: { user: { uniqueId: 'Made.Up', signature: 'Made-up gadgets every day', verified: true, avatarMedium: 'https://cdn.example.com/me.jpg', commerceUserInfo: { category: 'Home' }, bioLink: { link: 'example.com/shop' } } } };
    expect(parseCreatorProfile('tiktok', tt, 'made.up')).toEqual({ bio: 'Made-up gadgets every day', avatar_url: 'https://cdn.example.com/me.jpg', category: 'Home', link: 'https://example.com/shop', verified: true });
    expect(parseCreatorProfile('tiktok', tt, 'someone.else')).toBeNull();
    const ig = page('<script type="application/json">{"a":[{"user":{"username":"made.up","biography":"Made-up trips","category_name":"Travel company","profile_pic_url":"https://cdn.example.com/p.jpg","external_url":"javascript:alert(1)","is_verified":false}}]}</script>');
    expect(readCreatorProfile(ig, 'instagram', 'made.up')).toEqual({ bio: 'Made-up trips', category: 'Travel company', avatar_url: 'https://cdn.example.com/p.jpg', verified: false });
  });
  it('falls back to the Instagram header: the text after the counts, never a button or link', () => {
    const html = (bio: string) => page(`<header><h2 dir="auto"><span>made.up</span></h2><span dir="auto">Made Up</span><a href="/made.up/following/"><span dir="auto">9 following</span></a>${bio}<button><div dir="auto">example.com and 2 more</div></button><div role="button"><span dir="auto">Message</span></div></header>`);
    expect(readCreatorProfile(html('<span dir="auto"><div role="button"><span dir="auto">Made-up bio</span></div></span>'), 'instagram', 'made.up')).toEqual({ bio: 'Made-up bio' });
    expect(readCreatorProfile(html(''), 'instagram', 'made.up')).toBeNull();
  });
  it('guesses a niche only when the words point one way', () => {
    expect(guessNiche('Easy recipes', ['5 minute dinner', null])).toBe('Kitchen & cooking');
    expect(guessNiche(null, ['#roblox run', 'New roblox map', 'minecraft base'])).toBe('Gaming');
    expect(guessNiche('hi', ['#fyp #foryou'])).toBeNull();
    expect(guessNiche(null, ['dog', 'dog', 'dog', 'car', 'car', 'car'])).toBeNull();
  });
});
