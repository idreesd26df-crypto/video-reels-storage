// Pure helpers for the enrich-video function. No imports, so they run in Deno and in Node tests.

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
  stats: { views?: number; likes?: number; comments?: number };
}

export function parseYouTubeVideo(body: unknown): YouTubeVideo | null {
  const item = (obj(body).items as unknown[] | undefined)?.[0];
  if (!item) return null;
  const sn = obj(obj(item).snippet), st = obj(obj(item).statistics), cd = obj(obj(item).contentDetails);
  const th = obj(sn.thumbnails);
  const stats: YouTubeVideo['stats'] = {};
  const views = n(st.viewCount), likes = n(st.likeCount), comments = n(st.commentCount);
  if (views !== undefined) stats.views = views;
  if (likes !== undefined) stats.likes = likes;
  if (comments !== undefined) stats.comments = comments;
  const out: YouTubeVideo = { stats };
  const put = <K extends keyof YouTubeVideo>(k: K, v: YouTubeVideo[K] | undefined) => { if (v !== undefined) out[k] = v; };
  put('title', s(sn.title));
  put('caption', s(sn.description));
  put('published_at', s(sn.publishedAt));
  put('thumbnail_url', httpUrl(obj(th.high).url) ?? httpUrl(obj(th.medium).url) ?? httpUrl(obj(th.default).url));
  put('channel_id', s(sn.channelId));
  put('channel_title', s(sn.channelTitle));
  const dur = s(cd.duration);
  put('duration_seconds', dur ? isoDurationSeconds(dur) : undefined);
  return out;
}

export function parseTikTokOembed(body: unknown): { title?: string; author_handle?: string; thumbnail_url?: string } {
  const b = obj(body);
  const out: { title?: string; author_handle?: string; thumbnail_url?: string } = {};
  const t = s(b.title), a = s(b.author_unique_id), th = httpUrl(b.thumbnail_url);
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

/** YouTube Shorts can be up to 3 minutes; longer is always a long video. A guess for shorter ones. */
export function formatFromDuration(seconds: number | null | undefined): 'short' | 'long' {
  return seconds != null && seconds <= 180 ? 'short' : 'long';
}

export function alertMessage(a: { library: string; account: string | null; title: string | null; ratio: number; url: string }): string {
  const who = a.account ?? 'A tracked account';
  const what = a.title ? `"${a.title.slice(0, 120)}"` : 'A post';
  return `${a.library}: ${what} by ${who} has ${a.ratio}x its usual views.\n${a.url}`;
}
