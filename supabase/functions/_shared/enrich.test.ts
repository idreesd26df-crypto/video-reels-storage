import { describe, it, expect } from 'vitest';
import { isoDurationSeconds, parseYouTubeVideo, parseTikTokOembed } from './enrich';

describe('isoDurationSeconds', () => {
  it.each([['PT10M40S', 640], ['PT45S', 45], ['PT1H2M3S', 3723], ['P1DT1S', 86401], ['bad', null]])('%s', (d, s) => expect(isoDurationSeconds(d)).toBe(s));
});

describe('parseYouTubeVideo', () => {
  const sample = { items: [{ id: 'abcDEF12345', snippet: { title: 'Made Up', description: 'Desc', publishedAt: '2026-12-01T10:00:00Z', channelId: 'UCx', channelTitle: 'Made Up Channel', thumbnails: { high: { url: 'https://example.com/h.jpg' }, default: { url: 'https://example.com/d.jpg' } } }, statistics: { viewCount: '1000', likeCount: '50', commentCount: '7' }, contentDetails: { duration: 'PT45S' } }] };
  it('maps the API answer to our fields', () => {
    expect(parseYouTubeVideo(sample)).toEqual({
      title: 'Made Up', caption: 'Desc', published_at: '2026-12-01T10:00:00Z', thumbnail_url: 'https://example.com/h.jpg',
      channel_id: 'UCx', channel_title: 'Made Up Channel', duration_seconds: 45,
      stats: { views: 1000, likes: 50, comments: 7 },
    });
  });
  it('returns null when the video is missing', () => expect(parseYouTubeVideo({ items: [] })).toBeNull());
  it('leaves hidden like counts empty', () => {
    const s = structuredClone(sample); delete (s.items[0]!.statistics as Record<string, string>).likeCount;
    expect(parseYouTubeVideo(s)!.stats).toEqual({ views: 1000, comments: 7 });
  });
});

describe('parseTikTokOembed', () => {
  it('reads title, author and thumbnail', () => {
    expect(parseTikTokOembed({ title: 'Caption #x', author_unique_id: 'maker', thumbnail_url: 'https://example.com/t.jpg' }))
      .toEqual({ title: 'Caption #x', author_handle: 'maker', thumbnail_url: 'https://example.com/t.jpg' });
  });
  it('ignores non-http thumbnails', () => expect(parseTikTokOembed({ thumbnail_url: 'javascript:x' })).toEqual({}));
});

import { uploadsPlaylistId, parsePlaylistVideoIds, parseYouTubeVideos, parseSubscriberCount, formatFromDuration, alertMessage } from './enrich';

describe('tracking helpers', () => {
  it('derives the uploads playlist from a channel ID', () => {
    expect(uploadsPlaylistId('UCmadeup0000000000000000')).toBe('UUmadeup0000000000000000');
    expect(uploadsPlaylistId('not-a-channel')).toBeNull();
  });
  it('reads video IDs from a playlist answer and drops junk', () => {
    expect(parsePlaylistVideoIds({ items: [{ contentDetails: { videoId: 'abcDEF12345' } }, { contentDetails: { videoId: '../etc' } }, {}] })).toEqual(['abcDEF12345']);
  });
  it('reads several videos with their IDs', () => {
    const r = parseYouTubeVideos({ items: [{ id: 'a1234567', snippet: { title: 'T' }, statistics: { viewCount: '5' }, contentDetails: { duration: 'PT30S' } }, { snippet: {} }] });
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ id: 'a1234567', title: 'T', duration_seconds: 30, stats: { views: 5 } });
  });
  it('reads subscribers and guesses format from duration', () => {
    expect(parseSubscriberCount({ items: [{ statistics: { subscriberCount: '1200' } }] })).toBe(1200);
    expect(formatFromDuration(45)).toBe('long'); // v0.7: length alone never makes a Short
    expect(formatFromDuration(600)).toBe('long');
    expect(formatFromDuration(null)).toBe('long');
  });
  it('writes a short alert message', () => {
    expect(alertMessage({ library: 'Swipe file', account: 'Made Up Channel', title: 'Big video', ratio: 4.2, url: 'https://www.youtube.com/watch?v=x' }))
      .toBe('Swipe file: "Big video" by Made Up Channel has 4.2x its usual views.\nhttps://www.youtube.com/watch?v=x');
  });
});
