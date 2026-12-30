import type { Platform } from '../../../supabase/functions/_shared/links';

/**
 * 0.19.0: the file and the creator of the one video a page is about, from the data the page itself carries.
 * Facebook, Pinterest, RedNote and Douyin pages also hold other people's videos, so only an entry with this video's own id counts.
 */
export interface SiteVideo { files: { url: string; w: number; h: number }[]; creator: { url: string; name: string } | null; title: string }

type Obj = Record<string, unknown>;
const obj = (x: unknown): Obj | null => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Obj) : null);
const str = (x: unknown) => (typeof x === 'string' ? x : '');
const num = (x: unknown) => (typeof x === 'number' && x > 0 ? x : 0);

/** Every object inside a page's data, the page's own order. */
function* objects(x: unknown, left = { n: 200_000 }): Generator<Obj> {
  if (!x || typeof x !== 'object' || left.n-- <= 0) return;
  if (!Array.isArray(x)) yield x as Obj;
  for (const v of Object.values(x)) yield* objects(v, left);
}
function* data(doc: Document, has: RegExp): Generator<Obj> {
  for (const s of doc.querySelectorAll('script:not([src])')) {
    const t = s.textContent ?? '';
    if (!has.test(t)) continue;
    // Others are scripts: window.NAME={…} (RedNote's with undefined where JSON has null) or window.NAME("…", {…})
    const json = t.trimStart().startsWith('{') ? t : t.replace(/^\s*window\.\w+\s*=\s*/, '').replace(/^\s*window\.\w+\("[^"]*",\s*/, '').replace(/([:[,])(?:undefined|new (?:Set|Map)\(\[\]\))(?=[,}\]])/g, '$1null').replace(/\)?;?\s*$/, '');
    let d: unknown; try { d = JSON.parse(json); } catch { continue; }
    yield* objects(d);
  }
}

export function siteVideo(doc: Document, platform: Platform, id: string): SiteVideo | null {
  const out: SiteVideo = { files: [], creator: null, title: '' };
  const add = (url: unknown, w = 0, h = 0) => { const u = str(url).replace(/^http:/, 'https:'); if (u.startsWith('https://') && !out.files.some((f) => f.url === u)) out.files.push({ url: u, w, h }); };
  if (platform === 'facebook') {
    for (const o of data(doc, /browser_native_|video_owner/)) {
      // These two hold picture and sound together; the page's other files are picture only
      if (o.id === id && ('browser_native_hd_url' in o || 'browser_native_sd_url' in o)) { add(o.browser_native_hd_url, 0, 720); add(o.browser_native_sd_url, 0, 360); }
      const owner = obj(o.video_owner);
      if (owner && obj(o.playback_video)?.id === id && str(owner.url)) out.creator ??= { url: str(owner.url), name: str(owner.name) };
    }
  } else if (platform === 'pinterest') {
    // Which of these a page has differs from visit to visit
    const list = (x: unknown) => { for (const p of objects(x)) for (const f of Object.values(obj(p.video_list ?? p.videoList) ?? {}).map(obj)) if (f && /\.mp4(\?|$)/.test(str(f.url))) add(f.url, num(f.width), num(f.height)); };
    const by = (user: string, name: unknown) => { if (/^[\w-]{2,40}$/.test(user)) out.creator ??= { url: `https://www.pinterest.com/${user}/`, name: str(name) }; };
    for (const o of data(doc, new RegExp(id))) {
      if (o.id === id && obj(o.pinner)) { by(str(obj(o.pinner)!.username), obj(o.pinner)!.full_name); out.title ||= str(o.title); list(o); }
      const pin = obj(obj(o.v3GetPinQueryv2)?.data);
      if (pin && !(typeof pin.entityId === 'string' && pin.entityId !== id)) { out.title ||= str(pin.title); list(pin.videos); list(pin.storyPinData); }
      if (JSON.stringify(o.mainEntityOfPage ?? o['@id'] ?? '').includes(`/pin/${id}`)) by(str(obj(o.author)?.url).match(/pinterest\.[a-z.]+\/([\w-]+)\/?$/)?.[1] ?? '', obj(o.author)?.name);
    }
  } else if (platform === 'xiaohongshu') {
    for (const note of data(doc, /masterUrl/)) {
      const stream = obj(obj(obj(note.video)?.media)?.stream), who = obj(note.user);
      if (note.noteId !== id || !stream) continue;
      if (/^[\da-f]{24}$/.test(str(who?.userId))) out.creator ??= { url: `https://www.xiaohongshu.com/user/profile/${str(who!.userId)}`, name: str(who!.nickname ?? who!.nickName) };
      out.title ||= str(note.title);
      for (const f of (Array.isArray(stream.h264) ? stream.h264 : []).map(obj)) if (f) add(f.masterUrl, num(f.width), num(f.height));
    }
  } else if (platform === 'douyin') {
    // Its phone page (m.douyin.com). The computer page also plays clips that are not the video
    for (const o of data(doc, /_ROUTER_DATA/)) {
      if (o.aweme_id !== id) continue;
      const who = obj(o.author), play = obj(obj(o.video)?.play_addr);
      if (/^[\w-]{20,120}$/.test(str(who?.sec_uid))) out.creator ??= { url: `https://www.douyin.com/user/${str(who!.sec_uid)}`, name: str(who!.nickname) };
      out.title ||= str(o.desc);
      for (const u of Array.isArray(play?.url_list) ? play!.url_list : []) add(u);
    }
  } else return null;
  return out.files.length || out.creator ? out : null;
}

/** Where each site keeps its videos. A file from anywhere else on the page is an advert or decoration, never the video. */
const FILES_AT: Partial<Record<Platform, RegExp>> = {
  kuaishou: /(^|\.)(kwai\.net|kwaicdn\.com|kwimgs\.com|yximgs\.com|kwai-cdn\.com|gifshow\.com|kuaishou\.com)$/,
  bilibili: /(^|\.)(bilivideo\.(com|cn)|akamaized\.net)$/, weibo: /(^|\.)weibocdn\.com$/, x: /^video\.twimg\.com$/, snapchat: /(^|\.)sc-cdn\.net$/,
  likee: /(^|\.)(like\.video|likeevideo\.com|likee\.video|bigo\.sg)$/,
};
export function isSiteFile(platform: Platform, address: string): boolean {
  try { return !!FILES_AT[platform]?.test(new URL(address).hostname); } catch { return false; }
}
