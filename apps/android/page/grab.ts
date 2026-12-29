// 0.13.0 (Android): runs in the video's own page inside GrabActivity. Same reading and fetching as the extension's Download:
// only the files the page itself lists, straight from the site. The finished file goes to the app in pieces.
// Built into assets/grab.js: npx esbuild apps/android/page/grab.ts --bundle --minify --format=iife --outfile=apps/android/assets/grab.js
import { parseInstagramFeed, parseTikTokItemList } from '../../../packages/core/src/creator-stats';
import { embeddedVideoData, pickVideoFile } from '../../../packages/core/src/video-files';
import { fetchVideo, fileName } from '../../extension/lib/download';
import { joinMp4 } from '../../extension/lib/join';

interface Bridge { begin(token: string, name: string, handle: string, quality: number): void; piece(token: string, base64: string): void; done(token: string): void; progress(token: string, percent: number): void; fail(token: string, why: string): void }
type W = Window & { VLApp?: Bridge; __vlBusy?: boolean };

/** The id of the one video this page is about, or null (a profile, a feed, a sign-in page). */
export function pageVideo(href: string): { platform: 'tiktok' | 'instagram'; id: string } | null {
  try {
    const u = new URL(href);
    if (u.protocol !== 'https:') return null;
    const t = /(^|\.)tiktok\.com$/.test(u.hostname) && u.pathname.match(/\/(?:video|v|embed\/v2)\/(\d{8,25})/);
    if (t) return { platform: 'tiktok', id: t[1]! };
    const i = /(^|\.)instagram\.com$/.test(u.hostname) && u.pathname.match(/\/(?:reels?|p|tv)\/([\w-]{5,40})/);
    return i ? { platform: 'instagram', id: i[1]! } : null;
  } catch { return null; }
}

/** One look at the page: 'none' while it has no file yet (still loading, or the site is asking you something). */
export function grab(win: W, token: string, wanted: number | null): 'none' | 'busy' | 'started' {
  const app = win.VLApp, v = pageVideo(win.location.href);
  if (!app || !v) return 'none';
  if (win.__vlBusy) return 'busy';
  const items = embeddedVideoData(win.document, v.platform).flatMap((d) => (v.platform === 'tiktok' ? parseTikTokItemList(d) : parseInstagramFeed(d)));
  const item = items.find((i) => i.files?.length && (i.platform_id === v.id || i.url.includes(`/${v.id}`)));
  const file = item && pickVideoFile(item.files!, wanted);
  if (!item || !file) return 'none';
  win.__vlBusy = true;
  void (async () => {
    try {
      let last = -1;
      const blob = await fetchVideo(file, win.fetch.bind(win), async () => joinMp4, (part) => { const p = Math.floor(part * 100); if (p !== last) { last = p; app.progress(token, p); } });
      app.begin(token, `${fileName({ platform: item.platform, platform_id: item.platform_id, handle: item.handle, caption: item.caption ?? undefined }, `${file.quality}p`)}.mp4`, item.handle ?? '', file.quality);
      const STEP = 768 * 1024; // a multiple of 3, so every piece decodes by itself
      for (let at = 0; at < blob.size; at += STEP) {
        const bytes = new Uint8Array(await blob.slice(at, at + STEP).arrayBuffer());
        let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        app.piece(token, btoa(s));
      }
      app.done(token);
    } catch (e) { win.__vlBusy = false; app.fail(token, e instanceof Error ? e.message : 'The download failed'); }
  })();
  return 'started';
}
(globalThis as { __vlGrabNow?: typeof grab }).__vlGrabNow = grab;
