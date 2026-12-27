import { describe, expect, it } from 'vitest';
import type { VideoRow } from '../src/lib/model';
import { cleanTitle, collectHooks, hookCandidate } from '../src/lib/hooks';

// Made-up rows only (titles shaped like real music videos, no real data)
const v = (o: Partial<VideoRow>): VideoRow => ({
  id: 'x', platform: 'youtube', platform_id: '1', format: 'long', source: 'saved', url: 'https://www.youtube.com/watch?v=madeUp00001', title: null,
  caption: null, notes: null, thumbnail_url: null, published_at: null, created_at: '2026-12-01T00:00:00Z', folder_id: null, account_id: null,
  accounts: null, profiles: null, video_stats: [], video_tags: [], alerts: null, video_products: [], ...o,
});

describe('bug: music-video labels inside a title hid the whole hook (0.7.0)', () => {
  it('strips (Official Video), (4K Remaster), M/V and the like anywhere in a title', () => {
    expect(cleanTitle('Made-up Singer - Never Gonna Stop (Official Video) (4K Remaster)')).toBe('Made-up Singer - Never Gonna Stop');
    expect(cleanTitle('MADEUP - NIGHT STYLE(밤스타일) M/V')).toBe('MADEUP - NIGHT STYLE(밤스타일)');
    expect(cleanTitle('Made-up Band - Song [Official Music Video]')).toBe('Made-up Band - Song');
    expect(cleanTitle('Made-up Band | Official Lyric Video | Song Title')).toBe('Made-up Band | Song Title');
    expect(cleanTitle('Made-up Band - Song (Official Audio) #shorts #music')).toBe('Made-up Band - Song');
    expect(cleanTitle('Made-up Band - Song (Visualizer)')).toBe('Made-up Band - Song');
    expect(cleanTitle('Made-up Band - Song (Lyrics)')).toBe('Made-up Band - Song');
    expect(cleanTitle('Made-up Band MV - Song')).toBe('Made-up Band - Song');
  });
  it('keeps ordinary brackets and words that only look like labels', () => {
    expect(cleanTitle('I tried the viral cloud bread (it went wrong)')).toBe('I tried the viral cloud bread (it went wrong)');
    expect(cleanTitle('Why this video went viral')).toBe('Why this video went viral');
    expect(cleanTitle('The official guide to air fryers')).toBe('The official guide to air fryers');
  });
  it('gives the cleaned title as the hook of a long YouTube video', () => {
    expect(hookCandidate(v({ title: 'Made-up Singer - Never Gonna Stop (Official Video) (4K Remaster)' })))
      .toEqual({ text: 'Made-up Singer - Never Gonna Stop', source: 'title' });
    expect(hookCandidate(v({ title: 'MADEUP - NIGHT STYLE(밤스타일) M/V' })))
      .toEqual({ text: 'MADEUP - NIGHT STYLE(밤스타일)', source: 'title' });
  });
  it('a title that is only labels is still no hook', () => {
    expect(hookCandidate(v({ title: '(Official Video) M/V' }))).toBeNull();
  });
  it('keeps descriptions out: a long video never uses a caption line, labels or not', () => {
    const row = v({ title: 'aZ09bY87cX6', caption: 'The craziest night drive ever filmed (Official Video)' });
    expect(hookCandidate(row)).toBeNull();
    expect(collectHooks([row])).toEqual([]);
  });
  it('still rejects a caption line with an Official Video label (captions are judged as written)', () => {
    const short = v({ platform: 'tiktok', format: 'short', url: 'https://www.tiktok.com/@madeup/video/1', caption: 'Official video out now on every platform' });
    expect(hookCandidate(short)).toBeNull();
  });
});
