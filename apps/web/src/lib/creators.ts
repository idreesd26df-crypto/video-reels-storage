// 0.9.0 Competitors: creator totals, where they came from, top and lowest videos, and a creator's videos sorted.
// Unknown numbers stay null and show as "—" with a reason; YouTube API numbers count as current for 30 days only.
import { engagementRate, hasNumbers, sortByStat, statReason, toCount, type Platform, type SortDir, type SortKey } from '@vl/core';
import { sb } from './client';
import { YOUTUBE_STATS_MAX_DAYS } from './model';

export interface CreatorRow {
  id: string; platform: Platform; handle: string; display_name: string | null; url: string; tracked: boolean; post_limit: number; updated_at: string;
  last_checked_at: string | null; last_error: string | null;
  followers?: number | string | null; following?: number | string | null; total_likes?: number | string | null; video_count?: number | string | null; total_views?: number | string | null;
  stats_source?: string | null; stats_checked_at?: string | null;
  /** 0.9.2 (absent before that database update) */
  bio?: string | null; avatar_url?: string | null; category?: string | null; bio_link?: string | null; verified?: boolean | null;
  /** 0.13 */
  platform_account_id?: string | null; added_by?: string | null; added_at?: string | null;
  account_snapshots: { followers: number | null; taken_at: string }[];
  videos: { count: number }[];
}

export interface TopVideo {
  account_id: string; kind: 'top' | 'low'; rank: number; id: string; platform: Platform; format: 'short' | 'long'; url: string; title: string | null; caption: string | null;
  thumbnail_url: string | null; published_at: string | null; views: number | null; likes: number | null; comments: number | null; shares: number | null; saves: number | null;
}

const BASE = 'id, platform, handle, display_name, url, tracked, post_limit, updated_at, last_checked_at, last_error, account_snapshots(followers, taken_at), videos(count)';
const WITH_STATS = `${BASE}, followers, following, total_likes, video_count, total_views, stats_source, stats_checked_at`;
const WITH_PROFILE = `${WITH_STATS}, bio, avatar_url, category, bio_link, verified, platform_account_id, added_by, added_at`;

/** Is this the database saying the 0.9.0 update isn't in yet (a column or function it doesn't know)? */
export function missingUpdate(e: { code?: string; message?: string } | null | undefined): boolean {
  return !!e && (e.code === '42703' || e.code === 'PGRST202' || e.code === 'PGRST204' || e.code === '42883' || /does not exist|could not find the (function|column)/i.test(e.message ?? ''));
}

/** The library's creators with their totals (0.9.0), or without them before the database update (`updated: false`). */
export async function loadCreators(libraryId: string): Promise<{ rows: CreatorRow[]; updated: boolean }> {
  const q = (cols: string) => sb().from('accounts').select(cols).eq('library_id', libraryId).order('tracked', { ascending: false }).order('handle')
    .order('taken_at', { referencedTable: 'account_snapshots', ascending: false }).limit(1, { referencedTable: 'account_snapshots' });
  let first = await q(WITH_PROFILE);
  if (first.error && missingUpdate(first.error)) first = await q(WITH_STATS);
  if (!first.error) return { rows: (first.data ?? []) as unknown as CreatorRow[], updated: true };
  if (!missingUpdate(first.error)) throw new Error(first.error.message);
  const old = await q(BASE);
  if (old.error) throw new Error(old.error.message);
  return { rows: (old.data ?? []) as unknown as CreatorRow[], updated: false };
}

/** Each creator's top and lowest 5 videos by views (empty before the database update). */
export async function loadTopVideos(libraryId: string, n = 5): Promise<Map<string, { top: TopVideo[]; low: TopVideo[] }>> {
  const { data, error } = await sb().rpc('creator_top_videos', { lib: libraryId, n });
  const out = new Map<string, { top: TopVideo[]; low: TopVideo[] }>();
  if (error) { if (missingUpdate(error)) return out; throw new Error(error.message); }
  for (const r of (data ?? []) as TopVideo[]) {
    const slot = out.get(r.account_id) ?? { top: [], low: [] };
    const v = { ...r, views: toCount(r.views), likes: toCount(r.likes), comments: toCount(r.comments), shares: toCount(r.shares), saves: toCount(r.saves) };
    (r.kind === 'top' ? slot.top : slot.low).push(v);
    out.set(r.account_id, slot);
  }
  for (const s of out.values()) { s.top.sort((a, b) => a.rank - b.rank); s.low.sort((a, b) => a.rank - b.rank); }
  return out;
}

/** A creator's post by name. Instagram's lists hold no captions, so those go by their date. */
export function postTitle(v: { platform: Platform; title: string | null; caption: string | null; published_at: string | null }): string {
  const day = v.published_at ? new Date(v.published_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : null;
  return v.title?.trim() || v.caption?.trim() || `${v.platform === 'instagram' ? 'Reel' : 'Video'}${day ? ` from ${day}` : ' (no title yet)'}`;
}

/** True when these totals came from the YouTube API more than 30 days ago (no longer shown as current). */
export function staleYouTube(source: string | null | undefined, checkedAt: string | null | undefined, now = Date.now()): boolean {
  return source === 'youtube_api' && (!checkedAt || now - Date.parse(checkedAt) > YOUTUBE_STATS_MAX_DAYS * 86400_000);
}

export interface StatCell { label: string; value: number | null; why: string }

/** The three numbers on a creator card, by platform, each with a reason when unknown. */
export function creatorCells(a: Pick<CreatorRow, 'platform' | 'followers' | 'following' | 'total_likes' | 'video_count' | 'total_views' | 'stats_source' | 'stats_checked_at' | 'account_snapshots' | 'tracked'>, now = Date.now()): StatCell[] {
  const stale = staleYouTube(a.stats_source, a.stats_checked_at, now);
  const known = !!a.stats_checked_at && !stale;
  const snap = a.account_snapshots?.[0];
  // Before 0.9.0 only followers were kept, in the history
  const followers = known ? toCount(a.followers) : !a.stats_checked_at && snap && !(a.platform === 'youtube' && now - Date.parse(snap.taken_at) > YOUTUBE_STATS_MAX_DAYS * 86400_000) ? toCount(snap.followers) : null;
  const why = (v: number | null, what: Parameters<typeof statReason>[1]) => {
    if (v != null) return '';
    if (stale) return 'Older than 30 days: waiting for the next check';
    if (!known) return !hasNumbers(a.platform) ? statReason(a.platform, what) : a.platform === 'tiktok' ? 'Open the profile with the extension and send its stats' : a.tracked ? 'Waiting for the first check' : 'Track to check it daily';
    return statReason(a.platform, what);
  };
  const cell = (label: string, v: number | null, what: Parameters<typeof statReason>[1]): StatCell => ({ label, value: v, why: why(v, what) });
  const n = (v: unknown) => (known ? toCount(v) : null);
  if (a.platform === 'youtube') return [cell('Subscribers', followers, 'followers'), cell('Videos', n(a.video_count), 'video_count'), cell('Total views', n(a.total_views), 'total_views')];
  if (a.platform === 'instagram') return [cell('Followers', followers, 'followers'), cell('Posts', n(a.video_count), 'video_count'), cell('Following', n(a.following), 'following')];
  return [cell('Followers', followers, 'followers'), cell('Videos', n(a.video_count), 'video_count'), cell('Total likes', n(a.total_likes), 'total_likes')];
}

/** TikTok and Instagram numbers read more than 3 days ago: still shown, but said to be old. */
export function oldNumbers(a: { platform: string; stats_checked_at?: string | null }, now = Date.now()): boolean {
  return a.platform !== 'youtube' && !!a.stats_checked_at && now - Date.parse(a.stats_checked_at) > 3 * 86400_000;
}

/** Where a creator's numbers came from, in words. */
export function sourceLabel(source: string | null | undefined): string {
  switch (source) {
    case 'youtube_api': return 'YouTube Data API';
    case 'instagram_api': return 'Instagram API';
    case 'tiktok_page': return 'the TikTok page (extension)';
    case 'instagram_page': return 'the Instagram page (extension)';
    default: return '';
  }
}

export interface CreatorVideo {
  id: string; platform: Platform; platform_id: string; format: 'short' | 'long'; url: string; title: string | null; caption: string | null; thumbnail_url: string | null;
  published_at: string | null; created_at: string; source: 'saved' | 'tracked';
  views: number | null; likes: number | null; comments: number | null; shares: number | null; saves: number | null; checked_at: string | null;
  /** 0.14, YouTube only: seconds */ duration_s?: number | null;
}

/** All known videos of one creator with their latest counts (0.9.0 columns, or the readings before the update). */
export async function loadCreatorVideos(accountId: string): Promise<CreatorVideo[]> {
  const cols = 'id, platform, platform_id, format, url, title, caption, thumbnail_url, published_at, created_at, source';
  const q = (more: string) => sb().from('videos').select(`${cols}, views, likes, comments, shares, saves, counts_source, counts_checked_at${more}`).eq('account_id', accountId).is('archived_at', null)
    .order('published_at', { ascending: false, nullsFirst: false }).limit(1000);
  let r = await q(', duration_s');
  if (r.error && missingUpdate(r.error)) r = await q('');
  const now = Date.now();
  if (!r.error) return ((r.data ?? []) as any[]).map((v) => {
    const stale = staleYouTube(v.counts_source, v.counts_checked_at, now);
    const c = (k: string) => (stale ? null : toCount(v[k]));
    return { ...pickVideo(v), views: c('views'), likes: c('likes'), comments: c('comments'), shares: c('shares'), saves: c('saves'), checked_at: stale ? null : v.counts_checked_at ?? null };
  });
  if (!missingUpdate(r.error)) throw new Error(r.error.message);
  const old = await sb().from('videos').select(`${cols}, video_stats(views, likes, comments, shares, taken_at)`).eq('account_id', accountId).is('archived_at', null)
    .order('published_at', { ascending: false, nullsFirst: false }).limit(1000).order('taken_at', { referencedTable: 'video_stats', ascending: false }).limit(1, { referencedTable: 'video_stats' });
  if (old.error) throw new Error(old.error.message);
  return ((old.data ?? []) as any[]).map((v) => {
    const s = v.video_stats?.[0];
    const stale = v.platform === 'youtube' && s && now - Date.parse(s.taken_at) > YOUTUBE_STATS_MAX_DAYS * 86400_000;
    const c = (k: string) => (s && !stale ? toCount(s[k]) : null);
    return { ...pickVideo(v), views: c('views'), likes: c('likes'), comments: c('comments'), shares: c('shares'), saves: null, checked_at: s && !stale ? s.taken_at : null };
  });
}

function pickVideo(v: any) {
  return { id: v.id, platform: v.platform, platform_id: v.platform_id, format: v.format, url: v.url, title: v.title ?? null, caption: v.caption ?? null,
    thumbnail_url: v.thumbnail_url ?? null, published_at: v.published_at ?? null, created_at: v.created_at, source: v.source, duration_s: v.duration_s ?? null };
}

export type CreatorSort = Exclude<SortKey, 'shares' | 'saves'> | 'shares' | 'saves';
/** A creator's videos in the chosen order; unknown values always last. */
export function sortCreatorVideos(list: CreatorVideo[], key: CreatorSort, dir: SortDir): CreatorVideo[] {
  return sortByStat(list, key, dir);
}

/** Engagement for a row (calculated by Video Library). */
export const engagementOfRow = (v: Pick<CreatorVideo, 'views' | 'likes' | 'comments' | 'shares' | 'saves'>) => engagementRate(v);
