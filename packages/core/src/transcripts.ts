import { assignedJson, get, str } from './readers/common';
import { youtubeId } from './readers/youtube';
export interface CaptionTrack { baseUrl: string; languageCode: string; auto: boolean }

/** Picks an English track (manual before automatic), else the first one, from YouTube's player data. */
export function pickCaptionTrack(player: unknown): CaptionTrack | null {
  const tracks = get(player, ['captions', 'playerCaptionsTracklistRenderer', 'captionTracks']);
  if (!Array.isArray(tracks) || tracks.length === 0) return null;
  const list: CaptionTrack[] = tracks.flatMap((t) => {
    const baseUrl = str(get(t, ['baseUrl']));
    if (!baseUrl) return [];
    let url: URL;
    try { url = new URL(baseUrl, 'https://www.youtube.com'); } catch { return []; }
    if (url.hostname !== 'www.youtube.com' || !url.pathname.startsWith('/api/timedtext')) return [];
    return [{ baseUrl: url.toString(), languageCode: str(get(t, ['languageCode'])) ?? '', auto: get(t, ['kind']) === 'asr' }];
  });
  const en = (c: CaptionTrack) => c.languageCode.toLowerCase().startsWith('en');
  return list.find((c) => en(c) && !c.auto) ?? list.find(en) ?? list[0] ?? null;
}

/** Turns YouTube's json3 caption format into plain text. */
export function parseJson3(body: unknown): string {
  const events = get(body, ['events']);
  if (!Array.isArray(events)) return '';
  return events
    .map((e) => (Array.isArray(get(e, ['segs'])) ? (get(e, ['segs']) as unknown[]).map((s) => { const u = get(s, ['utf8']); return typeof u === 'string' ? u : ''; }).join('') : ''))
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join(' ')
    .slice(0, 100000);
}


/** The caption track for the video on this YouTube page, or null if the page data is for another video (stale after navigation). */
export function youtubeCaptionTrack(doc: Document, url: URL): CaptionTrack | null {
  const id = youtubeId(url)?.id;
  if (!id) return null;
  const player = assignedJson(doc, 'ytInitialPlayerResponse');
  if (get(player, ['videoDetails', 'videoId']) !== id) return null;
  return pickCaptionTrack(player);
}

/** Address of the plain-text (json3) version of a caption track. */
export function json3Url(track: CaptionTrack): string {
  const u = new URL(track.baseUrl);
  u.searchParams.set('fmt', 'json3');
  return u.toString();
}
