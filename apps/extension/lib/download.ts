// 0.10.0: downloads the video being watched, or its cover, straight from the site's own servers to your computer. Only
// the files the page itself lists (its player's, so without the added watermark), only when you press the button.
import { videoUrl, type VideoFile } from '@vl/core';
import { pictureUrl } from './cover';

export type Joiner = (picture: Blob, sound: Blob) => Promise<Blob>;
export const EXPIRED = 'The site refused this file. Reload the page and try again.';

/** "tiktok-@handle-first words of the caption-123-1080p.mp4": safe on every system. */
export function fileName(v: { platform: string; platform_id: string; handle?: string; caption?: string }, tail: string): string {
  const words = (v.caption ?? '').replace(/[#@]\S+/g, ' ').replace(/[^\p{L}\p{M}\p{N} ]+/gu, ' ').trim().split(/\s+/).join(' ');
  const short = [...words].slice(0, 50).join('').trim();
  return [v.platform, v.handle ? `@${v.handle}` : '', short, v.platform_id, tail].filter(Boolean).join('-');
}

/** "1080p · 13 MB". */
export const fileLabel = (f: VideoFile) => `${f.quality}p${f.bytes ? ` · ${f.bytes < 1e6 ? '<1' : Math.round(f.bytes / 1e6)} MB` : ''}`;
/** Formats some older players can't open are named. */
export const fileNote = (f: VideoFile) => (({ h264: 'Plays everywhere', h265: 'H.265, newer players', vp9: 'VP9, newer players', av1: 'AV1, newer players', other: '' }) as const)[f.codec];

const LIMIT = 1_500_000_000;
/** A server that sends nothing for this long is given up (a connection can go quiet without ever closing). */
export const STALL_MS = 20_000;
async function fetchFile(url: string, fetcher: typeof fetch, kind: RegExp, onBytes: (n: number, total: number) => void): Promise<Blob> {
  const cut = new AbortController(); let timer: ReturnType<typeof setTimeout> | undefined;
  const alive = () => { clearTimeout(timer); timer = setTimeout(() => cut.abort(), STALL_MS); };
  alive();
  try { return await readFile(url, fetcher, kind, cut.signal, (n, t) => { alive(); onBytes(n, t); }); }
  catch (e) { throw cut.signal.aborted ? new Error('The site stopped sending. Try again.') : e; }
  finally { clearTimeout(timer); }
}
async function readFile(url: string, fetcher: typeof fetch, kind: RegExp, signal: AbortSignal, onBytes: (n: number, total: number) => void): Promise<Blob> {
  // TikTok's video servers check the page's own cookies; every other server gets none
  const own = /(^|\.)tiktok\.com$/.test(new URL(url).hostname);
  const res = await fetcher(url, { credentials: own ? 'include' : 'omit', signal, priority: 'high' });
  const type = (res.headers.get('content-type') ?? '').split(';')[0]!;
  if (!res.ok || !kind.test(type)) throw new Error(EXPIRED);
  const total = Number(res.headers.get('content-length')) || 0;
  if (total > LIMIT) throw new Error('This file is too large');
  if (!res.body) return res.blob();
  const parts: BlobPart[] = []; let n = 0;
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value as BlobPart); n += value.byteLength; onBytes(n, total);
  }
  if (!n || (total && n < total)) throw new Error('The download was cut off. Try again.');
  return new Blob(parts, { type });
}

/** The whole video file, with its sound; `onPart` gets 0 to 1. Tries the file's other addresses when one fails. */
export async function fetchVideo(f: VideoFile, fetcher: typeof fetch, joiner: () => Promise<Joiner>, onPart: (part: number) => void): Promise<Blob> {
  const urls = f.urls.map(videoUrl).filter((u): u is string => !!u);
  const sound = f.audio ? videoUrl(f.audio) : null;
  if (f.audio && !sound) throw new Error(EXPIRED);
  const total = (n: number) => f.bytes ?? n;
  // Both at once: the sound doesn't wait for the picture
  const audio = sound ? fetchFile(sound, fetcher, /^(audio|video)\/|^application\/octet-stream/, () => undefined) : null;
  audio?.catch(() => undefined);
  let picture: Blob | null = null, failed: unknown;
  for (const u of urls) {
    try { picture = await fetchFile(u, fetcher, /^(video\/|application\/octet-stream)/, (n, t) => { const all = total(t); if (all) onPart(Math.min(0.99, n / all)); }); break; } catch (e) { failed = e; }
  }
  if (!picture) throw failed instanceof Error && failed.name !== 'TypeError' ? failed : new Error(EXPIRED);
  if (!audio) return picture;
  const [track, join] = await Promise.all([audio, joiner()]);
  return join(picture, track);
}

/** The cover at full size; formats other than JPEG and PNG become a JPEG, which every program opens. */
export async function fetchCover(url: unknown, fetcher: typeof fetch): Promise<{ blob: Blob; ext: 'jpg' | 'png' }> {
  const u = pictureUrl(url);
  if (!u) throw new Error('This page has not shown its cover yet');
  const blob = await fetchFile(u, fetcher, /^image\//, () => undefined);
  if (blob.type === 'image/png') return { blob, ext: 'png' };
  if (blob.type === 'image/jpeg') return { blob, ext: 'jpg' };
  const bmp = await createImageBitmap(blob);
  const c = new OffscreenCanvas(bmp.width, bmp.height); c.getContext('2d')!.drawImage(bmp, 0, 0); bmp.close();
  return { blob: await c.convertToBlob({ type: 'image/jpeg', quality: 0.95 }), ext: 'jpg' };
}

/** Hands a finished file to the browser's Downloads. */
export function saveBlob(doc: Document, blob: Blob, name: string): void {
  const a = doc.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
