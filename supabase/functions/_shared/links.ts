// Reads a video link from whatever a phone shares: a bare link, or text with a link in it.
// No imports, so it runs in Deno and in Node tests.

export type Platform = 'youtube' | 'tiktok' | 'instagram';
export interface VideoLink { platform: Platform; platform_id: string; format: 'short' | 'long'; url: string; guessedFormat: boolean }

const YT_ID = /^[A-Za-z0-9_-]{11}$/;
const TT_ID = /^\d{15,25}$/;
const IG_CODE = /^[A-Za-z0-9_-]{5,40}$/;

/** First http(s) link in a piece of shared text ("Check this out! https://vm.tiktok.com/ZM123/"). */
export function findLink(text: string | null | undefined): string | null {
  if (!text) return null;
  const m = text.match(/https?:\/\/[^\s<>"'`]+/i) ?? text.match(/\b(?:www\.|m\.|vm\.|vt\.)?(?:youtube\.com|youtu\.be|tiktok\.com|instagram\.com)\/[^\s<>"'`]+/i);
  if (!m) return null;
  const raw = m[0].replace(/[),.;!?]+$/, '');
  return /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
}

function host(u: URL) { return u.hostname.toLowerCase().replace(/^(www|m|mobile)\./, ''); }

/** Links that only redirect to the real video page: TikTok's share links and Instagram's /share/ links. */
export function isShortLink(link: string): boolean {
  let u: URL; try { u = new URL(link); } catch { return false; }
  const h = host(u);
  return h === 'vm.tiktok.com' || h === 'vt.tiktok.com' || (h === 'tiktok.com' && /^\/t\/[A-Za-z0-9]+/.test(u.pathname))
    || (h === 'instagram.com' && /^\/share\//.test(u.pathname));
}

/** Hosts a short link may redirect through. Anything else is refused. */
export function allowedHost(link: string): boolean {
  let u: URL; try { u = new URL(link); } catch { return false; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
  const h = host(u);
  return ['youtube.com', 'youtu.be', 'tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com', 'instagram.com'].includes(h);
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
    const site = r.found && /instagram/i.test(r.found) ? 'Instagram' : 'TikTok';
    return `${site} didn't open this share link in time. Press Retry, or open the video and copy its full link.`;
  }
  return 'No TikTok, Instagram or YouTube video link found in what was shared';
}

/**
 * Every video link in a pasted block (one per line, or separated by spaces), in order, without duplicates.
 * Short share links are kept as they are; the server opens them. At most `max` links.
 */
export function extractVideoLinks(text: string | null | undefined, max = 50): { links: string[]; truncated: boolean } {
  if (!text) return { links: [], truncated: false };
  const seen = new Set<string>(); const links: string[] = [];
  const re = /(?:https?:\/\/|\b)(?:www\.|m\.|mobile\.|vm\.|vt\.)?(?:youtube\.com|youtu\.be|tiktok\.com|instagram\.com)\/[^\s<>"'`]+/gi;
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
  return null;
}
