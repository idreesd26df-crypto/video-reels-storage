// 0.9.2: covers. TikTok and Instagram sign their picture links, so they stop working after a few days, and a video opened
// by moving on inside the site has no picture in the page's head at all. So a save fills its gaps from what the page
// already loaded, and a small copy of the cover is kept with the library.
import { coverOnPage, type FeedItem, type ReadResult } from '@vl/core';

export interface CoverSource { url?: string; frame?: string }

const PICTURE_HOST = /(^|\.)(tiktokcdn(-[a-z]+)?\.com|ibyteimg\.com|cdninstagram\.com|fbcdn\.net)$/;
/** A picture link of TikTok's or Instagram's own picture servers; nothing else is ever fetched. */
export function pictureUrl(v: unknown): string | null {
  if (typeof v !== 'string' || v.length > 2048) return null;
  try { const u = new URL(v); return u.protocol === 'https:' && !u.port && !u.username && PICTURE_HOST.test(u.hostname) ? u.href : null; } catch { return null; }
}

/** What the page reader couldn't read, filled from the lists the page loaded and from a tile of the same video. */
export function fillRead(read: ReadResult, item: FeedItem | undefined, doc: Document): ReadResult {
  if (read.platform === 'youtube') return read;
  const n = (a: number | undefined, b: number | null | undefined) => a ?? b ?? undefined;
  const out: ReadResult = {
    ...read, caption: read.caption ?? item?.caption, published_at: read.published_at ?? item?.published_at, author_handle: read.author_handle ?? item?.handle,
    thumbnail_url: read.thumbnail_url ?? item?.thumbnail_url ?? coverOnPage(doc, read.platform_id),
    ...(read.stats || item ? { stats: { views: n(read.stats?.views, item?.views), likes: n(read.stats?.likes, item?.likes), comments: n(read.stats?.comments, item?.comments), shares: n(read.stats?.shares, item?.shares) } } : {}),
  };
  const known = out as unknown as Record<string, unknown>;
  if (out.unread_fields) out.unread_fields = out.unread_fields.filter((f) => known[f] === undefined);
  return out;
}

/** A still of the video being watched (the largest one on screen), when the browser allows reading it. */
export function videoFrame(doc: Document): string | undefined {
  const shown = (v: HTMLVideoElement) => {
    const r = v.getBoundingClientRect();
    return Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0));
  };
  const v = Array.from(doc.querySelectorAll('video')).filter((e) => e.readyState >= 2 && e.videoWidth > 0 && shown(e) > 0).sort((a, b) => shown(b) - shown(a))[0];
  if (!v) return undefined;
  try {
    const c = doc.createElement('canvas'); const w = Math.min(360, v.videoWidth);
    c.width = w; c.height = Math.round((w * v.videoHeight) / v.videoWidth);
    c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.8);
  } catch { return undefined; /* a video from another site that may not be read */ }
}

const MAX_BYTES = 300_000;
const TYPES = /^image\/(jpeg|png|webp)$/;

/** The picture as a small JPEG (360 px wide); null when it can't be had. */
export async function smallCover(src: CoverSource, fetcher: typeof fetch): Promise<Blob | null> {
  const url = pictureUrl(src.url);
  for (const get of [
    async () => (url ? fetcher(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(10_000) }) : null),
    async () => (src.frame && src.frame.length < 400_000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(src.frame) ? new Response(Uint8Array.from(atob(src.frame.slice(23)), (c) => c.charCodeAt(0)), { headers: { 'Content-Type': 'image/jpeg' } }) : null),
  ]) {
    try {
      const res = await get();
      if (!res?.ok) continue;
      const blob = await res.blob();
      if (blob.size > 8_000_000 || !/^image\//.test(blob.type)) continue;
      if (typeof createImageBitmap === 'function' && typeof OffscreenCanvas === 'function') {
        const bmp = await createImageBitmap(blob);
        const w = Math.min(360, bmp.width), h = Math.round((w * bmp.height) / bmp.width);
        const c = new OffscreenCanvas(w, h); c.getContext('2d')!.drawImage(bmp, 0, 0, w, h); bmp.close();
        return await c.convertToBlob({ type: 'image/jpeg', quality: 0.8 });
      }
      if (blob.size <= MAX_BYTES && TYPES.test(blob.type)) return blob;
    } catch { /* the next source */ }
  }
  return null;
}
