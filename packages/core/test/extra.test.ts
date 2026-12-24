import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { pickCaptionTrack, parseJson3 } from '../src/transcripts';
import { readTikTokProfile, tiktokProfileHandle } from '../src/readers/profile';

const here = dirname(fileURLToPath(import.meta.url));

describe('pickCaptionTrack', () => {
  const player = (tracks: unknown[]) => ({ captions: { playerCaptionsTracklistRenderer: { captionTracks: tracks } } });
  it('prefers manual English over automatic English', () => {
    const t = pickCaptionTrack(player([
      { baseUrl: 'https://www.youtube.com/api/timedtext?v=a&lang=en&kind=asr', languageCode: 'en', kind: 'asr' },
      { baseUrl: '/api/timedtext?v=a&lang=en', languageCode: 'en' },
    ]));
    expect(t).toEqual({ baseUrl: 'https://www.youtube.com/api/timedtext?v=a&lang=en', languageCode: 'en', auto: false });
  });
  it('ignores tracks that point anywhere but YouTube captions', () => {
    expect(pickCaptionTrack(player([{ baseUrl: 'https://evil.example.com/api/timedtext', languageCode: 'en' }]))).toBeNull();
  });
  it('returns null when there are no captions', () => expect(pickCaptionTrack({})).toBeNull());
});

describe('parseJson3', () => {
  it('joins caption segments into text', () => {
    expect(parseJson3({ events: [{ segs: [{ utf8: 'Hello ' }, { utf8: 'there' }] }, { tStartMs: 5 }, { segs: [{ utf8: '\n' }] }, { segs: [{ utf8: 'friend' }] }] }))
      .toBe('Hello there friend');
  });
});

describe('readTikTokProfile', () => {
  const html = readFileSync(join(here, 'fixtures', 'tiktok-profile.html'), 'utf8');
  it('reads followers and each visible post once, ignoring other creators', () => {
    const url = 'https://www.tiktok.com/@madeupcreator';
    const doc = new JSDOM(html, { url }).window.document;
    expect(readTikTokProfile(doc, new URL(url))).toEqual({
      platform: 'tiktok', handle: 'madeupcreator', followers: 48200,
      items: [
        { platform_id: '7300000000000000001', url: 'https://www.tiktok.com/@madeupcreator/video/7300000000000000001', views: 152300 },
        { platform_id: '7300000000000000002', url: 'https://www.tiktok.com/@madeupcreator/video/7300000000000000002', views: 9870 },
      ],
    });
  });
  it('only matches profile pages', () => {
    expect(tiktokProfileHandle(new URL('https://www.tiktok.com/@madeupcreator/video/1'))).toBeNull();
    expect(tiktokProfileHandle(new URL('https://www.tiktok.com/@madeupcreator/'))).toBe('madeupcreator');
  });
});
