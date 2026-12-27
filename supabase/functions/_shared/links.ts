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

/** Follows a short link's redirects (at most 5, only through allowed hosts) to the real video page. */
export async function resolveShortLink(link: string, f: typeof fetch = fetch): Promise<string | null> {
  let current = link;
  for (let hop = 0; hop < 5; hop++) {
    if (!allowedHost(current)) return null;
    if (!isShortLink(current)) return current;
    const res = await f(current, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(6000) }).catch(() => null);
    if (!res) return null;
    const next = res.headers.get('location');
    try { await res.body?.cancel(); } catch { /* ignore */ }
    if (!next || res.status < 300 || res.status >= 400) return null;
    current = new URL(next, current).toString();
  }
  return null;
}

/** Everything a share can contain, down to one saved-video link. */
export async function readSharedLink(input: { url?: unknown; text?: unknown; title?: unknown }, f: typeof fetch = fetch): Promise<VideoLink | null> {
  const str = (v: unknown) => (typeof v === 'string' ? v.slice(0, 2000) : '');
  const link = findLink(str(input.url)) ?? findLink(str(input.text)) ?? findLink(str(input.title));
  if (!link) return null;
  const real = isShortLink(link) ? await resolveShortLink(link, f) : link;
  return parseVideoLink(real);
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
