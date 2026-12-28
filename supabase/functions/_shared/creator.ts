// 0.9.0 creator totals from the official APIs (pure helpers; Deno and Node tests).
// YouTube Data API v3: channels.list (1 unit) gives subscribers, public video count and channel views; the uploads
// playlist (playlistItems.list, 1 unit per 50) and videos.list (1 unit per 50) give each video's counts. search.list is
// never used. Instagram Graph API Business Discovery gives followers_count, media_count and per-media counts.

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' ? (v as Json) : {});
const s = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
/** A count from an API answer (YouTube sends counts as digit strings); null when missing. */
export const apiCount = (v: unknown): number | null =>
  typeof v === 'string' && /^\d{1,18}$/.test(v) ? Number(v) : typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : null;

/** How many of a channel's newest uploads the server reads for its top videos (cost: 1 unit per 50 twice). */
export const YT_SCAN_MAX = 200;
/** A full read of the newest 200 uploads at most once a week; other days only the newest `post_limit`. */
export const YT_FULL_SCAN_EVERY_MS = 7 * 86400_000;

export interface ChannelStats {
  /** The channel's description and picture (0.9.2). */
  bio?: string; avatar_url?: string; id: string; title?: string; subscribers: number | null; video_count: number | null; total_views: number | null; hidden_subscribers: boolean }

/** channels.list?part=statistics,snippet: subscribers (null when the owner hides them), public videos and channel views. */
export function parseChannelStats(body: unknown): ChannelStats | null {
  const item = obj((obj(body).items as unknown[] | undefined)?.[0]);
  const id = s(item.id);
  if (!id || !/^UC[A-Za-z0-9_-]{22}$/.test(id)) return null;
  const st = obj(item.statistics);
  const hidden = st.hiddenSubscriberCount === true;
  const thumbs = obj(obj(item.snippet).thumbnails);
  const picture = s(obj(thumbs.medium).url) ?? s(obj(thumbs.default).url);
  return {
    id, ...(s(obj(item.snippet).title) ? { title: s(obj(item.snippet).title) } : {}),
    ...(s(obj(item.snippet).description) ? { bio: s(obj(item.snippet).description)!.slice(0, 1000) } : {}),
    ...(/^https:\/\//.test(picture ?? '') ? { avatar_url: picture } : {}),
    subscribers: hidden ? null : apiCount(st.subscriberCount),
    video_count: apiCount(st.videoCount), total_views: apiCount(st.viewCount), hidden_subscribers: hidden,
  };
}

/** One page of a playlist: the video ids and the next page's token (if any). */
export function parsePlaylistPage(body: unknown): { ids: string[]; next?: string } {
  const items = obj(body).items;
  const ids = (Array.isArray(items) ? items : []).map((i) => s(obj(obj(i).contentDetails).videoId)).filter((x): x is string => !!x && /^[A-Za-z0-9_-]{6,20}$/.test(x));
  const next = s(obj(body).nextPageToken);
  return { ids, ...(next && /^[A-Za-z0-9_-]{1,100}$/.test(next) ? { next } : {}) };
}

/** How many uploads to read for a channel now: all 200 once a week (or the first time), else the newest `postLimit`. */
export function uploadsToRead(lastFullScan: string | null | undefined, postLimit: number, now = Date.now()): { count: number; full: boolean } {
  const last = lastFullScan ? Date.parse(lastFullScan) : NaN;
  if (!Number.isFinite(last) || now - last >= YT_FULL_SCAN_EVERY_MS) return { count: YT_SCAN_MAX, full: true };
  return { count: Math.min(Math.max(postLimit, 5), 50), full: false };
}

/** API units a channel read costs (channels.list + playlist pages + videos.list batches). */
export function youtubeUnits(count: number): number {
  const pages = Math.ceil(Math.min(count, YT_SCAN_MAX) / 50);
  return 1 + pages + pages;
}

/** Splits ids into batches of 50 (the most videos.list takes). */
export function chunks<T>(list: T[], size = 50): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** The account columns for a reading (0.9.0); keys with no value are left out so a known number is never cleared by a missing one. */
export function accountStatsPatch(source: 'youtube_api' | 'instagram_api', st: { followers?: number | null; video_count?: number | null; total_views?: number | null }, at = new Date().toISOString()) {
  const patch: Record<string, unknown> = { stats_source: source, stats_checked_at: at };
  // YouTube: a hidden subscriber count is cleared (null), since the answer says it isn't public
  if (source === 'youtube_api') { patch.followers = st.followers ?? null; patch.video_count = st.video_count ?? null; patch.total_views = st.total_views ?? null; }
  else { if (st.followers != null) patch.followers = st.followers; if (st.video_count != null) patch.video_count = st.video_count; }
  return patch;
}

/** Instagram Business Discovery: media_count (all posts, photos too) next to followers_count. */
export function parseIgCounts(body: unknown): { followers: number | null; media_count: number | null } {
  const bd = obj(obj(body).business_discovery);
  return { followers: apiCount(bd.followers_count), media_count: apiCount(bd.media_count) };
}

/** Is this error PostgREST saying a function or column doesn't exist yet (the 0.9.0 migration hasn't been run)? */
export function isMissingSchema(e: unknown): boolean {
  const code = (e as { code?: string } | null)?.code ?? '';
  const msg = e instanceof Error ? e.message : String(e ?? '');
  return code === 'PGRST202' || code === 'PGRST204' || code === '42703' || code === '42883' || /could not find the (function|column)|does not exist/i.test(msg);
}
