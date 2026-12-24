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
