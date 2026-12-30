// Reads a video link from whatever a phone shares: a bare link, or text with a link in it.
// No imports, so it runs in Deno and in Node tests.

export type Platform = 'youtube' | 'tiktok' | 'instagram' | 'douyin' | 'kuaishou' | 'xiaohongshu' | 'bilibili' | 'weibo' | 'facebook' | 'x' | 'pinterest' | 'snapchat' | 'likee';
export interface VideoLink { platform: Platform; platform_id: string; format: 'short' | 'long'; url: string; guessedFormat: boolean }

const YT_ID = /^[A-Za-z0-9_-]{11}$/;
const TT_ID = /^\d{15,25}$/;
const IG_CODE = /^[A-Za-z0-9_-]{5,40}$/;

/**
 * 0.19.0: the other apps' sites. `hosts` are their own addresses (also under www. and m.), `short` the ones that only
 * redirect to a video (an address, or an address with the start of its path). `video` reads the video's id and its one
 * canonical address, `account` a creator's profile.
 */
interface Site {
  platform: Platform; label: string; hosts: string[]; short: (string | RegExp)[];
  video(h: string, path: string, q: URLSearchParams): { id: string; url: string; long?: boolean } | null;
  account(h: string, path: string, q: URLSearchParams): { handle: string; url: string } | null;
}
const first = (path: string, ...res: RegExp[]) => { for (const x of res) { const m = path.match(x); if (m) return m[1]!; } return null; };
const at = (id: string | null, url: (id: string) => string, long = false) => (id ? { id, url: url(id), ...(long ? { long } : {}) } : null);
const who = (handle: string | null | undefined, url: (h: string) => string) => (handle ? { handle, url: url(handle) } : null);
const SITES: Site[] = [
  { platform: 'douyin', label: 'Douyin', hosts: ['douyin.com', 'iesdouyin.com'], short: ['v.douyin.com'],
    video: (_h, p, q) => at(first(p, /^\/(?:share\/)?video\/(\d{15,25})/) ?? q.get('modal_id')?.match(/^\d{15,25}$/)?.[0] ?? null, (id) => `https://www.douyin.com/video/${id}`),
    account: (_h, p) => who(first(p, /^\/(?:share\/)?user\/([\w-]{10,100})\/?$/), (x) => `https://www.douyin.com/user/${x}`) },
  { platform: 'kuaishou', label: 'Kuaishou', hosts: ['kuaishou.com', 'gifshow.com', 'chenzhongtech.com', 'v.m.chenzhongtech.com', 'kwai.com'],
    short: ['v.kuaishou.com', /^kuaishou\.com\/f\//, 's.kw.ai', 'kw.ai', 'kwai-video.com', 's.kwai.app'],
    video: (h, p) => (h === 'kwai.com'
      ? (([, u, id]) => (id ? { id, url: `https://www.kwai.com/@${u}/video/${id}` } : null))(p.match(/^\/@([\w.-]{1,60})\/video\/(\d{8,25})/) ?? [])
      : at(first(p, /^\/(?:short-video|fw\/photo|fw\/long-video)\/(\w{8,40})/), (id) => `https://www.kuaishou.com/short-video/${id}`)),
    account: (h, p) => (h === 'kwai.com' ? who(first(p, /^\/@([\w.-]{1,60})\/?$/), (x) => `https://www.kwai.com/@${x}`)
      : who(first(p, /^\/(?:profile|fw\/user)\/(\w{5,40})\/?$/), (x) => `https://www.kuaishou.com/profile/${x}`)) },
  { platform: 'xiaohongshu', label: 'RedNote', hosts: ['xiaohongshu.com', 'rednote.com'], short: ['xhslink.com'],
    // The page opens only with the token its share link carries
    video: (_h, p, q) => at(first(p, /^\/(?:explore|discovery\/item|user\/profile\/[0-9a-f]{24})\/([0-9a-f]{24})/), (id) => {
      const token = q.get('xsec_token');
      return `https://www.xiaohongshu.com/explore/${id}${token && /^[\w=-]{10,100}$/.test(token) ? `?xsec_token=${encodeURIComponent(token)}&xsec_source=${/^\w{1,20}$/.test(q.get('xsec_source') ?? '') ? q.get('xsec_source') : 'app_share'}` : ''}`;
    }),
    account: (_h, p) => who(first(p, /^\/user\/profile\/([0-9a-f]{24})\/?$/), (x) => `https://www.xiaohongshu.com/user/profile/${x}`) },
  { platform: 'bilibili', label: 'Bilibili', hosts: ['bilibili.com', 'space.bilibili.com', 'bilibili.tv'], short: ['b23.tv', 'bili.im'],
    video: (h, p) => (h === 'bilibili.tv' ? at(first(p, /^\/(?:[a-z]{2}\/)?video\/(\d{8,20})/), (id) => `https://www.bilibili.tv/en/video/${id}`, true)
      : at(first(p, /^\/(?:s\/)?video\/(BV[A-Za-z0-9]{10}|av\d{4,15})(?:\/|$)/), (id) => `https://www.bilibili.com/video/${id}/`, true)),
    account: (h, p) => (h === 'space.bilibili.com' ? who(first(p, /^\/(\d{1,20})(?:\/|$)/), (x) => `https://space.bilibili.com/${x}`)
      : h === 'bilibili.com' ? who(first(p, /^\/space\/(\d{1,20})(?:\/|$)/), (x) => `https://space.bilibili.com/${x}`)
        : who(first(p, /^\/(?:[a-z]{2}\/)?space\/(\d{1,20})(?:\/|$)/), (x) => `https://www.bilibili.tv/en/space/${x}`)) },
  { platform: 'weibo', label: 'Weibo', hosts: ['weibo.com', 'weibo.cn', 'video.weibo.com'], short: ['t.cn'],
    video: (_h, p, q) => {
      const show = first(p, /^\/tv\/show\/(\d{4}:\d{10,20})/) ?? q.get('fid')?.match(/^\d{4}:\d{10,20}$/)?.[0];
      if (show) return { id: show.replace(':', '_'), url: `https://weibo.com/tv/show/${show}` };
      return at(first(p, /^\/(?:detail|status)\/(\w{8,20})/) ?? (/^\/\d{5,12}\/\w{8,20}\/?$/.test(p) ? p.split('/')[2]! : null), (id) => (/^\/\d/.test(p) ? `https://weibo.com/${p.split('/')[1]}/${id}` : `https://m.weibo.cn/detail/${id}`));
    },
    account: (_h, p) => who(first(p, /^\/(?:u\/)?(\d{5,12})\/?$/), (x) => `https://weibo.com/u/${x}`) },
  { platform: 'facebook', label: 'Facebook', hosts: ['facebook.com', 'web.facebook.com', 'fb.com'], short: ['fb.watch', /^facebook\.com\/share\//],
    video: (_h, p, q) => {
      const reel = first(p, /^\/(?:reel|[\w.-]{1,80}\/reels?)\/(\d{8,25})/);
      if (reel) return { id: reel, url: `https://www.facebook.com/reel/${reel}` };
      return at(first(p, /^\/[\w.-]{1,80}\/videos\/(?:[^/]+\/)?(\d{8,25})/) ?? (/^\/(?:watch|video\.php)/.test(p) ? q.get('v')?.match(/^\d{8,25}$/)?.[0] ?? null : null), (id) => `https://www.facebook.com/watch/?v=${id}`);
    },
    account: (_h, p, q) => (p === '/profile.php' ? who(q.get('id')?.match(/^\d{5,25}$/)?.[0], (x) => `https://www.facebook.com/profile.php?id=${x}`)
      : who(first(p, /^\/([A-Za-z0-9.]{5,60})(?:\/(?:reels|videos))?\/?$/)?.match(/^(?!(?:watch|groups|events|marketplace|gaming|share|login|pages|stories|photo|reels?|help|video\.php)$).*$/i)?.[0].toLowerCase(), (x) => `https://www.facebook.com/${x}`)) },
  { platform: 'x', label: 'X', hosts: ['x.com', 'twitter.com', 'mobile.twitter.com'], short: ['t.co'],
    video: (_h, p) => (([, u, id]) => (id ? { id, url: `https://x.com/${u}/status/${id}` } : null))(p.match(/^\/(\w{1,15}|i\/web|i)\/status\/(\d{8,25})/) ?? []),
    account: (_h, p) => who(first(p, /^\/(?!(?:home|explore|search|i|settings|messages|notifications|intent|share|login|hashtag)(?:\/|$))(\w{1,15})(?:\/media)?\/?$/i)?.toLowerCase(), (x) => `https://x.com/${x}`) },
  { platform: 'pinterest', label: 'Pinterest', hosts: ['pinterest.com'], short: ['pin.it'],
    video: (_h, p) => at(first(p, /^\/pin\/(?:[^/]*--)?(\d{8,25})(?:\/|$)/), (id) => `https://www.pinterest.com/pin/${id}/`),
    account: (_h, p) => who(first(p, /^\/(?!(?:pin|search|ideas|today|settings|business|login|about|topics|videos|shopping)(?:\/|$))(\w{3,30})(?:\/_(?:created|saved))?\/?$/i)?.toLowerCase(), (x) => `https://www.pinterest.com/${x}/`) },
  { platform: 'snapchat', label: 'Snapchat', hosts: ['snapchat.com', 'story.snapchat.com'], short: ['t.snapchat.com', /^snapchat\.com\/t\//],
    video: (_h, p) => at(first(p, /^\/(?:@[\w.-]{1,40}\/)?spotlight\/([\w-]{20,100})/), (id) => { const u = p.match(/^\/(@[\w.-]{1,40})\//)?.[1]; return `https://www.snapchat.com/${u ? `${u}/` : ''}spotlight/${id}`; }),
    account: (_h, p) => who(first(p, /^\/(?:add\/|@)([\w.-]{3,30})\/?$/)?.toLowerCase(), (x) => `https://www.snapchat.com/@${x}`) },
  { platform: 'likee', label: 'Likee', hosts: ['likee.video', 'likee.com', 'mobile.likee.video'], short: ['l.likee.video', /^likee\.video\/v\//],
    video: (_h, p) => (([, u, id]) => (id ? { id, url: `https://likee.video/@${u}/video/${id}` } : null))(p.match(/^\/@([\w.-]{1,60})\/video\/(\d{8,25})/) ?? []),
    account: (_h, p) => who(first(p, /^\/@([\w.-]{1,60})\/?$/), (x) => `https://likee.video/@${x}`) },
];
/** How each site is called on screen. */
export const PLATFORM_LABELS: Record<Platform, string> = { youtube: 'YouTube', tiktok: 'TikTok', instagram: 'Instagram', ...Object.fromEntries(SITES.map((s) => [s.platform, s.label])) } as Record<Platform, string>;
/** pinterest.co.uk, de.pinterest.com: one site */
const siteHost = (h: string) => (/^(?:[a-z]{2}\.)?pinterest\.(?:com|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/.test(h) ? 'pinterest.com' : h);
const siteOf = (h: string) => SITES.find((s) => s.hosts.includes(siteHost(h)));
const shortSite = (h: string, path: string) => SITES.find((s) => s.short.some((x) => (typeof x === 'string' ? x === h : x.test(h + path))));
/** Every address a video link may have, for finding links typed without https:// */
const BARE = [...new Set(['youtube.com', 'youtu.be', 'tiktok.com', 'instagram.com', ...SITES.flatMap((s) => [...s.hosts, ...s.short.filter((x): x is string => typeof x === 'string')])])].sort((a, b) => b.length - a.length).map((h) => h.replace(/\./g, '\\.')).join('|');
/** A link ends where Chinese text or its punctuation begins: shared text often has no space after it. */
const END = '[^\\s<>"\'`\\u3000-\\u303f\\u4e00-\\u9fff\\uff00-\\uffef]+';

/** First link to a site the library knows in a piece of shared text, else its first http(s) link. */
export function findLink(text: string | null | undefined): string | null {
  if (!text) return null;
  const all = [...text.matchAll(new RegExp(`https?://${END}`, 'gi'))];
  const m = all.find((x) => allowedHost(x[0])) ?? all[0] ?? text.match(new RegExp(`(?<![\\w.@-])(?:www\\.|m\\.|vm\\.|vt\\.)?(?:${BARE})/${END}`, 'i'));
  if (!m) return null;
  const raw = m[0].replace(/[),.;!?]+$/, '');
  return /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
}

function host(u: URL) { return u.hostname.toLowerCase().replace(/^(www|m|mobile)\./, ''); }

/** Links that only redirect to the real video page: TikTok's share links, Instagram's /share/ links and the other apps' own. */
export function isShortLink(link: string): boolean {
  let u: URL; try { u = new URL(link); } catch { return false; }
  const h = host(u);
  return h === 'vm.tiktok.com' || h === 'vt.tiktok.com' || (h === 'tiktok.com' && /^\/t\/[A-Za-z0-9]+/.test(u.pathname))
    || (h === 'instagram.com' && /^\/share\//.test(u.pathname)) || !!shortSite(h, u.pathname);
}

/** Hosts a short link may redirect through. Anything else is refused. */
export function allowedHost(link: string): boolean {
  let u: URL; try { u = new URL(link); } catch { return false; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
  const h = host(u);
  return ['youtube.com', 'youtu.be', 'tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com', 'instagram.com'].includes(h) || !!siteOf(h) || !!shortSite(h, u.pathname);
}

/** Turns a video page link into the library's form, with tracking parts (?si=, ?igsh=, ?_t=) removed. */
export function parseVideoLink(link: string | null | undefined): VideoLink | null {
  if (!link) return null;
  let u: URL; try { u = new URL(link.trim()); } catch { return null; }
  if (!allowedHost(u.toString())) return null;
  const h = host(u);
  const parts = u.pathname.split('/').filter(Boolean);
  if (h === 'youtu.be') {
    const id = parts[0];
    return id && YT_ID.test(id) ? { platform: 'youtube', platform_id: id, format: 'long', url: `https://www.youtube.com/watch?v=${id}`, guessedFormat: true } : null;
  }
  if (h === 'youtube.com') {
    if (parts[0] === 'watch') {
      const id = u.searchParams.get('v');
      return id && YT_ID.test(id) ? { platform: 'youtube', platform_id: id, format: 'long', url: `https://www.youtube.com/watch?v=${id}`, guessedFormat: true } : null;
    }
    if ((parts[0] === 'shorts' || parts[0] === 'live' || parts[0] === 'embed') && parts[1] && YT_ID.test(parts[1])) {
      const short = parts[0] === 'shorts';
      return { platform: 'youtube', platform_id: parts[1], format: short ? 'short' : 'long',
        url: short ? `https://www.youtube.com/shorts/${parts[1]}` : `https://www.youtube.com/watch?v=${parts[1]}`, guessedFormat: !short };
    }
    return null;
  }
  if (h === 'tiktok.com') {
    // /@user/video/123 or /embed/v2/123 ; photo posts are not videos
    const vi = parts.indexOf('video');
    const id = vi >= 0 ? parts[vi + 1] : parts[0] === 'embed' ? parts[parts.length - 1] : undefined;
    if (!id || !TT_ID.test(id)) return null;
    const user = parts[0]?.startsWith('@') && /^@[A-Za-z0-9._]{1,40}$/.test(parts[0]) ? parts[0] : null;
    return { platform: 'tiktok', platform_id: id, format: 'short',
      url: user ? `https://www.tiktok.com/${user}/video/${id}` : `https://www.tiktok.com${u.pathname.replace(/\/+$/, '')}`, guessedFormat: false };
  }
  if (h === 'instagram.com') {
    // /reel/CODE, /reels/CODE, /p/CODE, /tv/CODE, also /username/reel/CODE
    const i = parts.findIndex((p) => ['reel', 'reels', 'p', 'tv'].includes(p));
    const code = i >= 0 ? parts[i + 1] : undefined;
    if (!code || !IG_CODE.test(code)) return null;
    const kind = parts[i] === 'p' ? 'p' : 'reel';
    return { platform: 'instagram', platform_id: code, format: 'short', url: `https://www.instagram.com/${kind}/${code}/`, guessedFormat: false };
  }
  const site = siteOf(h), v = site?.video(siteHost(h), u.pathname, u.searchParams);
  if (site && v) return { platform: site.platform, platform_id: v.id, format: v.long ? 'long' : 'short', url: v.url, guessedFormat: !!v.long };
  return null;
}

/** How long a short link may take to open, in total over every redirect, before the save gives up on it. */
export const SHORT_LINK_BUDGET_MS = 5000;

/**
 * Follows a short link's redirects (at most 5, only through allowed hosts) to the real video page.
 * The whole walk has one time limit (default 5 s), so a slow TikTok never holds a save for long.
 */
export async function resolveShortLink(link: string, f: typeof fetch = fetch, budgetMs = SHORT_LINK_BUDGET_MS): Promise<string | null> {
  const deadline = Date.now() + budgetMs;
  const walk = async (): Promise<string | null> => {
    let current = link;
    for (let hop = 0; hop < 5; hop++) {
      if (!allowedHost(current)) return null;
      if (!isShortLink(current)) return current;
      const left = deadline - Date.now();
      if (left <= 0) return null;
      const res = await f(current, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(left) }).catch(() => null);
      if (!res) return null;
      const next = res.headers.get('location');
      try { await res.body?.cancel(); } catch { /* ignore */ }
      if (!next || res.status < 300 || res.status >= 400) return null;
      current = new URL(next, current).toString();
    }
    return null;
  };
  // A fetch that ignores its abort signal still can't hold the save past the deadline
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cap = new Promise<null>((r) => { timer = setTimeout(() => r(null), Math.max(0, budgetMs)); });
  try { return await Promise.race([walk(), cap]); } finally { clearTimeout(timer); }
}

export type ReadLinkResult =
  | { ok: true; link: VideoLink }
  | { ok: false; reason: 'no_link' | 'not_video' | 'short_unresolved'; found?: string };

/** Like readSharedLink, but says why nothing was read, so the save screen can show a clear reason. */
export async function readSharedLinkDetailed(input: { url?: unknown; text?: unknown; title?: unknown }, f: typeof fetch = fetch, budgetMs = SHORT_LINK_BUDGET_MS): Promise<ReadLinkResult> {
  const str = (v: unknown) => (typeof v === 'string' ? v.slice(0, 2000) : '');
  const found = findLink(str(input.url)) ?? findLink(str(input.text)) ?? findLink(str(input.title));
  if (!found) return { ok: false, reason: 'no_link' };
  if (isShortLink(found)) {
    const real = await resolveShortLink(found, f, budgetMs);
    if (!real) return { ok: false, reason: 'short_unresolved', found };
    const link = parseVideoLink(real);
    return link ? { ok: true, link } : { ok: false, reason: 'not_video', found };
  }
  const link = parseVideoLink(found);
  return link ? { ok: true, link } : { ok: false, reason: 'not_video', found };
}

/** Everything a share can contain, down to one saved-video link. */
export async function readSharedLink(input: { url?: unknown; text?: unknown; title?: unknown }, f: typeof fetch = fetch): Promise<VideoLink | null> {
  const r = await readSharedLinkDetailed(input, f);
  return r.ok ? r.link : null;
}

/** The message a person sees when nothing could be read from what they saved. */
export function readLinkError(r: Extract<ReadLinkResult, { ok: false }>): string {
  if (r.reason === 'short_unresolved') {
    const site = linkSite(r.found) ?? 'The site';
    return `${site} didn't open this share link in time. Press Retry, or open the video and copy its full link.`;
  }
  return NO_VIDEO_LINK;
}
export const NO_VIDEO_LINK = 'No video link found in what was shared. Share or copy the link of one video first';
/** The name of the site a link belongs to, short links too. */
export function linkSite(link: string | null | undefined): string | null {
  let u: URL; try { u = new URL(link ?? ''); } catch { return null; }
  const h = host(u);
  return /(^|\.)tiktok\.com$/.test(h) ? 'TikTok' : h === 'instagram.com' ? 'Instagram' : h === 'youtube.com' || h === 'youtu.be' ? 'YouTube' : (shortSite(h, u.pathname) ?? siteOf(h))?.label ?? null;
}

/**
 * Every video link in a pasted block (one per line, or separated by spaces), in order, without duplicates.
 * Short share links are kept as they are; the server opens them. At most `max` links.
 */
export function extractVideoLinks(text: string | null | undefined, max = 50): { links: string[]; truncated: boolean } {
  if (!text) return { links: [], truncated: false };
  const seen = new Set<string>(); const links: string[] = [];
  const re = new RegExp(`(?:https?://|(?<![\\w./@-]))(?:www\\.|m\\.|mobile\\.|vm\\.|vt\\.|[a-z]{2}\\.)?(?:${BARE}|pinterest\\.[a-z.]{2,6})/${END}`, 'gi');
  for (const m of text.slice(0, 200000).matchAll(re)) {
    const raw = m[0].replace(/[),.;!?]+$/, '');
    const link = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    let key: string | null = null;
    if (isShortLink(link)) key = `short:${link.replace(/\/+$/, '').toLowerCase()}`;
    else { const v = parseVideoLink(link); if (v) key = `${v.platform}:${v.platform_id}`; }
    if (!key || seen.has(key)) continue;
    if (links.length >= max) return { links, truncated: true };
    seen.add(key); links.push(link);
  }
  return { links, truncated: false };
}

/** Pulls every video link out of a data download (TikTok or Instagram), JSON or text, without duplicates. */
export function linksFromExport(text: string, limit = 5000): VideoLink[] {
  const seen = new Set<string>(); const out: VideoLink[] = [];
  const re = /https?:\/\/(?:www\.|m\.|vm\.|vt\.)?(?:tiktok(?:v)?\.com|instagram\.com|youtube\.com|youtu\.be)\/[^\s"'<>\\,]+/gi;
  for (const m of text.replace(/\\\//g, '/').matchAll(re)) {
    const raw = m[0];
    const v = parseVideoLink(raw.replace('tiktokv.com', 'tiktok.com'));
    if (!v) continue;
    const k = `${v.platform}:${v.platform_id}`;
    if (seen.has(k)) continue;
    seen.add(k); out.push(v);
    if (out.length >= limit) break;
  }
  return out;
}

// ---------- Creator profile links (Competitors page, the extension's "Track this account") ----------

export interface AccountLink { platform: Platform; handle: string; url: string; platform_account_id?: string }

/** Instagram paths that are pages of the site, not usernames. */
const IG_RESERVED = new Set(['reel', 'reels', 'p', 'tv', 'explore', 'accounts', 'direct', 'stories', 'about', 'legal', 'developer', 'web',
  'challenge', 'emails', 'session', 'graphql', 'api', 'ar', 'tags', 'locations', 'privacy', 'terms', 'help', 'press', 'blog', 'jobs', 'share']);
/** YouTube @names that are app pages. */
const YT_RESERVED = new Set(['feed', 'watch', 'results', 'playlist', 'shorts', 'channel', 'user', 'c', 'gaming', 'premium', 'account']);

/**
 * A creator's profile link in the library's form, or null: youtube.com/@name, /channel/UC…, /user/name (any tab of them),
 * tiktok.com/@name and instagram.com/name. TikTok and Instagram names are lower-cased (neither is case-sensitive),
 * YouTube @names too; a channel ID keeps its case.
 */
export function parseAccountLink(raw: string | null | undefined): AccountLink | null {
  if (!raw) return null;
  let u: URL;
  const t = raw.trim();
  try { u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const h = host(u);
  if (h === 'tiktok.com') {
    const m = u.pathname.match(/^\/@([A-Za-z0-9._]{2,30})\/?$/);
    return m ? { platform: 'tiktok', handle: m[1]!.toLowerCase(), url: `https://www.tiktok.com/@${m[1]!.toLowerCase()}` } : null;
  }
  if (h === 'instagram.com') {
    // Any tab of a profile: /name/, /name/reels/, /name/tagged/ …
    const m = u.pathname.match(/^\/([A-Za-z0-9._]{1,30})(?:\/(?:reels|tagged|saved|featured|guides|posts))?\/?$/);
    if (!m || IG_RESERVED.has(m[1]!.toLowerCase())) return null;
    return { platform: 'instagram', handle: m[1]!.toLowerCase(), url: `https://www.instagram.com/${m[1]!.toLowerCase()}/` };
  }
  if (h === 'youtube.com') {
    const ch = u.pathname.match(/^\/channel\/(UC[A-Za-z0-9_-]{22})(\/[a-z]*)?\/?$/);
    if (ch) return { platform: 'youtube', handle: ch[1]!, platform_account_id: ch[1]!, url: `https://www.youtube.com/channel/${ch[1]}` };
    const at = u.pathname.match(/^\/@([A-Za-z0-9._-]{3,30})(\/[a-z]*)?\/?$/);
    if (at && !YT_RESERVED.has(at[1]!.toLowerCase())) return { platform: 'youtube', handle: `@${at[1]!.toLowerCase()}`, url: `https://www.youtube.com/@${at[1]!.toLowerCase()}` };
    const user = u.pathname.match(/^\/user\/([A-Za-z0-9]{1,40})(\/[a-z]*)?\/?$/);
    if (user) return { platform: 'youtube', handle: `user:${user[1]}`, url: `https://www.youtube.com/user/${user[1]}` };
    return null;
  }
  const site = siteOf(h), a = site?.account(siteHost(h), u.pathname, u.searchParams);
  if (site && a) return { platform: site.platform, handle: a.handle, url: a.url };
  return null;
}

/** The creator a video's own address names (TikTok, X, Kwai, Snapchat, Likee, Weibo), or null: the address has only the video. */
export function creatorOfVideo(link: string | null | undefined): AccountLink | null {
  const v = parseVideoLink(link); if (!v) return null;
  const u = new URL(v.url), p = u.pathname.split('/')[1] ?? '';
  // Snapchat puts its own name there for everyone's Spotlight videos
  if (p === '@snapchat') return null;
  return ['tiktok', 'x', 'snapchat', 'likee', 'weibo'].includes(v.platform) || u.hostname === 'www.kwai.com' ? parseAccountLink(`${u.origin}/${p}`) : null;
}

export type ReadCreatorResult = { ok: true; account: AccountLink } | { ok: false; reason: 'no_link' | 'not_video' | 'short_unresolved' | 'no_creator'; found?: string; link?: VideoLink };
/** The creator behind a shared link: a profile link, or a video whose address (or public embed answer, `ask`) names them. */
export async function readSharedCreator(input: { url?: unknown; text?: unknown }, ask: (v: VideoLink) => Promise<string | null>, f: typeof fetch = fetch): Promise<ReadCreatorResult> {
  const str = (v: unknown) => (typeof v === 'string' ? v.slice(0, 2000) : '');
  const found = findLink(str(input.url)) ?? findLink(str(input.text));
  if (!found) return { ok: false, reason: 'no_link' };
  const real = isShortLink(found) ? await resolveShortLink(found, f) : found;
  if (!real) return { ok: false, reason: 'short_unresolved', found };
  const link = parseVideoLink(real);
  const account = link ? creatorOfVideo(real) ?? parseAccountLink(await ask(link).catch(() => null)) : parseAccountLink(real);
  if (account) return { ok: true, account };
  return link ? { ok: false, reason: 'no_creator', found, link } : { ok: false, reason: 'not_video', found };
}
