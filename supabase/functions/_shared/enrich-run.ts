// Fills a saved video's details from official sources. Used by enrich-video (as the member) and quick-save (as the server).
import { formatFromDuration, parseTikTokOembed, parseYouTubeVideo } from './enrich.ts';
import { Rest } from './rest.ts';

const env = (k: string) => (typeof Deno !== 'undefined' ? Deno.env.get(k) : undefined);

/** The daily run's query for saved videos that still have no details: newest first, at most `limit`, 3 tries each. */
export function missingDetailsQuery(nowMs: number, limit = 25, days = 60): string {
  const since = new Date(nowMs - days * 86400_000).toISOString();
  return `source=eq.saved&title=is.null&enrich_attempts=lt.3&created_at=gte.${since}&platform=in.(youtube,tiktok)` +
    `&select=*&order=created_at.desc&limit=${Math.max(1, Math.min(limit, 50))}`;
}

export async function enrichVideo(db: Rest, video: any): Promise<{ filled: string[]; note?: string }> {
  const filled: string[] = [];
  try {
    if (video.platform === 'youtube') {
      const key = env('YOUTUBE_API_KEY');
      if (!key) return { filled, note: 'YOUTUBE_API_KEY is not set' };
      const api = new URL(`${env('YOUTUBE_API_BASE') ?? 'https://www.googleapis.com/youtube/v3'}/videos`);
      api.searchParams.set('part', 'snippet,statistics,contentDetails');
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
      // A watch?v= link from a phone doesn't say whether it is a Short; the length does
      if (!['extension', 'tracked'].includes(video.saved_via ?? 'extension') && yt.duration_seconds != null && !String(video.url).includes('/shorts/')) {
        patch.format = formatFromDuration(yt.duration_seconds);
        if (patch.format === 'short') patch.url = `https://www.youtube.com/shorts/${video.platform_id}`;
        filled.push('format');
      }
      await db.update('videos', `id=eq.${video.id}`, patch);
      // Report only what this lookup actually added or changed
      for (const k of ['title', 'published_at', 'thumbnail_url'] as const) if (patch[k] && patch[k] !== video[k]) filled.push(k);
      if (Object.keys(yt.stats).length) {
        await db.insert('video_stats', { library_id: video.library_id, video_id: video.id, ...yt.stats, source: 'api' });
        filled.push('stats');
      }
    } else if (video.platform === 'tiktok') {
      const api = new URL(env('TIKTOK_OEMBED_URL') ?? 'https://www.tiktok.com/oembed');
      api.searchParams.set('url', video.url);
      const res = await fetch(api, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) return { filled, note: `TikTok oEmbed answered ${res.status}` };
      const o = parseTikTokOembed(await res.json());
      const patch: Record<string, string> = {};
      if (!video.title && o.title) patch.title = o.title;
      if (!video.thumbnail_url && o.thumbnail_url) patch.thumbnail_url = o.thumbnail_url;
      // Phone saves don't know the creator; oEmbed does
      if (!video.account_id && o.author_handle && /^[A-Za-z0-9._]{1,40}$/.test(o.author_handle)) {
        const [acc] = await db.upsert('accounts', {
          library_id: video.library_id, platform: 'tiktok', handle: o.author_handle,
          url: `https://www.tiktok.com/@${o.author_handle}`, updated_at: new Date().toISOString(),
        }, 'library_id,platform,handle');
        if (acc) patch.account_id = acc.id;
        if (/\/@\/video\/|\/share\/video\/|\/embed\//.test(video.url)) patch.url = `https://www.tiktok.com/@${o.author_handle}/video/${video.platform_id}`;
      }
      if (Object.keys(patch).length) {
        await db.update('videos', `id=eq.${video.id}`, { ...patch, updated_at: new Date().toISOString() });
        filled.push(...Object.keys(patch));
      }
    }
    return { filled };
  } catch (e) {
    return { filled, note: `lookup failed: ${(e as Error).message}` };
  }
}
