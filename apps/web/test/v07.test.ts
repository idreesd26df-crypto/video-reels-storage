import { describe, expect, it } from 'vitest';
import { applyFilters, emptyFilters, shownAsShort, type VideoRow } from '../src/lib/model';
import { collectHooks, hookCandidate, looksLikeHook } from '../src/lib/hooks';
import { productBoard, type ResearchVideo } from '../src/lib/research';

// Made-up rows only
const v = (o: Partial<VideoRow>): VideoRow => ({
  id: 'x', platform: 'tiktok', platform_id: '1', format: 'short', source: 'saved', url: 'https://example.com/v', title: null, caption: null,
  notes: null, thumbnail_url: null, published_at: null, created_at: '2026-12-01T00:00:00Z', folder_id: null, account_id: null,
  accounts: null, profiles: null, video_stats: [], video_tags: [], alerts: null, video_products: [], ...o,
});
const stats = (views: number) => [{ views, likes: null, comments: null, taken_at: '2026-12-02T00:00:00Z' }];

describe('bug: hooks taken from long YouTube descriptions were noise', () => {
  const musicVideo = v({ id: 'mv', platform: 'youtube', format: 'long', url: 'https://www.youtube.com/watch?v=madeUpMv001',
    title: 'Made-up Band - Night Drive', caption: "Made-up Band - 'NIGHT' M/V @ https://youtu.be/madeUpMv002\nFollow us on Instagram", video_stats: stats(9_000_000) });
  it('uses the title of a long YouTube video, never a description line', () => {
    expect(hookCandidate(musicVideo)).toEqual({ text: 'Made-up Band - Night Drive', source: 'title' });
    const hooks = collectHooks([musicVideo]);
    expect(hooks.map((h) => h.text)).toEqual(['Made-up Band - Night Drive']);
    expect(hooks.some((h) => /youtu\.be|M\/V/.test(h.text))).toBe(false);
  });
  it('skips a long video whose title is not a hook either', () => {
    // 0.8: labels like "(Official Music Video) M/V" are stripped first, so the cleaned title still counts
    expect(hookCandidate(v({ platform: 'youtube', format: 'long', title: 'Made-up Band - Night Drive (Official Music Video) M/V' })))
      .toEqual({ text: 'Made-up Band - Night Drive', source: 'title' });
    expect(hookCandidate(v({ platform: 'youtube', format: 'long', title: 'aZ09bY87cX6' }))).toBeNull();
  });
  it('rejects links, mentions, hashtag runs, credits and calls to subscribe', () => {
    for (const bad of ['Watch the full video at https://example.com/x', '@madeupcreator @another', '#fyp #viral #kitchen',
      'Subscribe for more kitchen gadgets', 'Music by Made-up Artist', 'Credits: made-up editor', 'Link in bio for the blender',
      'Use code SAVE10 for a discount', 'Instagram: madeupcreator', 'Business inquiries madeup at example dot com', '★★★ ★★★ ★★★'])
      expect(looksLikeHook(bad), bad).toBe(false);
    for (const good of ['POV: you stopped buying smoothies', 'This $19 blender replaced my juicer', 'Nobody tells you this about air fryers'])
      expect(looksLikeHook(good), good).toBe(true);
  });
  it('uses the first caption sentence of Shorts, TikToks and Reels when it reads like a hook, else the title', () => {
    expect(hookCandidate(v({ caption: 'Stop scrolling if you own a blender. I tested five of them for a week and here is what happened to my smoothies and my wallet #kitchen' })))
      .toEqual({ text: 'Stop scrolling if you own a blender.', source: 'caption' });
    expect(hookCandidate(v({ platform: 'youtube', format: 'short', url: 'https://www.youtube.com/shorts/madeUpSh001', caption: 'Subscribe! https://example.com', title: 'I tried the viral cloud bread' })))
      .toEqual({ text: 'I tried the viral cloud bread', source: 'title' });
    expect(hookCandidate(v({ caption: '#fyp #tiktokshop', title: '#fyp #tiktokshop' }))).toBeNull();
  });
  it('lists the same line once, from the video with more views, and says where it came from', () => {
    const rows = [
      v({ id: 'a', caption: 'POV: your blender is louder than your alarm', video_stats: stats(100) }),
      v({ id: 'b', caption: 'pov: your blender is louder than your alarm!!', video_stats: stats(5000) }),
      v({ id: 'c', caption: 'Opens on a smoothie bill', breakdowns: { hook: 'Opens on a smoothie bill' }, video_stats: stats(10) }),
    ];
    const hooks = collectHooks(rows);
    expect(hooks).toHaveLength(2);
    expect(hooks.find((h) => /alarm/.test(h.text))!.video.id).toBe('b');
    expect(hooks.find((h) => /smoothie bill/.test(h.text))!.source).toBe('breakdown');
  });
  it('picks a product\'s best hook by the same rules', () => {
    const rv = (o: Partial<ResearchVideo>): ResearchVideo => ({ id: 'r', title: null, caption: null, platform: 'youtube', account_id: null, url: 'https://www.youtube.com/watch?v=madeUpMv001', hook: null, hookTag: null, views: 10, gained: null, format: 'long', ...o });
    const board = productBoard([{ id: 'p', name: 'Made-up blender', url: null, price: null, currency: null, commission_pct: null, shop_name: null, notes: null }],
      [{ product_id: 'p', video: rv({ id: 'r1', views: 900, title: 'I tested 10 blenders so you do not have to', caption: 'Shop here https://example.com/blender' }) },
        { product_id: 'p', video: rv({ id: 'r1', views: 900 }) }]);
    expect(board[0]!.videos).toHaveLength(1);
    expect(board[0]!.bestHook!.text).toBe('I tested 10 blenders so you do not have to');
  });
});

describe('bug: a 19-second horizontal watch?v= video showed as "Shorts"', () => {
  const zoo = v({ platform: 'youtube', format: 'short', url: 'https://www.youtube.com/watch?v=madeUpZoo01', title: 'At the zoo with the elephants' });
  it('shows it as a YouTube video, not a Short', () => {
    expect(shownAsShort(zoo)).toBe(false);
    expect(shownAsShort({ ...zoo, url: 'https://www.youtube.com/shorts/madeUpZoo01' })).toBe(true);
    expect(shownAsShort(v({ platform: 'tiktok', format: 'short' }))).toBe(true);
    expect(shownAsShort(v({ platform: 'youtube', format: 'long', url: 'https://www.youtube.com/shorts/x' }))).toBe(false);
  });
  it('files it under long videos in the Library filter and takes its hook from the title', () => {
    const rows = [zoo, v({ id: 's', platform: 'youtube', format: 'short', url: 'https://www.youtube.com/shorts/madeUpSh002' })];
    expect(applyFilters(rows, { ...emptyFilters, format: 'short' }).map((r) => r.id)).toEqual(['s']);
    expect(applyFilters(rows, { ...emptyFilters, format: 'long' }).map((r) => r.id)).toEqual(['x']);
    expect(hookCandidate({ ...zoo, caption: 'Recorded at the zoo, see more at https://example.com' })!.source).toBe('title');
  });
});
