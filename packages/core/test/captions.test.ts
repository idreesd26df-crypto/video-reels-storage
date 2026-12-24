import { describe, it, expect } from 'vitest';
import { JSDOM } from 'jsdom';
import { youtubeCaptionTrack, json3Url } from '../src';

const page = (videoId: string, baseUrl: string) => new JSDOM(`<html><body><script>var ytInitialPlayerResponse = ${JSON.stringify({
  videoDetails: { videoId },
  captions: { playerCaptionsTracklistRenderer: { captionTracks: [{ baseUrl, languageCode: 'en', kind: 'asr' }] } },
})};</script></body></html>`).window.document;

describe('youtubeCaptionTrack', () => {
  const url = new URL('https://www.youtube.com/watch?v=madeupid001');
  it('finds the track for the video in the address', () => {
    const t = youtubeCaptionTrack(page('madeupid001', 'https://www.youtube.com/api/timedtext?v=madeupid001&lang=en'), url);
    expect(t?.languageCode).toBe('en');
    expect(json3Url(t!)).toContain('fmt=json3');
  });
  it('ignores stale page data from the previous video', () => {
    expect(youtubeCaptionTrack(page('otherid0002', 'https://www.youtube.com/api/timedtext?v=otherid0002'), url)).toBeNull();
  });
  it('refuses caption addresses on other hosts', () => {
    expect(youtubeCaptionTrack(page('madeupid001', 'https://evil.example/api/timedtext?v=x'), url)).toBeNull();
  });
});
