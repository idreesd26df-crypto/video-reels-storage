// 0.13.0 (Android): runs in the video's own page inside GrabActivity. Same reading and fetching as the extension's Download:
// only the files the page itself lists, straight from the site. The finished file goes to the app in pieces.
// Built into assets/grab.js: npx esbuild apps/android/page/grab.ts --bundle --minify --format=iife --outfile=apps/android/assets/grab.js
import { parseInstagramFeed, parseTikTokItemList } from '../../../packages/core/src/creator-stats';
import { embeddedVideoData, pickVideoFile } from '../../../packages/core/src/video-files';
import { cleanVideos, findVideos, lines, order } from '../../extension/lib/any-video';
import { fetchVideo, fileName } from '../../extension/lib/download';
import { joinMp4 } from '../../extension/lib/join';
import { creatorOfVideo, parseAccountLink, parseVideoLink, type VideoLink } from '../../../supabase/functions/_shared/links';

interface Bridge { take(token: string, files: string, name: string, handle: string, page: string): void; creator(token: string, url: string, name: string): void; begin(token: string, name: string, handle: string, quality: number): void; piece(token: string, base64: string): void; done(token: string): void; progress(token: string, percent: number): void; fail(token: string, why: string): void }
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

/** The creator a video's page names: in its address, else in the first link to a creator of the same site inside the video's own part of the page. */
export function pageCreator(doc: Document, v: VideoLink): { url: string; name: string } | null {
  const own = creatorOfVideo(v.url);
  if (own) return { url: own.url, name: '' };
  for (const sel of CREATOR[v.platform] ?? []) for (const a of doc.querySelectorAll<HTMLAnchorElement>(sel)) {
    const c = parseAccountLink(a.href);
    if (c?.platform === v.platform) return { url: c.url, name: (a.textContent ?? '').replace(/\s+/g, ' ').trim().replace(/^@/, '').slice(0, 100) };
  }
  return null;
}
/** Where each site's video page links its creator (not the signed-in user, not the suggestions). */
const CREATOR: Partial<Record<VideoLink['platform'], string[]>> = {
};

/** Another site's video: its player's addresses go to the app, which fetches the file itself. */
function grabOther(win: W, app: Bridge, token: string, wanted: number | null, v: VideoLink): 'none' | 'started' {
  const found = cleanVideos(findVideos());
  if (found.locked) { app.fail(token, 'This video is copy protected, so it can\'t be downloaded.'); return 'started'; }
  const files = order(found.main, wanted).filter((f) => f.kind === 'file').slice(0, 4);
  if (!files.length) return 'none';
  const who = pageCreator(win.document, v), handle = who ? parseAccountLink(who.url)?.handle ?? '' : '', q = lines(files[0]!);
  app.take(token, JSON.stringify(files.map((f) => ({ url: f.url, audio: f.audio ?? null }))),
    fileName({ platform: v.platform, platform_id: v.platform_id, handle: /^[\w.-]{1,30}$/.test(handle) ? handle : undefined, caption: found.title }, q ? `${q}p` : '') + '.mp4', handle, win.location.href);
  return 'started';
}

/** One look at the page: 'none' while it has no file yet (still loading, or the site is asking you something). */
export function grab(win: W, token: string, wanted: number | null, creator = false): 'none' | 'busy' | 'started' {
  const app = win.VLApp, v = pageVideo(win.location.href), link = parseVideoLink(win.location.href);
  if (!app) return 'none';
  if (win.__vlBusy) return 'busy';
  const other = link && link.platform !== 'tiktok' && link.platform !== 'instagram' && link.platform !== 'youtube';
  if (other && !creator) return grabOther(win, app, token, wanted, link);
  if (other) {
    const c = pageCreator(win.document, link);
    if (c) app.creator(token, c.url, c.name);
    return c ? 'started' : 'none';
  }
  if (!v) return 'none';
  const items = embeddedVideoData(win.document, v.platform).flatMap((d) => (v.platform === 'tiktok' ? parseTikTokItemList(d) : parseInstagramFeed(d)));
  const item = items.find((i) => i.files?.length && (i.platform_id === v.id || i.url.includes(`/${v.id}`)));
  if (creator) {
    const c = item?.handle ? parseAccountLink(`https://www.${v.platform}.com/${v.platform === 'tiktok' ? '@' : ''}${item.handle}`) : null;
    if (c) app.creator(token, c.url, '');
    return c ? 'started' : 'none';
  }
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
