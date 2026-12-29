// 0.9.0 creator stats and sorting. Everything here reads what a page already shows or already loaded (its DOM, its
// embedded JSON, or JSON the page itself fetched while the person scrolled), or what an official API answered. Nothing
// here fetches anything. Pure functions (the DOM readers only query the document they are given), so all are testable.
import { PLATFORM_LABELS } from '../../../supabase/functions/_shared/links';
import { hasNumbers, type Platform } from './types';
import { get, jsonScript } from './readers/common';
import { instagramFiles, tiktokFiles, type VideoFile } from './video-files';

export type StatKey = 'views' | 'likes' | 'comments' | 'shares' | 'saves';
export type SortKey = StatKey | 'engagement' | 'date';
export type SortDir = 'desc' | 'asc';
export type StatsSource = 'youtube_api' | 'instagram_api' | 'tiktok_page' | 'instagram_page';

/** One video a creator's page has loaded (from a grid tile, or from the page's own feed JSON). Unknown counts are null, never 0. */
export interface FeedItem {
  platform: 'tiktok' | 'instagram';
  platform_id: string;
  /** The author's handle, lower case, when the item says (feed JSON); grid tiles take it from the link. */
  handle?: string;
  url: string;
  caption?: string;
  published_at?: string;
  thumbnail_url?: string;
  views: number | null; likes: number | null; comments: number | null; shares: number | null; saves: number | null;
  /** Length in seconds, when the page's own list says. */
  seconds?: number;
  /** The video files the page's own player uses, by quality (for Download; never sent to the library). */
  files?: VideoFile[];
  /** Pinned to the top of the profile (kept out of baselines; still listed). */
  pinned?: boolean;
  /** Where its numbers came from: a grid tile only shows views; the page's feed JSON has the rest. */
  from: 'tile' | 'feed';
}

/** A creator's account totals. Unknown is null with the reason left to `statReason`. */
export interface CreatorStats {
  platform: 'tiktok' | 'instagram' | 'youtube';
  handle: string;
  name?: string;
  verified?: boolean;
  private?: boolean;
  followers: number | null;
  following: number | null;
  total_likes: number | null;
  /** Videos (TikTok, YouTube) or posts (Instagram counts photos too). */
  video_count: number | null;
  total_views: number | null;
  source: StatsSource;
}

// ---------- numbers ----------

const SUFFIX: Record<string, number> = { k: 1e3, m: 1e6, b: 1e9, t: 1e12 };

/**
 * The first count in a piece of text, as platforms show counts: "12,345", "4.2m", "1.2M views", "266m followers",
 * "32,325 posts", "1 234" (a thin space between thousands), "4,2M" (a decimal comma before a suffix). Null when there is
 * no count; never guesses 0.
 */
export function parseCompactCount(text: string | null | undefined): number | null {
  if (text == null) return null;
  const t = String(text).replace(/[\u00a0\u202f\u2009]/g, ' ');
  const m = t.match(/(\d{1,3}(?:[ ,.]\d{3})+|\d+(?:[.,]\d+)?)\s?([kmbt])?(?![a-z])/i);
  if (!m) return null;
  let digits = m[1]!;
  const suffix = m[2]?.toLowerCase();
  if (suffix) {
    // "4,2M" and "4.2M": a decimal mark before a suffix; "1,234K" is rare but read as thousands
    if (/^\d+[.,]\d{1,2}$/.test(digits)) digits = digits.replace(',', '.');
    else digits = digits.replace(/[ ,]/g, '');
    const n = Number(digits) * SUFFIX[suffix]!;
    return Number.isFinite(n) ? Math.round(n) : null;
  }
  // No suffix: separators between groups of three are thousands ("12,345", "1.234.567", "1 234")
  if (/^\d{1,3}(?:[ ,.]\d{3})+$/.test(digits)) return Number(digits.replace(/[ ,.]/g, ''));
  const n = Number(digits.replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n) : null;
}

/** A count from JSON: numbers and digit strings ("12345", how TikTok's statsV2 sends them). Null for anything else. */
export function jsonCount(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v) && v >= 0) return Math.round(v);
  if (typeof v === 'string' && /^\d{1,19}$/.test(v.trim())) return Number(v.trim());
  return null;
}

// ---------- TikTok ----------

/** TikTok's profile JSON (`webapp.user-detail` → userInfo) for this handle; null when it describes someone else (TikTok moves between pages without reloading). */
export function parseTikTokUserInfo(data: unknown, handle: string): CreatorStats | null {
  const info = get(data, ['__DEFAULT_SCOPE__', 'webapp.user-detail', 'userInfo']);
  const user = get(info, ['user']);
  const unique = String(get(user, ['uniqueId']) ?? '').toLowerCase();
  if (!unique || unique !== handle.toLowerCase()) return null;
  const pick = (k: string) => jsonCount(get(info, ['statsV2', k])) ?? jsonCount(get(info, ['stats', k]));
  const name = get(user, ['nickname']);
  return {
    platform: 'tiktok', handle: unique,
    ...(typeof name === 'string' && name.trim() ? { name: name.trim().slice(0, 100) } : {}),
    verified: get(user, ['verified']) === true,
    private: get(user, ['privateAccount']) === true,
    followers: pick('followerCount'), following: pick('followingCount'),
    total_likes: pick('heartCount') ?? pick('heart'), video_count: pick('videoCount'), total_views: null,
    source: 'tiktok_page',
  };
}

/** The handle of a TikTok profile page (tiktok.com/@name), lower case; null on any other page. */
export function tiktokProfileName(url: URL): string | null {
  if (!/(^|\.)tiktok\.com$/.test(url.hostname)) return null;
  const m = url.pathname.match(/^\/@([A-Za-z0-9._]{2,30})\/?$/);
  return m ? m[1]!.toLowerCase() : null;
}

/** A TikTok profile's totals: the page's own JSON first, then the numbers in its header. */
export function readTikTokCreator(doc: Document, url: URL): CreatorStats | null {
  const handle = tiktokProfileName(url);
  if (!handle) return null;
  const fromJson = parseTikTokUserInfo(jsonScript(doc, 'script#__UNIVERSAL_DATA_FOR_REHYDRATION__'), handle);
  const head = (sel: string) => parseCompactCount(doc.querySelector(sel)?.textContent);
  const shownHandle = (doc.querySelector('[data-e2e="user-title"], [data-e2e="user-subtitle"]')?.textContent ?? '').trim().replace(/^@/, '').toLowerCase();
  // The header belongs to this profile only when it names it (or names nobody)
  const headerOk = !shownHandle || shownHandle === handle;
  const followers = headerOk ? head('[data-e2e="followers-count"]') : null;
  const following = headerOk ? head('[data-e2e="following-count"]') : null;
  const likes = headerOk ? head('[data-e2e="likes-count"]') : null;
  if (fromJson) return { ...fromJson, followers: fromJson.followers ?? followers, following: fromJson.following ?? following, total_likes: fromJson.total_likes ?? likes };
  if (followers == null && following == null && likes == null) return null;
  return { platform: 'tiktok', handle, followers, following, total_likes: likes, video_count: null, total_views: null, source: 'tiktok_page' };
}

/** The picture a grid tile shows: an image (TikTok) or a background picture (Instagram). Only https addresses. */
function tileCover(box: Element): string | undefined {
  const img = box.querySelector('img');
  const bg = Array.from(box.querySelectorAll<HTMLElement>('[style*="background-image"]')).map((e) => e.style.backgroundImage.match(/^url\(["']?(https:[^"')]+)["']?\)/)?.[1]).find(Boolean);
  const src = img?.getAttribute('src') || bg || '';
  return /^https:\/\/[^\s"'<>]{1,2040}$/.test(src) ? src : undefined;
}

/** The videos a TikTok profile grid shows now: id, link and the view count on the tile. */
export function readTikTokTiles(doc: Document, handle: string): FeedItem[] {
  const seen = new Set<string>(); const out: FeedItem[] = [];
  const h = handle.toLowerCase();
  for (const a of Array.from(doc.querySelectorAll<HTMLAnchorElement>('a[href*="/video/"]'))) {
    const m = a.getAttribute('href')?.match(/\/@([A-Za-z0-9._]{2,30})\/video\/(\d{8,25})/);
    if (!m || m[1]!.toLowerCase() !== h || seen.has(m[2]!)) continue;
    seen.add(m[2]!);
    const box = a.closest('[data-e2e="user-post-item"]') ?? a;
    const views = parseCompactCount(box.querySelector('[data-e2e="video-views"]')?.textContent);
    const pinned = !!box.querySelector('[data-e2e="video-card-badge"]') && /pinned/i.test(box.querySelector('[data-e2e="video-card-badge"]')?.textContent ?? '');
    const alt = box.querySelector('img')?.getAttribute('alt')?.trim();
    out.push({ platform: 'tiktok', platform_id: m[2]!, handle: h, url: `https://www.tiktok.com/@${h}/video/${m[2]}`,
      ...(alt ? { caption: alt.slice(0, 500) } : {}), ...(tileCover(box) ? { thumbnail_url: tileCover(box)! } : {}), views, likes: null, comments: null, shares: null, saves: null, ...(pinned ? { pinned } : {}), from: 'tile' });
    if (out.length >= 1000) break;
  }
  return out;
}

/** TikTok's own list answers (`/api/post/item_list` and kin), as the page fetched them. */
export function parseTikTokItemList(body: unknown): FeedItem[] {
  const list = [get(body, ['itemList']), get(body, ['item_list']), get(body, ['aweme_list'])].find(Array.isArray) as unknown[] | undefined;
  if (!list) return [];
  return list.flatMap((it) => {
    const id = String(get(it, ['id']) ?? get(it, ['aweme_id']) ?? '');
    if (!/^\d{8,25}$/.test(id)) return [];
    const author = get(it, ['author']);
    const handleRaw = typeof author === 'string' ? author : get(author, ['uniqueId']) ?? get(author, ['unique_id']);
    const handle = typeof handleRaw === 'string' && /^[A-Za-z0-9._]{2,30}$/.test(handleRaw) ? handleRaw.toLowerCase() : undefined;
    const s2 = get(it, ['statsV2']), s1 = get(it, ['stats']) ?? get(it, ['statistics']);
    const pick = (...keys: string[]) => { for (const k of keys) { const v = jsonCount(get(s2, [k])) ?? jsonCount(get(s1, [k])); if (v != null) return v; } return null; };
    const created = jsonCount(get(it, ['createTime']) ?? get(it, ['create_time']));
    const desc = get(it, ['desc']);
    const cover = get(it, ['video', 'cover']) ?? get(it, ['video', 'originCover']);
    return [{
      platform: 'tiktok' as const, platform_id: id, ...(handle ? { handle } : {}),
      url: handle ? `https://www.tiktok.com/@${handle}/video/${id}` : `https://www.tiktok.com/@/video/${id}`,
      ...(typeof desc === 'string' && desc.trim() ? { caption: desc.trim().slice(0, 2000) } : {}),
      ...(created && created > 1e9 && created < 4e9 ? { published_at: new Date(created * 1000).toISOString() } : {}),
      ...(typeof cover === 'string' && /^https:\/\//.test(cover) ? { thumbnail_url: cover } : {}), ...videoLength(get(it, ['video', 'duration'])), ...filesOf(tiktokFiles(get(it, ['video']))),
      views: pick('playCount', 'play_count'), likes: pick('diggCount', 'digg_count'), comments: pick('commentCount', 'comment_count'),
      shares: pick('shareCount', 'share_count'), saves: pick('collectCount', 'collect_count'),
      ...(get(it, ['isPinnedItem']) === true ? { pinned: true } : {}),
      from: 'feed' as const,
    }];
  });
}

// ---------- Instagram ----------

const IG_SKIP = new Set(['reel', 'reels', 'p', 'tv', 'explore', 'accounts', 'direct', 'stories', 'about', 'legal', 'developer', 'web', 'challenge',
  'emails', 'session', 'graphql', 'api', 'ar', 'tags', 'locations', 'privacy', 'terms', 'help', 'press', 'blog', 'jobs', 'share']);

/** The username of an Instagram profile page (instagram.com/name/, /name/reels/, /name/tagged/), lower case; null elsewhere. */
export function instagramProfileName(url: URL): string | null {
  if (!/(^|\.)instagram\.com$/.test(url.hostname)) return null;
  const m = url.pathname.match(/^\/([A-Za-z0-9._]{1,30})(?:\/(?:reels|tagged|saved|featured|guides|posts))?\/?$/);
  if (!m || IG_SKIP.has(m[1]!.toLowerCase())) return null;
  return m[1]!.toLowerCase();
}

/**
 * Posts, followers and following from an Instagram profile header as it reads: "32,325 posts 266m followers 151 following",
 * or the page description "266M Followers, 151 Following, 32K Posts - See Instagram photos…". Missing ones are null.
 */
export function parseInstagramHeader(text: string | null | undefined): { posts: number | null; followers: number | null; following: number | null } {
  const out = { posts: null as number | null, followers: null as number | null, following: null as number | null };
  if (!text) return out;
  const t = westernDigits(text).replace(/[\u00a0\u202f\u2009]/g, ' ');
  // One number (grouped thousands, or a short one with a k/m/b suffix in any case) right before its label. No word
  // boundary is needed after the label: a header's text can run together ("32,326 posts266m followers195 following")
  const re = /(\d{1,3}(?:[,.\s]\d{3})+|\d+(?:[.,]\d+)?)\s?([kmb])?\s*(posts?|followers?|following)/gi;
  for (const m of t.matchAll(re)) {
    const n = parseCompactCount(`${m[1]!.trim()}${m[2] ?? ''}`);
    const label = m[3]!.toLowerCase();
    const key = label.startsWith('post') ? 'posts' : label === 'following' ? 'following' : 'followers';
    if (out[key] == null && n != null) out[key] = n;
  }
  return out;
}

/** Arabic-Indic, Persian and Devanagari digits as 0-9, so "٣٢٬٣٢٦" reads as 32,326. */
export function westernDigits(text: string): string {
  return text
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[\u0966-\u096f]/g, (d) => String(d.charCodeAt(0) - 0x0966))
    .replace(/[\u066b\u066c]/g, (c) => (c === '\u066b' ? '.' : ','));
}

/** An element's text with a space between its pieces, so "<span>32,326</span>posts" doesn't run together. */
function spacedText(root: Element): string {
  const doc = root.ownerDocument;
  const walker = doc.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
  const parts: string[] = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const v = n.nodeValue?.trim();
    if (v) parts.push(v);
  }
  return parts.join(' ');
}

/** True when the page's description (`meta name="description"`) is about this profile, not one Instagram showed before. */
function describesProfile(doc: Document, handle: string, description: string): boolean {
  const og = doc.querySelector('meta[property="og:url"]')?.getAttribute('content') ?? '';
  const h = handle.replace(/\./g, '\\.');
  if (og) return new RegExp(`instagram\\.com/${h}(?:[/?#]|$)`, 'i').test(og);
  return new RegExp(`\\(@${h}\\)`, 'i').test(description);
}

/**
 * An Instagram profile's totals from its header: posts, followers and following, wherever they sit in it (list items,
 * links or plain spans), with the exact follower count from the title Instagram puts on it when there. Anything the
 * header doesn't show comes from the page's description ("267M followers, 196 following, 32K posts – …") when that
 * description is this profile's.
 */
export function readInstagramCreator(doc: Document, url: URL): CreatorStats | null {
  const handle = instagramProfileName(url);
  if (!handle) return null;
  const header = doc.querySelector('main header') ?? doc.querySelector('header');
  // The header must be this profile's: Instagram keeps the old page's header for a moment after moving
  const named = header ? Array.from(header.querySelectorAll('h1, h2, a, span')).some((e) => (e.textContent ?? '').trim().toLowerCase() === handle) : false;
  let counts = named ? parseInstagramHeader(spacedText(header!)) : { posts: null, followers: null, following: null };
  if (named) {
    // "266m followers" carries the exact number in a title attribute ("266,973,206")
    const exact = Array.from(header!.querySelectorAll<HTMLElement>('[title]'))
      .map((e) => ({ e, n: /^[\s\d.,\u00a0\u202f\u066b\u066c\u0660-\u0669\u06f0-\u06f9]+$/.test(e.getAttribute('title') ?? '') ? parseCompactCount(westernDigits(e.getAttribute('title')!)) : null }))
      .find(({ e, n }) => n != null && /follower/i.test(spacedText(e.closest('li, a, button') ?? e.parentElement?.parentElement ?? e)));
    if (exact?.n != null) counts = { ...counts, followers: exact.n };
  }
  if (counts.posts == null || counts.followers == null || counts.following == null) {
    // The page's description fills what the header didn't show, only when it is for this profile
    const description = doc.querySelector('meta[name="description"]')?.getAttribute('content')
      ?? doc.querySelector('meta[property="og:description"]')?.getAttribute('content') ?? '';
    if (description && describesProfile(doc, handle, description)) {
      const meta = parseInstagramHeader(description);
      counts = { posts: counts.posts ?? meta.posts, followers: counts.followers ?? meta.followers, following: counts.following ?? meta.following };
    }
  }
  if (counts.posts == null && counts.followers == null && counts.following == null) return null;
  return { platform: 'instagram', handle, followers: counts.followers, following: counts.following, total_likes: null, video_count: counts.posts, total_views: null, source: 'instagram_page' };
}

const IG_CODE = /^[A-Za-z0-9_-]{5,40}$/;

/** A Reels tile's views: the count after its eye icon. Pointing at a tile adds its likes and comments before that ("457k 10k 74m"). */
function tileViews(a: Element): number | null {
  const counts = Array.from(a.querySelectorAll('*')).filter((e) => !e.children.length && !e.closest('svg') && /^\d[\d.,\s\u00a0\u202f]*[kmb]?$/i.test((e.textContent ?? '').trim()));
  const eye = a.querySelector('svg[aria-label*="view" i]');
  const at = (eye ? counts.find((e) => eye.compareDocumentPosition(e) & 4) : undefined) ?? counts[counts.length - 1];
  return parseCompactCount(at ? at.textContent : a.textContent);
}

/** The cover of one video when the page shows a tile of it (you came from the profile's grid, or it lists more videos). */
export function coverOnPage(doc: Document, platformId: string): string | undefined {
  if (!/^[A-Za-z0-9_-]{5,40}$/.test(platformId)) return undefined;
  for (const a of Array.from(doc.querySelectorAll(`a[href*="/${platformId}"]`))) { const c = tileCover(a); if (c) return c; }
  return undefined;
}

/** The Reels or posts an Instagram profile grid shows now; on the Reels tab each tile shows its views. */
export function readInstagramTiles(doc: Document, handle: string): FeedItem[] {
  const seen = new Set<string>(); const out: FeedItem[] = [];
  const reelsTab = /\/reels\/?$/.test(doc.location?.pathname ?? '');
  for (const a of Array.from(doc.querySelectorAll<HTMLAnchorElement>('main a[href*="/reel/"], main a[href*="/p/"]'))) {
    const m = a.getAttribute('href')?.match(/^\/(?:([A-Za-z0-9._]{1,30})\/)?(reel|p)\/([A-Za-z0-9_-]{5,40})\/?/);
    if (!m || seen.has(m[3]!)) continue;
    if (m[1] && m[1].toLowerCase() !== handle.toLowerCase()) continue;
    seen.add(m[3]!);
    // Reels tab tiles show views (an eye icon and "4.2m"); the posts grid shows no views at all, so those stay null
    const views = m[2] === 'reel' || reelsTab ? tileViews(a) : null;
    out.push({ platform: 'instagram', platform_id: m[3]!, handle: handle.toLowerCase(), url: `https://www.instagram.com/reel/${m[3]}/`,
      ...(tileCover(a) ? { thumbnail_url: tileCover(a)! } : {}), views, likes: null, comments: null, shares: null, saves: null, from: 'tile' });
    if (out.length >= 1000) break;
  }
  return out;
}

/** An Instagram media id's time: the id holds milliseconds since Instagram's epoch in its top bits. */
export function instagramIdTime(pk: string | number | null | undefined): string | undefined {
  try {
    const s = String(pk ?? '').split('_')[0]!;
    if (!/^\d{15,22}$/.test(s)) return undefined;
    const ms = Number((BigInt(s) >> 23n) + 1314220021721n);
    return ms > 1.3e12 && ms < 4e12 ? new Date(ms).toISOString() : undefined;
  } catch { return undefined; }
}

/** Instagram's own feed answers (GraphQL and the clips list) as the page fetched them: every video found in them. */
export function parseInstagramFeed(body: unknown, maxNodes = 30000): FeedItem[] {
  const out = new Map<string, FeedItem>();
  let seen = 0;
  const walk = (v: unknown, depth: number) => {
    if (!v || typeof v !== 'object' || depth > 30 || ++seen > maxNodes) return;
    if (Array.isArray(v)) { for (const x of v) walk(x, depth + 1); return; }
    const o = v as Record<string, unknown>;
    const code = o.code ?? o.shortcode;
    const hasCounts = ['like_count', 'play_count', 'ig_play_count', 'view_count', 'video_view_count', 'comment_count', 'video_versions'].some((k) => k in o);
    if (typeof code === 'string' && IG_CODE.test(code) && hasCounts) {
      const isVideo = o.media_type === 2 || o.product_type === 'clips' || o.is_video === true || 'play_count' in o || 'ig_play_count' in o || 'video_view_count' in o;
      if (isVideo) {
        const user = (o.user ?? o.owner) as Record<string, unknown> | undefined;
        const uname = typeof user?.username === 'string' && /^[A-Za-z0-9._]{1,30}$/.test(user.username) ? user.username.toLowerCase() : undefined;
        const hidden = o.like_and_view_counts_disabled === true;
        const taken = jsonCount(o.taken_at ?? o.taken_at_timestamp);
        const cap = (o.caption as Record<string, unknown> | null)?.text ?? get(o, ['edge_media_to_caption', 'edges', '0', 'node', 'text']);
        const thumb = get(o, ['image_versions2', 'candidates', '0', 'url']) ?? o.display_url ?? o.thumbnail_src;
        const item: FeedItem = {
          platform: 'instagram', platform_id: code, ...(uname ? { handle: uname } : {}), url: `https://www.instagram.com/reel/${code}/`,
          ...(typeof cap === 'string' && cap.trim() ? { caption: cap.trim().slice(0, 2000) } : {}),
          ...(taken && taken > 1e9 && taken < 4e9 ? { published_at: new Date(taken * 1000).toISOString() } : instagramIdTime(o.pk as string ?? o.id as string) ? { published_at: instagramIdTime(o.pk as string ?? o.id as string)! } : {}),
          ...(typeof thumb === 'string' && /^https:\/\//.test(thumb) ? { thumbnail_url: thumb } : {}), ...videoLength(o.video_duration), ...filesOf(instagramFiles(o)),
          views: hidden ? null : jsonCount(o.play_count) ?? jsonCount(o.ig_play_count) ?? jsonCount(o.view_count) ?? jsonCount(o.video_view_count),
          likes: hidden ? null : jsonCount(o.like_count) ?? jsonCount(get(o, ['edge_liked_by', 'count'])) ?? jsonCount(get(o, ['edge_media_preview_like', 'count'])),
          comments: jsonCount(o.comment_count) ?? jsonCount(get(o, ['edge_media_to_comment', 'count'])),
          shares: jsonCount(o.reshare_count) ?? jsonCount(o.share_count),
          saves: null,
          from: 'feed',
        };
        out.set(code, mergeItem(out.get(code), item));
        return; // a media object's own children are not more media
      }
    }
    for (const k of Object.keys(o)) walk(o[k], depth + 1);
  };
  walk(body, 0);
  return [...out.values()];
}

// ---------- combining and sorting ----------

/** `{ seconds }` for a believable length (up to 3 hours), else nothing. */
function videoLength(v: unknown): { seconds?: number } { return typeof v === 'number' && v >= 1 && v <= 10800 ? { seconds: Math.round(v) } : {}; }

const filesOf = (files: VideoFile[]): { files?: VideoFile[] } => (files.length ? { files } : {});

function mergeItem(a: FeedItem | undefined, b: FeedItem): FeedItem {
  if (!a) return b;
  const pick = <K extends keyof FeedItem>(k: K) => (b[k] ?? a[k]) as FeedItem[K];
  return {
    ...a, ...b,
    handle: pick('handle'), caption: pick('caption'), published_at: pick('published_at'), thumbnail_url: pick('thumbnail_url'), ...(pick('seconds') ? { seconds: pick('seconds') } : {}),
    views: b.views ?? a.views, likes: b.likes ?? a.likes, comments: b.comments ?? a.comments, shares: b.shares ?? a.shares, saves: b.saves ?? a.saves,
    pinned: a.pinned || b.pinned || undefined,
    url: a.url.includes('/@/') ? b.url : a.url,
    from: a.from === 'feed' || b.from === 'feed' ? 'feed' : 'tile',
  };
}

/** Tiles and feed answers for the same videos, joined by id: a known number is never replaced by an unknown one. Keeps the page's order. */
export function mergeFeedItems(...lists: FeedItem[][]): FeedItem[] {
  const out = new Map<string, FeedItem>();
  for (const list of lists) for (const it of list) out.set(it.platform_id, mergeItem(out.get(it.platform_id), it));
  return [...out.values()];
}

/**
 * Engagement as a share of views, calculated by Video Library (not a platform figure): (likes + comments + shares +
 * saves) ÷ views, counting the parts that are known. Null without views or without likes.
 */
export function engagementRate(i: { views: number | null; likes: number | null; comments?: number | null; shares?: number | null; saves?: number | null }): number | null {
  if (i.views == null || i.views <= 0 || i.likes == null) return null;
  return (i.likes + (i.comments ?? 0) + (i.shares ?? 0) + (i.saves ?? 0)) / i.views;
}

type Sortable = { views: number | null; likes: number | null; comments?: number | null; shares?: number | null; saves?: number | null; published_at?: string | null };

/** The value a list is sorted by; null when unknown. */
export function sortValue(i: Sortable, key: SortKey): number | null {
  if (key === 'engagement') return engagementRate(i);
  if (key === 'date') { const t = i.published_at ? Date.parse(i.published_at) : NaN; return Number.isFinite(t) ? t : null; }
  const v = i[key];
  return v == null ? null : v;
}

/** Sorts by a count, most or fewest first; unknown values always go last (in both directions), never counted as 0. */
export function sortByStat<T extends Sortable>(items: T[], key: SortKey, dir: SortDir = 'desc'): T[] {
  return items.map((it, i) => ({ it, i, v: sortValue(it, key) })).sort((a, b) => {
    if (a.v == null && b.v == null) return a.i - b.i;
    if (a.v == null) return 1;
    if (b.v == null) return -1;
    return (dir === 'desc' ? b.v - a.v : a.v - b.v) || a.i - b.i;
  }).map((x) => x.it);
}

/** Items with at least `min` views (items whose views are unknown are kept only when there is no minimum). */
export function filterMinViews<T extends { views: number | null }>(items: T[], min: number | null | undefined): T[] {
  if (!min || min <= 0) return items;
  return items.filter((i) => i.views != null && i.views >= min);
}

/** Why a number is missing, in a few words people understand. */
export function statReason(platform: Platform, what: StatKey | 'followers' | 'following' | 'total_likes' | 'video_count' | 'total_views', ctx: { loaded?: boolean; fromTile?: boolean; reelsTab?: boolean; hidden?: boolean } = {}): string {
  if (!hasNumbers(platform)) return `${PLATFORM_LABELS[platform]} numbers can’t be read here`;
  if (ctx.hidden) return 'Hidden by the creator';
  if (platform === 'youtube') {
    if (what === 'following') return 'YouTube doesn’t show this';
    if (what === 'total_likes' || what === 'saves' || what === 'shares') return 'YouTube doesn’t share this';
    return ctx.loaded === false ? 'Not checked yet' : 'YouTube didn’t give this';
  }
  if (platform === 'instagram') {
    if (what === 'total_likes' || what === 'total_views') return 'Instagram has no account total';
    if (what === 'saves') return 'Instagram doesn’t share saves';
    if (what === 'views' && !ctx.reelsTab && ctx.fromTile) return 'Instagram shows views on the Reels tab only';
    if (what === 'views') return 'Instagram gives views for Reels only';
    if ((what === 'likes' || what === 'comments' || what === 'shares') && ctx.fromTile) return 'Not loaded yet: scroll so the page loads it';
    return ctx.loaded === false ? 'Not loaded yet' : 'Instagram didn’t show this';
  }
  if (what === 'total_views') return 'TikTok doesn’t share this for free';
  if (what === 'video_count' && ctx.loaded !== false) return 'TikTok didn’t show this on the page';
  if (ctx.fromTile && what !== 'views') return 'Not loaded yet: reload the profile so the extension sees the page’s list';
  return ctx.loaded === false ? 'Not loaded yet' : 'TikTok didn’t show this';
}

/** "32.5M", for counts in panels; "—" for unknown. */
export function shortCount(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—';
  if (n < 1000) return String(Math.round(n));
  const units: [number, string][] = [[1e12, 'T'], [1e9, 'B'], [1e6, 'M'], [1e3, 'K']];
  for (const [size, u] of units) if (n >= size) { const x = n / size; return `${Number(x.toFixed(x >= 100 ? 0 : x >= 10 ? 1 : 2))}${u}`; }
  return String(n);
}

/**
 * A share as a percentage (engagement is calculated by Video Library), precise enough that a small one never reads as
 * "0.0%": 1% or more with one decimal ("9.0%", "12.3%"), 0.1% to 1% with two ("0.35%"), below 0.1% with two
 * significant digits ("0.027%"), below 0.001% as "<0.001%", exactly 0 as "0%", unknown as "—".
 */
export function percent(r: number | null | undefined): string {
  if (r == null || !Number.isFinite(r)) return '—';
  const p = r * 100;
  if (p === 0) return '0%';
  if (p < 0) return `${p.toFixed(1)}%`;
  if (p >= 1) return `${p.toFixed(1)}%`;
  if (p >= 0.1) return `${p.toFixed(2)}%`;
  if (p < 0.001) return '<0.001%';
  return `${p.toPrecision(2)}%`;
}
