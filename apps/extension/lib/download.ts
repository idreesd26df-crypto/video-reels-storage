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

/** A folder inside Downloads as you typed it ("Clients/Fashion"), safe on every system; null when nothing is left of it. */
export function cleanFolder(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const parts = raw.slice(0, 300).split(/[\\/]+/).map((p) => p.replace(/[\u0000-\u001f:*?"<>|~%]/g, ' ').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 60).trim())
    // Names Windows keeps for itself
    .filter((p) => p && !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(p)).slice(0, 4);
  return parts.length ? parts.join('/') : null;
}
export const BASE_FOLDER = 'Video Library';

/** "1080p · 13 MB". */
export const fileLabel = (f: VideoFile) => `${f.quality}p${f.bytes ? ` · ${f.bytes < 1e6 ? '<1' : Math.round(f.bytes / 1e6)} MB` : ''}`;
/** Formats some older players can't open are named. */
export const fileNote = (f: VideoFile) => (({ h264: 'Plays everywhere', h265: 'H.265, newer players', vp9: 'VP9, newer players', av1: 'AV1, newer players', other: '' }) as const)[f.codec];

const LIMIT = 1_500_000_000;
/** A server that sends nothing for this long is given up (a connection can go quiet without ever closing). */
export const STALL_MS = 20_000;
/** Waits until the computer is online again (at once when it is); gives up when you stop. */
export async function whenOnline(stopped: () => boolean = () => false): Promise<void> {
  while (globalThis.navigator?.onLine === false && !stopped()) await new Promise((r) => setTimeout(r, 500));
}
/** What arrived of a file so far. */
interface Got { parts: BlobPart[]; n: number; total: number; type: string }
const RESUMES = 3;
/** One address of a file. A connection that breaks partway goes on from the bytes already here, not from the start. */
export async function fetchFile(url: string, fetcher: typeof fetch, kind: RegExp, onBytes: (n: number, total: number) => void, stopped: () => boolean = () => false): Promise<Blob> {
  const got: Got = { parts: [], n: 0, total: 0, type: '' };
  for (let tries = 0, had = 0; ; tries++) {
    try { return await fetchPart(url, fetcher, kind, got, onBytes); }
    catch (e) {
      if (got.n > had) { had = got.n; tries = 0; }
      const lost = e instanceof Error && (e.name === 'TypeError' || e.message === CUT || (e.message === SILENT && globalThis.navigator?.onLine === false));
      if (!got.n || !lost || tries >= RESUMES || stopped()) throw e;
      await whenOnline(stopped); await new Promise((r) => setTimeout(r, 500 * (tries + 1)));
    }
  }
}
const CUT = 'The download was cut off. Try again.', SILENT = 'The site stopped sending. Try again.';
async function fetchPart(url: string, fetcher: typeof fetch, kind: RegExp, got: Got, onBytes: (n: number, total: number) => void): Promise<Blob> {
  const cut = new AbortController(); let timer: ReturnType<typeof setTimeout> | undefined;
  const alive = () => { clearTimeout(timer); timer = setTimeout(() => cut.abort(), STALL_MS); };
  alive();
  try { return await readFile(url, fetcher, kind, cut.signal, got, (n, t) => { alive(); onBytes(n, t); }); }
  catch (e) { throw cut.signal.aborted ? new Error(SILENT) : e; }
  finally { clearTimeout(timer); }
}
async function readFile(url: string, fetcher: typeof fetch, kind: RegExp, signal: AbortSignal, got: Got, onBytes: (n: number, total: number) => void): Promise<Blob> {
  // TikTok's video servers check the page's own cookies; every other server gets none
  const own = /(^|\.)tiktok\.com$/.test(new URL(url).hostname);
  const res = await fetcher(url, { credentials: own ? 'include' : 'omit', signal, priority: 'high', ...(got.n ? { headers: { Range: `bytes=${got.n}-` } } : {}) });
  const type = (res.headers.get('content-type') ?? '').split(';')[0]!;
  if (!res.ok || !kind.test(type)) throw new Error(EXPIRED);
  // Asked for the rest and given the whole file (or another one): start again
  const range = res.headers.get('content-range')?.match(/^bytes (\d+)-\d+\/(\d+)$/);
  // Most servers don't let a page read Content-Range: then the length must be exactly what was missing
  const rest = Number(res.headers.get('content-length')) || 0;
  const fits = range ? Number(range[1]) === got.n && (!got.total || Number(range[2]) === got.total) : got.total > 0 && got.n + rest === got.total;
  if (got.n && !(res.status === 206 && fits)) {
    if (res.status === 206) { got.parts = []; got.n = 0; throw new Error(EXPIRED); }
    got.parts = []; got.n = 0;
  }
  const total = got.n ? got.total || Number(range?.[2]) || 0 : rest;
  got.total = total; got.type = type;
  if (total > LIMIT) throw new Error('This file is too large');
  if (!res.body) return res.blob();
  const reader = res.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    got.parts.push(value as BlobPart); got.n += value.byteLength; onBytes(got.n, total);
  }
  if (!got.n || (total && got.n < total)) throw new Error(CUT);
  return new Blob(got.parts, { type });
}

/** The whole video file, with its sound; `onPart` gets 0 to 1. Tries the file's other addresses when one fails. */
export async function fetchVideo(f: VideoFile, fetcher: typeof fetch, joiner: () => Promise<Joiner>, onPart: (part: number) => void, stopped?: () => boolean): Promise<Blob> {
  const urls = f.urls.map(videoUrl).filter((u): u is string => !!u);
  const sound = f.audio ? videoUrl(f.audio) : null;
  if (f.audio && !sound) throw new Error(EXPIRED);
  const total = (n: number) => f.bytes ?? n;
  // Both at once: the sound doesn't wait for the picture
  const audio = sound ? fetchFile(sound, fetcher, /^(audio|video)\/|^application\/octet-stream/, () => undefined, stopped) : null;
  audio?.catch(() => undefined);
  let picture: Blob | null = null, failed: unknown;
  for (const u of urls) {
    try { picture = await fetchFile(u, fetcher, /^(video\/|application\/octet-stream)/, (n, t) => { const all = total(t); if (all) onPart(Math.min(0.99, n / all)); }, stopped); break; } catch (e) { failed = e; }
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
