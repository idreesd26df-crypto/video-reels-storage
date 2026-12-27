import { describe, expect, it } from 'vitest';
import { formatCorrection, formatFromSignals, parseYouTubeVideo, parseYouTubeVideos, youtubeUrl, YT_VIDEO_PARTS } from './enrich';
import { formatRecheckQuery } from './enrich-run';

// Made-up API answers in the shape of YouTube Data API v3 videos.list
const item = (id: string, duration: string, w?: number, h?: number) => ({
  id, snippet: { title: `Made-up ${id}` }, statistics: { viewCount: '10' }, contentDetails: { duration },
  ...(w && h ? { player: { embedHtml: '<iframe></iframe>', embedWidth: String(w), embedHeight: String(h) } } : {}),
});

describe('bug: a 19-second horizontal YouTube video was labelled Shorts', () => {
  it('reads the player shape YouTube sends back', () => {
    expect(parseYouTubeVideo({ items: [item('zooClip0001', 'PT19S', 1280, 960)] })).toMatchObject({ duration_seconds: 19, width: 1280, height: 960 });
    expect(parseYouTubeVideo({ items: [item('noShape0001', 'PT19S')] })!.width).toBeUndefined();
  });
  it('asks for the player part with a size, so the shape comes back', () => {
    expect(YT_VIDEO_PARTS.part.split(',')).toContain('player');
    expect(Number(YT_VIDEO_PARTS.maxHeight)).toBeGreaterThan(0);
  });
  it('never calls something a Short from its length alone', () => {
    expect(formatFromSignals({ duration_seconds: 19 })).toEqual({ format: 'long', sure: false });
    expect(formatFromSignals({ duration_seconds: 19, width: 1280, height: 960 })).toEqual({ format: 'long', sure: true });
    expect(formatFromSignals({ duration_seconds: 40, width: 720, height: 1280 })).toEqual({ format: 'short', sure: true });
    expect(formatFromSignals({ duration_seconds: 40, width: 1000, height: 1000 }).format).toBe('short'); // square Shorts exist
    expect(formatFromSignals({ duration_seconds: 600, width: 720, height: 1280 })).toEqual({ format: 'long', sure: true });
    expect(formatFromSignals({ url: 'https://www.youtube.com/shorts/abcdefghijk', duration_seconds: 600 }).format).toBe('short');
  });
  it('corrects only Shorts that YouTube says are wider than tall, back to a watch link', () => {
    expect(formatCorrection({ platform_id: 'zooClip0001', format: 'short' }, { duration_seconds: 19, width: 1280, height: 960 }))
      .toEqual({ format: 'long', url: 'https://www.youtube.com/watch?v=zooClip0001' });
    expect(formatCorrection({ platform_id: 'realShort01', format: 'short' }, { duration_seconds: 30, width: 720, height: 1280 })).toBeNull();
    expect(formatCorrection({ platform_id: 'noShape0001', format: 'short' }, { duration_seconds: 30 })).toBeNull(); // unsure: left alone
    expect(formatCorrection({ platform_id: 'longOne0001', format: 'long' }, { duration_seconds: 30, width: 720, height: 1280 })).toBeNull(); // never long -> short
  });
  it('builds links for each format', () => {
    expect(youtubeUrl('abcdefghijk', 'short')).toBe('https://www.youtube.com/shorts/abcdefghijk');
    expect(youtubeUrl('abcdefghijk', 'long')).toBe('https://www.youtube.com/watch?v=abcdefghijk');
  });
  it('rechecks unchecked Shorts in batches of at most 50', () => {
    const q = formatRecheckQuery(500);
    expect(q).toContain('platform=eq.youtube');
    expect(q).toContain('format=eq.short');
    expect(q).toContain('format_checked_at=is.null');
    expect(q).toContain('limit=50');
    expect(parseYouTubeVideos({ items: [item('aaaaaaaaaaa', 'PT20S', 640, 360), item('bbbbbbbbbbb', 'PT20S', 360, 640)] }).map((v) => formatFromSignals(v).format)).toEqual(['long', 'short']);
  });
});
