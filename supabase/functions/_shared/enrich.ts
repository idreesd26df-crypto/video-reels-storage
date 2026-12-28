// Pure helpers for the enrich-video function. Only pure imports, so they run in Deno and in Node tests.
import { cutText, tidyTitle } from './titles.ts';

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' ? (v as Json) : {});
const s = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const n = (v: unknown) => (typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : typeof v === 'number' ? v : undefined);
const httpUrl = (v: unknown) => { const u = s(v); return u && /^https?:\/\//i.test(u) ? u : undefined; };

export function isoDurationSeconds(d: string): number | null {
  const m = d.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  if (!m || d === 'P' || d === 'PT') return null;
  const [, days, h, min, sec] = m.map((x) => Number(x ?? 0));
  return days! * 86400 + h! * 3600 + min! * 60 + sec!;
}

export interface YouTubeVideo {
  title?: string; caption?: string; published_at?: string; thumbnail_url?: string;
  channel_id?: string; channel_title?: string; duration_seconds?: number | null;
  /** The player size YouTube suggests (part=player with maxHeight), which follows the video's shape: taller than wide for Shorts. */
  width?: number; height?: number;
  stats: { views?: number; likes?: number; comments?: number };
}

export function parseYouTubeVideo(body: unknown): YouTubeVideo | null {
  const item = (obj(body).items as unknown[] | undefined)?.[0];
  if (!item) return null;
  const sn = obj(obj(item).snippet), st = obj(obj(item).statistics), cd = obj(obj(item).contentDetails), pl = obj(obj(item).player);
  const th = obj(sn.thumbnails);
  const stats: YouTubeVideo['stats'] = {};
  const views = n(st.viewCount), likes = n(st.likeCount), comments = n(st.commentCount);
  if (views !== undefined) stats.views = views;
  if (likes !== undefined) stats.likes = likes;
  if (comments !== undefined) stats.comments = comments;
  const out: YouTubeVideo = { stats };
  const put = <K extends keyof YouTubeVideo>(k: K, v: YouTubeVideo[K] | undefined) => { if (v !== undefined) out[k] = v; };
  put('title', tidyTitle(s(sn.title)));
  put('caption', s(sn.description));
  put('published_at', s(sn.publishedAt));
  put('thumbnail_url', httpUrl(obj(th.high).url) ?? httpUrl(obj(th.medium).url) ?? httpUrl(obj(th.default).url));
  put('channel_id', s(sn.channelId));
  put('channel_title', s(sn.channelTitle));
  const dur = s(cd.duration);
  put('duration_seconds', dur ? isoDurationSeconds(dur) : undefined);
  const w = n(pl.embedWidth), h = n(pl.embedHeight);
  if (w && h && w > 0 && h > 0) { out.width = w; out.height = h; }
  return out;
}

export function parseTikTokOembed(body: unknown): { title?: string; author_handle?: string; thumbnail_url?: string } {
  const b = obj(body);
  const out: { title?: string; author_handle?: string; thumbnail_url?: string } = {};
  const t = tidyTitle(s(b.title)), a = s(b.author_unique_id), th = httpUrl(b.thumbnail_url);
  if (t) out.title = t;
  if (a) out.author_handle = a;
  if (th) out.thumbnail_url = th;
  return out;
}

/** Every channel's uploads playlist is its ID with "UC" swapped for "UU". */
export function uploadsPlaylistId(channelId: string): string | null {
  return /^UC[A-Za-z0-9_-]{22}$/.test(channelId) ? `UU${channelId.slice(2)}` : null;
}

export function parsePlaylistVideoIds(body: unknown): string[] {
  const items = obj(body).items;
  if (!Array.isArray(items)) return [];
  return items.map((i) => s(obj(obj(i).contentDetails).videoId)).filter((x): x is string => !!x && /^[A-Za-z0-9_-]{6,20}$/.test(x));
}

export function parseYouTubeVideos(body: unknown): (YouTubeVideo & { id: string })[] {
  const items = obj(body).items;
  if (!Array.isArray(items)) return [];
  return items.flatMap((item) => {
    const id = s(obj(item).id);
    const v = parseYouTubeVideo({ items: [item] });
    return id && v ? [{ ...v, id }] : [];
  });
}

export function parseSubscriberCount(body: unknown): number | undefined {
  const item = (obj(body).items as unknown[] | undefined)?.[0];
  return n(obj(obj(item).statistics).subscriberCount);
}

/** The parts and size to ask videos.list for, so the answer carries the player shape used to tell Shorts apart. */
export const YT_VIDEO_PARTS = { part: 'snippet,statistics,contentDetails,player', maxHeight: '1280' } as const;

/**
 * Short or long, from what is actually known, never from length alone (a 19-second horizontal clip is not a Short):
 * - a /shorts/ link is a Short;
 * - over 3 minutes is always long;
 * - otherwise the player shape decides: taller than wide (or square) is a Short, wider than tall is long;
 * - with no shape to go on it stays long and `sure` is false.
 */
export function formatFromSignals(s: { url?: string | null; duration_seconds?: number | null; width?: number | null; height?: number | null }): { format: 'short' | 'long'; sure: boolean } {
  if (s.url && /youtube\.com\/shorts\//i.test(s.url)) return { format: 'short', sure: true };
  if (s.duration_seconds != null && s.duration_seconds > 180) return { format: 'long', sure: true };
  if (s.width && s.height) return { format: s.height >= s.width ? 'short' : 'long', sure: true };
  return { format: 'long', sure: false };
}

/** Kept for older callers: a guess from length alone is no longer made, so this only says "long" for over 3 minutes. */
export function formatFromDuration(seconds: number | null | undefined): 'short' | 'long' {
  return formatFromSignals({ duration_seconds: seconds }).format;
}

/** The library's link for a YouTube video of that format. */
export function youtubeUrl(id: string, format: 'short' | 'long'): string {
  return format === 'short' ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`;
}

/**
 * The one-off correction for saves labelled Short by length alone: when YouTube's player shape says the video is wider
 * than tall, it is a long video, so the label and its /shorts/ link go back to a watch link. Null when nothing changes.
 * Only ever turns a Short into a long video, and only on a sure answer.
 */
export function formatCorrection(v: { platform_id: string; format: string }, yt: { duration_seconds?: number | null; width?: number; height?: number }): { format: 'long'; url: string } | null {
  if (v.format !== 'short') return null;
  const r = formatFromSignals({ duration_seconds: yt.duration_seconds, width: yt.width, height: yt.height });
  return r.sure && r.format === 'long' ? { format: 'long', url: youtubeUrl(v.platform_id, 'long') } : null;
}

export function alertMessage(a: { library: string; account: string | null; title: string | null; ratio: number; url: string }): string {
  const who = a.account ?? 'A tracked account';
  const what = a.title ? `"${cutText(a.title, 120)}"` : 'A post';
  return `${a.library}: ${what} by ${who} has ${a.ratio}x its usual views.\n${a.url}`;
}

// ---------- YouTube channel by @name or /user/ name ----------

/** Which channels.list filter to use for an account handle saved as "@name", "user:name" or a UC… channel ID. */
export function channelLookup(handle: string): { forHandle?: string; forUsername?: string; id?: string } | null {
  if (/^UC[A-Za-z0-9_-]{22}$/.test(handle)) return { id: handle };
  const at = handle.match(/^@([A-Za-z0-9._-]{3,30})$/);
  if (at) return { forHandle: `@${at[1]}` };
  const user = handle.match(/^user:([A-Za-z0-9]{1,40})$/);
  if (user) return { forUsername: user[1] };
  return null;
}

export function parseChannel(body: unknown): { id: string; title?: string; subscribers?: number } | null {
  const item = (obj(body).items as unknown[] | undefined)?.[0];
  const id = s(obj(item).id);
  if (!id || !/^UC[A-Za-z0-9_-]{22}$/.test(id)) return null;
  return { id, title: s(obj(obj(item).snippet).title), subscribers: n(obj(obj(item).statistics).subscriberCount) };
}

// ---------- Instagram (official Graph API, Business Discovery) ----------

export const IG_MEDIA_FIELDS = 'id,caption,like_count,comments_count,view_count,media_type,media_product_type,permalink,timestamp,thumbnail_url';

/** The Business Discovery request for one username; `limit` posts, newest first. */
export function igDiscoveryUrl(base: string, igUserId: string, username: string, limit: number, mediaFields = IG_MEDIA_FIELDS): string | null {
  if (!/^\d{5,25}$/.test(igUserId) || !/^[A-Za-z0-9._]{1,30}$/.test(username)) return null;
  const fields = `business_discovery.username(${username}){username,name,biography,website,profile_picture_url,followers_count,media_count,media.limit(${Math.min(Math.max(limit, 1), 50)}){${mediaFields}}}`;
  const u = new URL(`${base.replace(/\/$/, '')}/${igUserId}`);
  u.searchParams.set('fields', fields);
  return u.toString();
}

export interface IgPost { platform_id: string; url: string; caption?: string; published_at?: string; thumbnail_url?: string; views?: number; likes?: number; comments?: number }
export interface IgProfile { username: string; name?: string; bio?: string; bio_link?: string; avatar_url?: string; followers?: number; posts: IgPost[] }

/** Reads a Business Discovery answer. Keeps video posts (Reels and videos) only, since this is a video library. */
export function parseIgDiscovery(body: unknown): IgProfile | null {
  const bd = obj(obj(body).business_discovery);
  const username = s(bd.username);
  if (!username) return null;
  const data = obj(bd.media).data;
  const posts: IgPost[] = (Array.isArray(data) ? data : []).flatMap((m) => {
    const o = obj(m);
    const isVideo = o.media_type === 'VIDEO' || o.media_product_type === 'REELS';
    const permalink = s(o.permalink);
    const code = permalink?.match(/^https:\/\/www\.instagram\.com\/(?:[A-Za-z0-9._]+\/)?(?:reel|reels|p|tv)\/([A-Za-z0-9_-]{5,40})\/?/)?.[1];
    const id = code ?? s(o.id);
    if (!isVideo || !id) return [];
    const url = code ? `https://www.instagram.com/reel/${code}/` : permalink && /^https:\/\//.test(permalink) ? permalink : null;
    if (!url) return [];
    const thumb = s(o.thumbnail_url);
    return [{
      platform_id: id, url,
      ...(s(o.caption) ? { caption: s(o.caption)!.slice(0, 5000) } : {}),
      ...(s(o.timestamp) ? { published_at: s(o.timestamp) } : {}),
      ...(thumb && /^https:\/\//.test(thumb) ? { thumbnail_url: thumb } : {}),
      ...(n(o.view_count) !== undefined ? { views: n(o.view_count) } : {}),
      ...(n(o.like_count) !== undefined ? { likes: n(o.like_count) } : {}),
      ...(n(o.comments_count) !== undefined ? { comments: n(o.comments_count) } : {}),
    }];
  });
  return { username, ...(s(bd.name) ? { name: s(bd.name) } : {}), ...(s(bd.biography) ? { bio: s(bd.biography)!.slice(0, 1000) } : {}),
    ...(httpUrl(bd.website) ? { bio_link: httpUrl(bd.website) } : {}), ...(httpUrl(bd.profile_picture_url) ? { avatar_url: httpUrl(bd.profile_picture_url) } : {}), ...(n(bd.followers_count) !== undefined ? { followers: n(bd.followers_count) } : {}), posts };
}

/** Turns a Graph API error into a short message people can act on. */
export function igErrorMessage(body: unknown, status: number): string {
  const e = obj(obj(body).error);
  const code = n(e.code);
  const msg = s(e.message) ?? `Instagram answered ${status}`;
  if (code === 190) return 'Instagram access token expired or is invalid; make a new one (see the setup guide)';
  if (code === 110 || /business_discovery|Cannot find User|does not exist/i.test(msg)) return 'Not found as a Business or Creator account; only those can be tracked';
  if (code === 4 || code === 17 || code === 32 || code === 613) return 'Instagram rate limit reached; it will try again tomorrow';
  return msg.slice(0, 200);
}
