// 0.9.0: reading a tracked creator's totals and videos from the official APIs and storing them (used by the daily run
// and by "Check now"). Only YouTube Data API v3 and Instagram's Graph API; no page is ever fetched or scraped.
import type { Rest } from './rest.ts';
import { formatFromSignals, parseYouTubeVideos, uploadsPlaylistId, youtubeUrl, YT_VIDEO_PARTS, type IgProfile, type YouTubeVideo } from './enrich.ts';
import { accountStatsPatch, chunks, isMissingSchema, parseChannelStats, parsePlaylistPage, type ChannelStats } from './creator.ts';

export type YtFetch = (path: string, params: Record<string, string>) => Promise<unknown>;
export interface TrackedAccount { id: string; library_id: string; post_limit?: number | null; uploads_scanned_at?: string | null }

/** A channel's totals and its newest `count` uploads with their counts: 1 + 2 × ceil(count / 50) API units. */
export async function readYouTubeChannel(yt: YtFetch, channelId: string, count: number): Promise<{ stats: ChannelStats | null; videos: (YouTubeVideo & { id: string })[]; units: number }> {
  let units = 1;
  const stats = parseChannelStats(await yt('channels', { part: 'statistics,snippet', id: channelId }));
  const playlist = uploadsPlaylistId(channelId);
  const ids: string[] = [];
  let next: string | undefined;
  while (playlist && ids.length < count) {
    const page = parsePlaylistPage(await yt('playlistItems', { part: 'contentDetails', playlistId: playlist, maxResults: String(Math.min(50, count - ids.length)), ...(next ? { pageToken: next } : {}) }));
    units++;
    for (const id of page.ids) if (!ids.includes(id)) ids.push(id);
    if (!page.next || page.ids.length === 0) break;
    next = page.next;
  }
  const videos: (YouTubeVideo & { id: string })[] = [];
  for (const batch of chunks(ids.slice(0, count))) {
    videos.push(...parseYouTubeVideos(await yt('videos', { ...YT_VIDEO_PARTS, id: batch.join(',') })));
    units++;
  }
  return { stats, videos, units };
}

/** Bio, picture and link from an official answer (0.9.2 columns); never fails the run, and a missing one keeps the last known. */
async function storeProfile(db: Rest, id: string, p: { bio?: string; avatar_url?: string; bio_link?: string }) {
  const patch = Object.fromEntries(Object.entries({ bio: p.bio, avatar_url: p.avatar_url, bio_link: p.bio_link }).filter(([, v]) => v));
  if (Object.keys(patch).length) await db.update('accounts', `id=eq.${id}`, patch).catch(() => undefined);
}

/** Writes one account's totals (0.9.0 columns, else the older follower-only row), never failing the whole run. */
async function storeTotals(db: Rest, a: TrackedAccount, source: 'youtube_api' | 'instagram_api', t: { followers?: number | null; video_count?: number | null; total_views?: number | null }, extra: Record<string, unknown> = {}) {
  const now = new Date().toISOString();
  try { await db.update('accounts', `id=eq.${a.id}`, { ...accountStatsPatch(source, t, now), ...extra }); }
  catch (e) { if (!isMissingSchema(e)) throw e; }
  const row = { library_id: a.library_id, account_id: a.id, followers: t.followers ?? null, source: 'api' };
  try { await db.insert('account_snapshots', { ...row, video_count: t.video_count ?? null, total_views: t.total_views ?? null, detail_source: source }); }
  catch (e) { if (!isMissingSchema(e)) throw e; if (t.followers != null) await db.insert('account_snapshots', row); }
}

type TrackedItem = { library_id: string; account_id: string; platform: 'youtube' | 'instagram'; platform_id: string; format: 'short' | 'long'; url: string;
  title: string | null; published_at: string | null; thumbnail_url: string | null; caption?: string | null; duration_s?: number | null;
  stats: { views?: number | null; likes?: number | null; comments?: number | null } };

/** Videos of a tracked creator in one call (0.9.0), or one by one with the older functions before the migration. Answers how many got counts. */
export async function storeTrackedVideos(db: Rest, items: TrackedItem[]): Promise<number> {
  if (!items.length) return 0;
  const withCounts = items.filter((i) => Object.values(i.stats).some((v) => v != null)).length;
  try { await db.rpc('upsert_tracked_videos', { items }); return withCounts; }
  catch (e) { if (!isMissingSchema(e)) throw e; }
  let n = 0;
  for (const it of [...items].sort((x, y) => (x.published_at ?? '').localeCompare(y.published_at ?? ''))) {
    const { stats, caption, duration_s: _, ...p } = it;
    const videoId: string = await db.rpc('upsert_tracked_video', { p });
    if (caption && videoId) await db.update('videos', `id=eq.${videoId}&caption=is.null`, { caption: caption.slice(0, 5000) }).catch(() => undefined);
    if (videoId && Object.values(stats).some((v) => v != null)) {
      await db.insert('video_stats', { library_id: it.library_id, video_id: videoId, views: stats.views ?? null, likes: stats.likes ?? null, comments: stats.comments ?? null, source: 'api' });
      n++;
    }
  }
  return n;
}

/** Stores a channel read for every library that tracks it. */
export async function storeYouTubeChannel(db: Rest, accs: TrackedAccount[], read: { stats: ChannelStats | null; videos: (YouTubeVideo & { id: string })[] }, full: boolean): Promise<number> {
  let posts = 0;
  const now = new Date().toISOString();
  for (const a of accs) {
    if (read.stats) {
      await storeTotals(db, a, 'youtube_api', { followers: read.stats.subscribers, video_count: read.stats.video_count, total_views: read.stats.total_views },
        full ? { uploads_scanned_at: now } : {});
      await storeProfile(db, a.id, read.stats);
    }
    posts += await storeTrackedVideos(db, read.videos.map((v) => {
      // Short or long from the player's shape, never from length alone
      const format = formatFromSignals(v).format;
      return { library_id: a.library_id, account_id: a.id, platform: 'youtube' as const, platform_id: v.id, format, url: youtubeUrl(v.id, format),
        title: v.title ?? null, published_at: v.published_at ?? null, thumbnail_url: v.thumbnail_url ?? null, caption: v.caption ?? null, duration_s: v.duration_seconds ?? null,
        stats: { views: v.stats.views ?? null, likes: v.stats.likes ?? null, comments: v.stats.comments ?? null } };
    }));
  }
  return posts;
}

/** Stores an Instagram Business Discovery answer for every library that tracks the account. */
export async function storeInstagram(db: Rest, accs: TrackedAccount[], p: IgProfile, counts: { followers: number | null; media_count: number | null }): Promise<number> {
  let posts = 0;
  for (const a of accs) {
    if (p.name) await db.update('accounts', `id=eq.${a.id}`, { display_name: p.name }).catch(() => undefined);
    await storeProfile(db, a.id, p);
    await storeTotals(db, a, 'instagram_api', { followers: counts.followers ?? p.followers ?? null, video_count: counts.media_count });
    posts += await storeTrackedVideos(db, p.posts.map((post) => ({
      library_id: a.library_id, account_id: a.id, platform: 'instagram' as const, platform_id: post.platform_id, format: 'short' as const, url: post.url,
      title: null, published_at: post.published_at ?? null, thumbnail_url: post.thumbnail_url ?? null, caption: post.caption ?? null,
      // Instagram gives views for Reels only; a missing number stays unknown
      stats: { views: post.views ?? null, likes: post.likes ?? null, comments: post.comments ?? null },
    })));
  }
  return posts;
}

/**
 * Saved and tracked YouTube videos whose numbers are 25 or more days old get fresh ones (videos.list statistics, 1 unit
 * per 50), so nothing shown is older than YouTube's 30-day limit. Up to `limit` a day.
 */
export function refreshOldYouTubeCounts(db: Rest, yt: YtFetch, limit = 500, now = Date.now()): Promise<number> {
  const before = new Date(now - 25 * 86400_000).toISOString();
  return refreshCounts(db, yt, `counts_source=eq.youtube_api&counts_checked_at=lt.${before}`, limit);
}

/**
 * 0.14: YouTube videos saved in the last 90 days are read again every day (1 unit per 50), tracked creator or not, so
 * "gained in 7 days" is known for them too. The ones the run already read today are left out.
 */
export function refreshSavedYouTube(db: Rest, yt: YtFetch, limit = 500, now = Date.now()): Promise<number> {
  const at = (ms: number) => new Date(now - ms).toISOString();
  return refreshCounts(db, yt, `source=eq.saved&created_at=gt.${at(90 * 86400_000)}&or=(counts_checked_at.is.null,counts_checked_at.lt.${at(20 * 3600_000)})`, limit);
}

async function refreshCounts(db: Rest, yt: YtFetch, which: string, limit: number): Promise<number> {
  let rows: { id: string; library_id: string; platform_id: string }[] = [];
  try {
    rows = await db.select('videos', `platform=eq.youtube&${which}&archived_at=is.null&select=id,library_id,platform_id&order=counts_checked_at.asc.nullsfirst&limit=${limit}`);
  } catch (e) { if (isMissingSchema(e)) return 0; throw e; }
  let n = 0;
  for (const batch of chunks(rows.filter((r) => /^[A-Za-z0-9_-]{6,20}$/.test(r.platform_id)))) {
    const found = parseYouTubeVideos(await yt('videos', { part: 'statistics', id: [...new Set(batch.map((b) => b.platform_id))].join(',') }));
    const byId = new Map(found.map((f) => [f.id, f]));
    const readings = batch.flatMap((b) => {
      const f = byId.get(b.platform_id);
      return f ? [{ library_id: b.library_id, video_id: b.id, views: f.stats.views ?? null, likes: f.stats.likes ?? null, comments: f.stats.comments ?? null, source: 'api' }] : [];
    });
    if (readings.length) { await db.insert('video_stats', readings); n += readings.length; }
  }
  return n;
}
