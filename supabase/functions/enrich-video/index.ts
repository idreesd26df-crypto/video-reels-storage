// Fills a saved video's details from official sources after a save.
// Runs with the caller's own login, so row-level security decides what they may change.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { parseTikTokOembed, parseYouTubeVideo } from '../_shared/enrich.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const auth = req.headers.get('Authorization');
  if (!auth) return json({ error: 'login required' }, 401);

  let videoId: unknown;
  try { ({ videoId } = await req.json()); } catch { return json({ error: 'bad JSON' }, 400); }
  if (typeof videoId !== 'string' || !UUID.test(videoId)) return json({ error: 'videoId must be a UUID' }, 400);

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } },
  });
  const { data: video, error } = await db.from('videos').select('*').eq('id', videoId).maybeSingle();
  if (error) return json({ error: error.message }, 500);
  if (!video) return json({ error: 'not found' }, 404);

  const filled: string[] = [];
  try {
    if (video.platform === 'youtube') {
      const key = Deno.env.get('YOUTUBE_API_KEY');
      if (!key) return json({ filled, note: 'YOUTUBE_API_KEY is not set' });
      const api = new URL('https://www.googleapis.com/youtube/v3/videos');
      api.searchParams.set('part', 'snippet,statistics,contentDetails');
      api.searchParams.set('id', video.platform_id);
      api.searchParams.set('key', key);
      const res = await fetch(api, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) return json({ filled, note: `YouTube API answered ${res.status}` });
      const yt = parseYouTubeVideo(await res.json());
      if (!yt) return json({ filled, note: 'video not found on YouTube' });

      let accountId: string | null = video.account_id;
      if (yt.channel_id) {
        const { data: acc } = await db.from('accounts').upsert({
          library_id: video.library_id, platform: 'youtube', handle: yt.channel_id,
          platform_account_id: yt.channel_id, display_name: yt.channel_title ?? null,
          url: `https://www.youtube.com/channel/${yt.channel_id}`, updated_at: new Date().toISOString(),
        }, { onConflict: 'library_id,platform,handle' }).select('id').single();
        if (acc) { accountId = acc.id; filled.push('account'); }
      }
      await db.from('videos').update({
        title: yt.title ?? video.title,
        caption: video.caption ?? yt.caption ?? null,
        published_at: yt.published_at ?? video.published_at,
        thumbnail_url: yt.thumbnail_url ?? video.thumbnail_url,
        account_id: accountId,
        updated_at: new Date().toISOString(),
      }).eq('id', video.id);
      filled.push('title', 'published_at', 'thumbnail_url');
      if (Object.keys(yt.stats).length) {
        await db.from('video_stats').insert({ library_id: video.library_id, video_id: video.id, ...yt.stats, source: 'api' });
        filled.push('stats');
      }
    } else if (video.platform === 'tiktok') {
      const api = new URL('https://www.tiktok.com/oembed');
      api.searchParams.set('url', video.url);
      const res = await fetch(api, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) return json({ filled, note: `TikTok oEmbed answered ${res.status}` });
      const o = parseTikTokOembed(await res.json());
      const patch: Record<string, string> = {};
      if (!video.title && o.title) patch.title = o.title;
      if (!video.thumbnail_url && o.thumbnail_url) patch.thumbnail_url = o.thumbnail_url;
      if (Object.keys(patch).length) {
        await db.from('videos').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', video.id);
        filled.push(...Object.keys(patch));
      }
    }
    return json({ filled });
  } catch (e) {
    return json({ filled, note: `lookup failed: ${(e as Error).message}` });
  }
});
