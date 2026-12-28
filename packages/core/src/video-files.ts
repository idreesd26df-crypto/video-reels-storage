// 0.10.0: the video files a TikTok or Instagram page already lists for the video you are watching, by quality. These are
// the files the site's own player plays (TikTok keeps its watermarked copy apart, as downloadAddr: never used here).
import type { FeedItem } from './creator-stats';
import { get, jsonScript } from './readers/common';

export interface VideoFile {
  /** Picture quality as the site names it: 1080, 720, 540… */
  quality: number;
  /** The same file at more than one address: the next is tried when one fails. */
  urls: string[];
  /** Instagram's 1080p comes without sound; its sound is this separate file. */
  audio?: string;
  bytes?: number;
  codec: 'h264' | 'h265' | 'vp9' | 'av1' | 'other';
}

const FILE_HOST = /(^|\.)(tiktok\.com|tiktokcdn(-[a-z]+)?\.com|tiktokv\.(com|us|eu)|cdninstagram\.com|fbcdn\.net)$/;
/** An https address on TikTok's or Instagram's own servers; nothing else is ever fetched. */
export function videoUrl(v: unknown): string | null {
  if (typeof v !== 'string' || v.length > 4096) return null;
  try { const u = new URL(v); return u.protocol === 'https:' && !u.port && !u.username && FILE_HOST.test(u.hostname) ? u.href : null; } catch { return null; }
}
const urlsOf = (list: unknown) => (Array.isArray(list) ? [...new Set(list.map(videoUrl).filter((u): u is string => !!u))].slice(0, 3) : []);
const size = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 && n < 5e9 ? Math.round(n) : undefined; };
const codecOf = (v: unknown): VideoFile['codec'] => {
  const c = String(v ?? '').toLowerCase();
  return /^(h264|avc)/.test(c) ? 'h264' : /^(h265|hevc|hvc1|hev1|bytevc1)/.test(c) ? 'h265' : /^vp0?9/.test(c) ? 'vp9' : /^av0?1/.test(c) ? 'av1' : 'other';
};
const RANK = { h264: 0, vp9: 1, h265: 2, av1: 3, other: 4 };
/** Every quality and format, best first: the largest file of each; of two with the same quality, the one more players open first. */
function best(files: VideoFile[]): VideoFile[] {
  const out = new Map<string, VideoFile>();
  for (const f of files) {
    const key = `${f.quality} ${f.codec}`, had = out.get(key);
    // A whole file wins over the same one with its sound apart
    if (!had || (!!had.audio === !!f.audio ? (f.bytes ?? 0) > (had.bytes ?? 0) : !f.audio)) out.set(key, f);
  }
  return [...out.values()].sort((a, b) => b.quality - a.quality || RANK[a.codec] - RANK[b.codec]).slice(0, 12);
}

/** TikTok's `video` object: bitrateInfo has one entry per quality, playAddr is the one the player starts with. */
export function tiktokFiles(video: unknown): VideoFile[] {
  const files: VideoFile[] = [];
  const rates = get(video, ['bitrateInfo']);
  for (const r of Array.isArray(rates) ? rates : []) {
    const urls = urlsOf(get(r, ['PlayAddr', 'UrlList']));
    const w = Number(get(r, ['PlayAddr', 'Width'])), h = Number(get(r, ['PlayAddr', 'Height']));
    const quality = Number(String(get(r, ['GearName']) ?? '').match(/_(\d{3,4})(?:_|$)/)?.[1]) || Math.min(w, h);
    const bytes = size(get(r, ['PlayAddr', 'DataSize']));
    if (urls.length && quality >= 100) files.push({ quality, urls, ...(bytes ? { bytes } : {}), codec: codecOf(get(r, ['CodecType'])) });
  }
  if (!files.length) {
    const urls = urlsOf([get(video, ['playAddr'])]);
    const quality = Math.min(Number(get(video, ['width'])) || 720, Number(get(video, ['height'])) || 720);
    if (urls.length) files.push({ quality, urls, codec: codecOf(get(video, ['codecType']) ?? 'h264') });
  }
  return best(files);
}

const unescapeXml = (s: string) => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
/** Instagram's media object: video_versions are whole files (720p); video_dash_manifest adds 1080p and small ones, sound apart. */
export function instagramFiles(media: unknown): VideoFile[] {
  const files: VideoFile[] = [];
  const versions = get(media, ['video_versions']);
  for (const v of Array.isArray(versions) ? versions : []) {
    const urls = urlsOf([get(v, ['url'])]);
    // Without a size (pages opened signed out): these whole files are 720p, or the original's size when that is smaller
    const side = (o: unknown, w: string, h: string) => Math.min(Number(get(o, [w])) || 0, Number(get(o, [h])) || 0);
    const quality = side(v, 'width', 'height') || Math.min(720, side(media, 'original_width', 'original_height') || 720);
    if (urls.length && quality >= 100) files.push({ quality, urls, codec: 'h264' });
  }
  const single = videoUrl(get(media, ['video_url']));
  if (!files.length && single) files.push({ quality: 720, urls: [single], codec: 'h264' });
  const mpd = get(media, ['video_dash_manifest']);
  if (typeof mpd === 'string' && mpd.length < 200_000) {
    const reps = [...mpd.matchAll(/<Representation\b([^>]*)>([\s\S]*?)<\/Representation>/g)].map(([, head, body]) => {
      const attr = (n: string) => head!.match(new RegExp(`\\b${n}="([^"]*)"`))?.[1] ?? '';
      const url = videoUrl(unescapeXml(body!.match(/<BaseURL>([^<]+)<\/BaseURL>/)?.[1] ?? ''));
      return { url, mime: attr('mimeType'), codec: attr('codecs'), quality: parseInt(attr('FBQualityLabel'), 10) || Math.min(Number(attr('width')), Number(attr('height'))), bytes: size(attr('FBContentLength')) };
    });
    const isAudio = (r: (typeof reps)[number]) => /^audio\//.test(r.mime) || /^mp4a/.test(r.codec);
    const sound = reps.find((r) => r.url && isAudio(r));
    for (const r of reps) {
      if (!r.url || isAudio(r) || !(r.quality >= 100)) continue;
      const bytes = r.bytes ? r.bytes + (sound?.bytes ?? 0) : undefined;
      files.push({ quality: r.quality, urls: [r.url], ...(sound ? { audio: sound.url! } : {}), ...(bytes ? { bytes } : {}), codec: codecOf(r.codec) });
    }
  }
  return best(files);
}

/** A list of files with only known fields of the right kind (they come through a page message). */
export function cleanVideoFiles(raw: unknown): VideoFile[] {
  if (!Array.isArray(raw)) return [];
  return best(raw.slice(0, 20).flatMap((f) => {
    const urls = urlsOf(get(f, ['urls'])), quality = Math.round(Number(get(f, ['quality'])));
    if (!urls.length || !(quality >= 100 && quality <= 4400)) return [];
    const audio = videoUrl(get(f, ['audio'])), bytes = size(get(f, ['bytes'])), codec = get(f, ['codec']);
    return [{ quality, urls, ...(audio ? { audio } : {}), ...(bytes ? { bytes } : {}), codec: typeof codec === 'string' && codec in RANK ? (codec as VideoFile['codec']) : ('other' as const) }];
  }));
}

/** The file one tap downloads: the highest quality, or the one picked last (else the nearest below it). */
export function pickVideoFile(files: VideoFile[], wanted?: number | null): VideoFile | undefined {
  const sorted = [...files].sort((a, b) => b.quality - a.quality || RANK[a.codec] - RANK[b.codec]);
  return wanted ? sorted.find((f) => f.quality <= wanted) ?? sorted.at(-1) : sorted[0];
}

/** The videos written into the page itself (the one a TikTok or Instagram address opened with), for the feed parsers. */
export function embeddedVideoData(doc: Document, platform: FeedItem['platform']): unknown[] {
  if (platform === 'tiktok') {
    // A video page keeps its video under webapp.video-detail, For You its first ones under webapp.foryou.video
    const found: unknown[] = [];
    const walk = (v: unknown, depth: number) => {
      if (!v || typeof v !== 'object' || depth > 10 || found.length >= 60) return;
      const o = v as Record<string, unknown>;
      if (typeof o.id === 'string' && /^\d{8,25}$/.test(o.id) && (get(o, ['video', 'playAddr']) || get(o, ['video', 'bitrateInfo']))) { found.push(o); return; }
      for (const k of Object.keys(o)) walk(o[k], depth + 1);
    };
    const scope = get(jsonScript(doc, 'script#__UNIVERSAL_DATA_FOR_REHYDRATION__'), ['__DEFAULT_SCOPE__']);
    if (scope && typeof scope === 'object') for (const [k, v] of Object.entries(scope)) if (/video|item|feed|foryou/i.test(k)) walk(v, 0);
    return found.length ? [{ itemList: found }] : [];
  }
  return Array.from(doc.querySelectorAll('script[type="application/json"]')).flatMap((s) => {
    if (!s.textContent?.includes('"video_versions"')) return [];
    try { return [JSON.parse(s.textContent) as unknown]; } catch { return []; }
  });
}
