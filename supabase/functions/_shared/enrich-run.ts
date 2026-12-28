// Fills a saved video's details from official sources. Used by enrich-video (as the member) and quick-save (as the server).
import { formatFromSignals, parseTikTokOembed, parseYouTubeVideo, youtubeUrl, YT_VIDEO_PARTS } from './enrich.ts';
import { Rest } from './rest.ts';

const env = (k: string) => (typeof Deno !== 'undefined' ? Deno.env.get(k) : undefined);

/** The daily run's query for saved videos that still have no details: newest first, at most `limit`, 3 tries each. */
export function missingDetailsQuery(nowMs: number, limit = 25, days = 60): string {
  const since = new Date(nowMs - days * 86400_000).toISOString();
  return `source=eq.saved&title=is.null&enrich_attempts=lt.3&created_at=gte.${since}&platform=in.(youtube,tiktok)` +
    `&select=*&order=created_at.desc&limit=${Math.max(1, Math.min(limit, 50))}`;
}

/**
 * The daily run's query for YouTube videos labelled Short that were never checked against YouTube's player shape
 * (older saves were labelled by length alone): newest first, at most `limit` (one videos.list call takes 50).
 */
export function formatRecheckQuery(limit = 50): string {
  return `platform=eq.youtube&format=eq.short&format_checked_at=is.null&select=id,platform_id,format,url` +
    `&order=created_at.desc&limit=${Math.max(1, Math.min(limit, 50))}`;
}

export async function enrichVideo(db: Rest, video: any): Promise<{ filled: string[]; note?: string }> {
  const filled: string[] = [];
  try {
    if (video.platform === 'youtube') {
      const key = env('YOUTUBE_API_KEY');
      if (!key) return { filled, note: 'YOUTUBE_API_KEY is not set' };
      const api = new URL(`${env('YOUTUBE_API_BASE') ?? 'https://www.googleapis.com/youtube/v3'}/videos`);
      api.searchParams.set('part', YT_VIDEO_PARTS.part);
      api.searchParams.set('maxHeight', YT_VIDEO_PARTS.maxHeight);
      api.searchParams.set('id', video.platform_id);
      api.searchParams.set('key', key);
      const res = await fetch(api, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) return { filled, note: `YouTube API answered ${res.status}` };
      const yt = parseYouTubeVideo(await res.json());
      if (!yt) return { filled, note: 'video not found on YouTube' };

      let accountId: string | null = video.account_id;
      if (yt.channel_id) {
        const [acc] = await db.upsert('accounts', {
          library_id: video.library_id, platform: 'youtube', handle: yt.channel_id,
          platform_account_id: yt.channel_id, display_name: yt.channel_title ?? null,
          url: `https://www.youtube.com/channel/${yt.channel_id}`, updated_at: new Date().toISOString(),
        }, 'library_id,platform,handle');
        if (acc) { accountId = acc.id; filled.push('account'); }
      }
      const patch: Record<string, unknown> = {
        title: yt.title ?? video.title,
        caption: video.caption ?? yt.caption ?? null,
        published_at: yt.published_at ?? video.published_at,
        thumbnail_url: yt.thumbnail_url ?? video.thumbnail_url,
        account_id: accountId,
        updated_at: new Date().toISOString(),
      };
      // A watch?v= link doesn't say whether it is a Short. The player's shape does (length alone doesn't: a 19-second
      // horizontal clip is a long video). A /shorts/ link saved from the extension is already sure, so it is left alone.
      const fmt = formatFromSignals({ url: video.saved_via === 'extension' ? video.url : null, duration_seconds: yt.duration_seconds, width: yt.width, height: yt.height });
      if (video.saved_via !== 'tracked' && fmt.sure && fmt.format !== video.format) {
        patch.format = fmt.format;
        patch.url = youtubeUrl(video.platform_id, fmt.format);
        filled.push('format');
      }
      await db.update('videos', `id=eq.${video.id}`, patch);
      // Marks the format as checked against YouTube's answer (separate, so an older database without the column still works)
      await db.update('videos', `id=eq.${video.id}`, { format_checked_at: new Date().toISOString() }).catch(() => undefined);
      // Report only what this lookup actually added or changed
      for (const k of ['title', 'published_at', 'thumbnail_url'] as const) if (patch[k] && patch[k] !== video[k]) filled.push(k);
      if (Object.keys(yt.stats).length) {
        await db.insert('video_stats', { library_id: video.library_id, video_id: video.id, ...yt.stats, source: 'api' });
        filled.push('stats');
      }
    } else if (video.platform === 'tiktok') {
      const o = await tiktokOembed(video);
      if ('note' in o) return { filled, note: o.note };
      const patch: Record<string, string> = {};
      if (!video.title && o.title) patch.title = o.title;
      if (!video.thumbnail_url && o.thumbnail_url) patch.thumbnail_url = o.thumbnail_url;
      // Phone and web saves don't know the creator; oEmbed does. Its own step: if the account can't be written, the
      // title and thumbnail are still filled (before 0.8.4 a failed account write lost them too)
      if (!video.account_id && o.author_handle && /^[A-Za-z0-9._]{1,40}$/.test(o.author_handle)) {
        try {
          const [acc] = await db.upsert('accounts', {
            library_id: video.library_id, platform: 'tiktok', handle: o.author_handle,
            url: `https://www.tiktok.com/@${o.author_handle}`, updated_at: new Date().toISOString(),
          }, 'library_id,platform,handle');
          if (acc) patch.account_id = acc.id;
        } catch { /* the details below still go in */ }
        if (/\/@\/video\/|\/share\/video\/|\/embed\//.test(video.url)) patch.url = `https://www.tiktok.com/@${o.author_handle}/video/${video.platform_id}`;
      }
      if (Object.keys(patch).length) {
        await db.update('videos', `id=eq.${video.id}`, { ...patch, updated_at: new Date().toISOString() });
        filled.push(...Object.keys(patch));
      } else if (!o.title && !o.thumbnail_url) return { filled, note: 'TikTok gave no title or picture for this video. Open it on TikTok with the extension to fill them in' };
    }
    return { filled };
  } catch (e) {
    return { filled, note: `lookup failed: ${(e as Error).message}` };
  }
}

/**
 * The link TikTok's public oEmbed is asked about: the video's own page, without tracking parameters (a link with
 * ?_t= or ?is_from_webapp= can make oEmbed answer an error). Links saved without the creator's name use TikTok's
 * "@" placeholder, which oEmbed also reads.
 */
export function tiktokOembedTarget(video: { url?: string | null; platform_id: string }): string {
  try {
    const u = new URL(String(video.url ?? ''));
    const m = u.pathname.match(/^\/@([^/]*)\/video\/(\d+)/);
    if (/(^|\.)tiktok\.com$/.test(u.hostname) && m && m[2] === video.platform_id) return `https://www.tiktok.com/@${m[1]}/video/${m[2]}`;
  } catch { /* not a link: built from the id below */ }
  return `https://www.tiktok.com/@/video/${video.platform_id}`;
}

/** Asks TikTok's public oEmbed (no key, the official embed endpoint) for a video's title, creator and thumbnail. */
export async function tiktokOembed(video: { url?: string | null; platform_id: string }, f: typeof fetch = fetch): Promise<ReturnType<typeof parseTikTokOembed> | { note: string }> {
  const api = new URL(env('TIKTOK_OEMBED_URL') ?? 'https://www.tiktok.com/oembed');
  api.searchParams.set('url', tiktokOembedTarget(video));
  // Answers as JSON; a plain, honest client name (some edge servers turn away requests that send none)
  const res = await f(api, { headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0 (compatible; VideoLibrary/0.8; oEmbed)' }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) return { note: `TikTok oEmbed answered ${res.status}` };
  let body: unknown;
  try { body = await res.json(); } catch { return { note: 'TikTok oEmbed did not answer with JSON' }; }
  // An error can come back as 200 with a code and a message instead of the details
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  if (!('title' in b) && !('thumbnail_url' in b) && ('code' in b || 'message' in b || 'status_msg' in b)) return { note: `TikTok oEmbed: ${String(b.message ?? b.status_msg ?? b.code).slice(0, 120)}` };
  return parseTikTokOembed(body);
}
