import { engagementRate, formatCount as coreFormatCount, hasNumbers, PLATFORM_LABELS, toCount, type Platform, type TagKind } from '@vl/core';

export type Role = 'owner' | 'editor' | 'viewer';
/** `areas` (0.13): null means the whole library; a list is what a team member with limited access may open (lib/team.ts). */
export interface Library { id: string; name: string; role: Role; outlier_threshold: number; areas?: string[] | null; manager?: boolean }

export interface VideoRow {
  id: string;
  platform: Platform;
  platform_id: string;
  format: 'long' | 'short';
  source: 'saved' | 'tracked';
  url: string;
  title: string | null;
  caption: string | null;
  notes: string | null;
  thumbnail_url: string | null;
  published_at: string | null;
  created_at: string;
  folder_id: string | null;
  in_inbox?: boolean;
  archived_at?: string | null;
  saved_via?: string;
  account_id: string | null;
  accounts: { handle: string; display_name: string | null } | null;
  profiles: { display_name: string } | null;
  saved_by?: string | null;
  video_stats: { views: number | null; likes: number | null; comments: number | null; shares?: number | null; taken_at: string }[];
  video_tags: { added_by: 'member' | 'ai'; tags: { id: string; kind: TagKind; name: string } | null }[];
  /** One alert per video at most, so the API returns an object or null (older shapes: an array). */
  alerts: { ratio: number } | { ratio: number }[] | null;
  video_products: { products: { id: string; name: string } | null }[];
  /** Library page only (LIBRARY_SELECT): the AI breakdown's hook, if one was kept. */
  breakdowns?: { hook: string | null } | { hook: string | null }[] | null;
}

export const VIDEO_SELECT = 'id, platform, platform_id, format, source, url, title, caption, notes, thumbnail_url, published_at, created_at, folder_id, account_id, in_inbox, archived_at, saved_via, saved_by, ' +
  'accounts(handle, display_name), profiles(display_name), video_stats(views, likes, comments, shares, taken_at), ' +
  'video_tags(added_by, tags(id, kind, name)), alerts(ratio), video_products(products(id, name))';

/** The Library page also reads each video's kept AI hook, for search and Copy hook. */
export const LIBRARY_SELECT = `${VIDEO_SELECT}, breakdowns(hook)`;

/** What to call a video that may have no title yet: never its raw id. */
export function videoTitle(v: Pick<VideoRow, 'platform' | 'title' | 'caption' | 'accounts'>): string {
  const kind = v.platform === 'youtube' ? 'YouTube video' : v.platform === 'instagram' ? 'Instagram Reel' : `${PLATFORM_LABELS[v.platform]} video`;
  const who = v.accounts ? accountLabel({ platform: v.platform, handle: v.accounts.handle, display_name: v.accounts.display_name }) : null;
  return v.title?.trim() || v.caption?.trim() || (who ? `${kind} by ${who}` : `${kind} (no title yet)`);
}

export function hookOf(v: Pick<VideoRow, 'breakdowns'>): string | null {
  const b = v.breakdowns;
  const one = Array.isArray(b) ? b[0] : b;
  return one?.hook?.trim() || null;
}

/**
 * Whether to show a video as a Short / short-form post. TikToks and Reels are short. A YouTube video is a Short only when
 * it is labelled one and its link isn't a watch?v= link: older saves were labelled by length alone (a 19-second
 * horizontal clip became a "Short"), and a watch link never comes from a Shorts page. The daily check fixes the label too.
 */
export function shownAsShort(v: { platform: Platform; format: 'long' | 'short'; url?: string | null }): boolean {
  if (v.format !== 'short') return false;
  if (v.platform !== 'youtube') return true;
  return !/[?&]v=[A-Za-z0-9_-]{6,}/.test(v.url ?? '');
}

export interface Filters {
  search: string;
  /** A platform, or 'shorts' for YouTube Shorts only. */
  platform: Platform | 'shorts' | '';
  format: 'long' | 'short' | '';
  tag: string; // "kind:name"
  folder: string;
  product: string;
  includeTracked: boolean;
  showArchived?: boolean;
  /** Display name of the member who saved it. */
  savedBy?: string;
  /** Only saves from the last N days ('' = any time). */
  since?: '' | '1' | '7' | '30' | '90';
  sort: LibrarySort;
}

/** Library order (0.9.0: fewest-first, comments, engagement and oldest too). Unknown counts always go last. */
export type LibrarySort = 'newest' | 'oldest' | 'views' | 'views_asc' | 'likes' | 'likes_asc' | 'comments' | 'engagement' | 'outlier' | 'per_day';
export const LIBRARY_SORTS: { id: LibrarySort; label: string }[] = [
  { id: 'newest', label: 'Newest saves' }, { id: 'oldest', label: 'Oldest saves' }, { id: 'views', label: 'Most views' }, { id: 'views_asc', label: 'Fewest views' },
  { id: 'likes', label: 'Most likes' }, { id: 'likes_asc', label: 'Fewest likes' }, { id: 'comments', label: 'Most comments' },
  { id: 'engagement', label: 'Engagement % (calculated)' }, { id: 'outlier', label: 'Outlier score' },
  { id: 'per_day', label: 'Views per day (rising fast)' },
];
export const isLibrarySort = (v: unknown): v is LibrarySort => LIBRARY_SORTS.some((s) => s.id === v);

export const emptyFilters: Filters = { search: '', platform: '', format: '', tag: '', folder: '', product: '', includeTracked: false, savedBy: '', since: '', sort: 'newest' };

/** Everything search looks at for one video, lower-cased. */
const searchCache = new WeakMap<VideoRow, string>();
export function searchText(v: VideoRow): string {
  const hit = searchCache.get(v);
  if (hit != null) return hit;
  const text = [v.title, v.caption, v.notes, hookOf(v), v.accounts?.handle, v.accounts?.display_name, v.profiles?.display_name, v.url,
    ...v.video_tags.map((t) => t.tags?.name), ...v.video_products.map((p) => p.products?.name)].filter(Boolean).join(' ').toLowerCase();
  searchCache.set(v, text);
  return text;
}

/** Every word of the query must appear somewhere ("pov blender" finds a POV hook about a blender). */
export function matchesSearch(hay: string, query: string): boolean {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return words.every((w) => hay.includes(w.replace(/^[#@]/, '')));
}

/** YouTube API numbers are shown as current for 30 days at most (YouTube API policy); the daily run refreshes them. */
export const YOUTUBE_STATS_MAX_DAYS = 30;

/** Latest known value of each count, even if the newest reading left it empty (YouTube readings older than 30 days are left out). */
export function bestStats(v: Pick<VideoRow, 'video_stats'> & { platform?: Platform }, now = Date.now()) {
  const sorted = [...(v.video_stats ?? [])].sort((a, b) => b.taken_at.localeCompare(a.taken_at))
    .filter((s) => v.platform !== 'youtube' || now - Date.parse(s.taken_at) <= YOUTUBE_STATS_MAX_DAYS * 86400_000);
  // Counts can arrive as text (bigint columns): always hand back plain numbers so sorting and sums work
  const pick = (k: 'views' | 'likes' | 'comments' | 'shares') => { for (const s of sorted) { const n = toCount(s[k]); if (n != null) return n; } return null; };
  return { views: pick('views'), likes: pick('likes'), comments: pick('comments'), shares: pick('shares') };
}

/** (likes + comments + shares) ÷ views, calculated by Video Library; null without views or likes. */
export function engagementOf(v: Pick<VideoRow, 'video_stats'> & { platform?: Platform }, now = Date.now()): number | null {
  return engagementRate(bestStats(v, now));
}

/** Views for each day since it was posted (0.14), so a new fast video isn't buried under old big ones; null without both. */
export function viewsPerDay(v: Pick<VideoRow, 'video_stats' | 'published_at'> & { platform?: Platform }, now = Date.now()): number | null {
  const views = bestStats(v, now).views;
  if (views == null || !v.published_at) return null;
  // Up to the last reading: a video read once and left alone keeps its rate
  const read = Math.max(...v.video_stats.map((s) => Date.parse(s.taken_at)));
  return Math.round(views / Math.max(1, (read - Date.parse(v.published_at)) / 86400_000));
}

/** A row's value for a Library order; null when unknown (sorted last whichever way). */
export function sortValueOf(v: VideoRow, sort: LibrarySort, now = Date.now()): number | null {
  switch (sort) {
    case 'views': case 'views_asc': return bestStats(v, now).views;
    case 'likes': case 'likes_asc': return bestStats(v, now).likes;
    case 'comments': return bestStats(v, now).comments;
    case 'engagement': return engagementOf(v, now);
    case 'outlier': return outlier(v);
    case 'per_day': return viewsPerDay(v, now);
    default: return Date.parse(v.created_at);
  }
}

/** Sorts in place for a Library order: unknown values always last, then newest saves first. */
export function sortRows(rows: VideoRow[], sort: LibrarySort, now = Date.now()): VideoRow[] {
  const asc = sort === 'views_asc' || sort === 'likes_asc' || sort === 'oldest';
  const vals = new Map(rows.map((r) => [r, sortValueOf(r, sort, now)]));
  return rows.sort((a, b) => {
    const x = vals.get(a)!, y = vals.get(b)!;
    if (x == null && y == null) return b.created_at.localeCompare(a.created_at);
    if (x == null) return 1;
    if (y == null) return -1;
    return (asc ? x - y : y - x) || b.created_at.localeCompare(a.created_at);
  });
}

export function outlier(v: Pick<VideoRow, 'alerts'>): number | null {
  const list = v.alerts == null ? [] : Array.isArray(v.alerts) ? v.alerts : [v.alerts];
  return list.length ? Math.max(...list.map((a) => Number(a.ratio))) : null;
}

/** One spelling per tag everywhere (web, extension, phone): trimmed, single spaces, lower case, at most 40 characters. */
export function tagName(raw: string): string { return raw.replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 40); }

export function tagKey(t: { kind: TagKind; name: string }) { return `${t.kind}:${t.name}`; }

export function applyFilters(rows: VideoRow[], f: Filters, now = Date.now()): VideoRow[] {
  const q = f.search.trim().toLowerCase();
  const after = f.since ? now - Number(f.since) * 86400_000 : null;
  const out = rows.filter((v) => {
    if (f.savedBy && v.profiles?.display_name !== f.savedBy) return false;
    if (after != null && Date.parse(v.created_at) < after) return false;
    if (!f.includeTracked && v.source === 'tracked') return false;
    if (!f.showArchived && v.archived_at) return false;
    if (f.platform === 'shorts' ? !(v.platform === 'youtube' && shownAsShort(v)) : f.platform && v.platform !== f.platform) return false;
    if (f.format && (shownAsShort(v) ? 'short' : 'long') !== f.format) return false;
    if (f.folder && v.folder_id !== f.folder) return false;
    if (f.product && !v.video_products.some((p) => p.products?.id === f.product)) return false;
    if (f.tag && !v.video_tags.some((vt) => vt.tags && tagKey(vt.tags) === f.tag)) return false;
    if (q && !matchesSearch(searchText(v), q)) return false;
    return true;
  });
  return sortRows(out, isLibrarySort(f.sort) ? f.sort : 'newest', now);
}

/** Short counts for cards (12.3K, 32.5M, 6.28B); numbers that arrive as text still read right. */
export const formatCount = (n: unknown): string => coreFormatCount(n);

export function timeAgo(iso: string, now = Date.now()): string {
  const s = Math.max(0, (now - Date.parse(iso)) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString();
}

export function initials(name: string | null | undefined): string {
  const parts = (name ?? '?').trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '?') + (parts[1]?.[0] ?? '')).toUpperCase();
}

/** Parses a pasted profile or channel link into a trackable account. */
export { parseAccountLink as parseAccountUrl } from '../../../../supabase/functions/_shared/links';

export type Stage = 'saved' | 'scripted' | 'made' | 'posted';
export const STAGES: { id: Stage; label: string }[] = [
  { id: 'saved', label: 'Idea' }, { id: 'scripted', label: 'Scripted' }, { id: 'made', label: 'Made' }, { id: 'posted', label: 'Posted' },
];

/** Days shown in a month grid, starting on Monday, as YYYY-MM-DD strings. */
export function monthGrid(year: number, month0: number): { date: string; inMonth: boolean }[] {
  const first = new Date(Date.UTC(year, month0, 1));
  const lead = (first.getUTCDay() + 6) % 7;
  const start = Date.UTC(year, month0, 1 - lead);
  const daysInMonth = new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
  const total = Math.ceil((lead + daysInMonth) / 7) * 7;
  return Array.from({ length: total }, (_, i) => {
    const d = new Date(start + i * 86400000);
    return { date: d.toISOString().slice(0, 10), inMonth: d.getUTCMonth() === month0 };
  });
}

/** How to name a creator in lists: their display name, else @handle (YouTube channel IDs are not shown). */
export function accountLabel(a: { platform: Platform; handle: string; display_name: string | null }): string {
  if (a.display_name) return a.display_name;
  if (a.platform === 'youtube') return a.handle.startsWith('@') ? a.handle : a.handle.startsWith('user:') ? a.handle.slice(5) : 'YouTube channel';
  // Douyin, Bilibili and others know a creator only by a long code or number
  if (!hasNumbers(a.platform) && (a.handle.length > 30 || !/[a-z]/i.test(a.handle) || a.platform === 'xiaohongshu' || a.platform === 'kuaishou')) return `${PLATFORM_LABELS[a.platform]} creator`;
  return `@${a.handle}`;
}

/** Moves the keyboard cursor in a list (j/k): stays inside the list; from "nothing picked" j picks the first. */
export function moveCursor(current: number, delta: number, length: number): number {
  if (length <= 0) return -1;
  if (current < 0) return delta > 0 ? 0 : length - 1;
  return Math.min(length - 1, Math.max(0, current + delta));
}

export interface Digest {
  from: string; to: string; saved: number;
  topOutliers: VideoRow[]; mostViewed: VideoRow[];
  savers: { name: string; count: number }[]; tags: { name: string; count: number }[];
  platforms: Record<string, number>;
}

/** The week in one look: what the team saved in the last `days` days, the biggest outliers and most viewed, who saved most. */
export function weeklyDigest(rows: VideoRow[], now = Date.now(), days = 7): Digest {
  const from = now - days * 86400_000;
  const week = rows.filter((v) => v.source === 'saved' && !v.archived_at && Date.parse(v.created_at) >= from);
  const count = (keys: string[]) => {
    const m = new Map<string, number>();
    keys.forEach((k) => m.set(k, (m.get(k) ?? 0) + 1));
    return [...m.entries()].map(([name, n]) => ({ name, count: n })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  };
  const views = (v: VideoRow) => bestStats(v).views ?? -1;
  const platforms: Record<string, number> = {};
  week.forEach((v) => { platforms[v.platform] = (platforms[v.platform] ?? 0) + 1; });
  return {
    from: new Date(from).toISOString(), to: new Date(now).toISOString(), saved: week.length,
    topOutliers: week.filter((v) => outlier(v) != null).sort((a, b) => (outlier(b) ?? 0) - (outlier(a) ?? 0) || views(b) - views(a)).slice(0, 10),
    mostViewed: week.filter((v) => views(v) >= 0).sort((a, b) => views(b) - views(a)).slice(0, 10),
    savers: count(week.map((v) => v.profiles?.display_name ?? 'Someone')).slice(0, 10),
    tags: count(week.flatMap((v) => v.video_tags.flatMap((t) => (t.tags ? [`${t.tags.kind}: ${t.tags.name}`] : [])))).slice(0, 12),
    platforms,
  };
}
