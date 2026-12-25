// Fills a saved video's details from official sources after a save.
// Runs with the caller's own login, so row-level security decides what they may change.
import { channelLookup, igDiscoveryUrl, igErrorMessage, parseChannel, parseIgDiscovery, parseTikTokOembed, parseYouTubeVideo } from '../_shared/enrich.ts';
import { Rest } from '../_shared/rest.ts';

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

  let videoId: unknown, accountId: unknown;
  try { ({ videoId, accountId } = await req.json()); } catch { return json({ error: 'bad JSON' }, 400); }
  const db = new Rest(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, auth);
  if (typeof accountId === 'string') {
    if (!UUID.test(accountId)) return json({ error: 'accountId must be a UUID' }, 400);
    return json(await checkAccount(db, accountId));
  }
  if (typeof videoId !== 'string' || !UUID.test(videoId)) return json({ error: 'videoId must be a UUID' }, 400);

  let video: any;
  try { [video] = await db.select('videos', `id=eq.${videoId}&select=*`); }
  catch (e) { return json({ error: (e as Error).message }, 500); }
  if (!video) return json({ error: 'not found' }, 404);

  const filled: string[] = [];
  try {
    if (video.platform === 'youtube') {
      const key = Deno.env.get('YOUTUBE_API_KEY');
      if (!key) return json({ filled, note: 'YOUTUBE_API_KEY is not set' });
      const api = new URL(`${Deno.env.get('YOUTUBE_API_BASE') ?? 'https://www.googleapis.com/youtube/v3'}/videos`);
      api.searchParams.set('part', 'snippet,statistics,contentDetails');
      api.searchParams.set('id', video.platform_id);
      api.searchParams.set('key', key);
      const res = await fetch(api, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) return json({ filled, note: `YouTube API answered ${res.status}` });
      const yt = parseYouTubeVideo(await res.json());
      if (!yt) return json({ filled, note: 'video not found on YouTube' });

      let accountId: string | null = video.account_id;
      if (yt.channel_id) {
        const [acc] = await db.upsert('accounts', {
          library_id: video.library_id, platform: 'youtube', handle: yt.channel_id,
          platform_account_id: yt.channel_id, display_name: yt.channel_title ?? null,
          url: `https://www.youtube.com/channel/${yt.channel_id}`, updated_at: new Date().toISOString(),
        }, 'library_id,platform,handle');
        if (acc) { accountId = acc.id; filled.push('account'); }
      }
      await db.update('videos', `id=eq.${video.id}`, {
        title: yt.title ?? video.title,
        caption: video.caption ?? yt.caption ?? null,
        published_at: yt.published_at ?? video.published_at,
        thumbnail_url: yt.thumbnail_url ?? video.thumbnail_url,
        account_id: accountId,
        updated_at: new Date().toISOString(),
      });
      filled.push('title', 'published_at', 'thumbnail_url');
      if (Object.keys(yt.stats).length) {
        await db.insert('video_stats', { library_id: video.library_id, video_id: video.id, ...yt.stats, source: 'api' });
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
        await db.update('videos', `id=eq.${video.id}`, { ...patch, updated_at: new Date().toISOString() });
        filled.push(...Object.keys(patch));
      }
    }
    return json({ filled });
  } catch (e) {
    return json({ filled, note: `lookup failed: ${(e as Error).message}` });
  }
});

/** Right after someone adds a competitor: find the YouTube channel behind an @name, or check an Instagram account can be tracked. */
async function checkAccount(db: Rest, accountId: string): Promise<{ ok: boolean; accountId?: string; note?: string }> {
  let acc: any;
  try { [acc] = await db.select('accounts', `id=eq.${accountId}&select=id,library_id,platform,handle,post_limit`); } catch (e) { return { ok: false, note: (e as Error).message }; }
  if (!acc) return { ok: false, note: 'not found' };
  const now = new Date().toISOString();
  if (acc.platform === 'youtube') {
    const key = Deno.env.get('YOUTUBE_API_KEY');
    if (!key) return { ok: false, note: 'YOUTUBE_API_KEY is not set' };
    const look = channelLookup(acc.handle);
    if (!look) return { ok: false, note: 'not a YouTube channel link' };
    const u = new URL(`${Deno.env.get('YOUTUBE_API_BASE') ?? 'https://www.googleapis.com/youtube/v3'}/channels`);
    u.searchParams.set('part', 'id,snippet,statistics');
    for (const [k, v] of Object.entries(look)) u.searchParams.set(k, v);
    u.searchParams.set('key', key);
    const res = await fetch(u, { signal: AbortSignal.timeout(8000) }).catch(() => null);
    const ch = res?.ok ? parseChannel(await res.json()) : null;
    if (!ch) {
      await db.update('accounts', `id=eq.${acc.id}`, { last_checked_at: now, last_error: 'YouTube has no channel with this name' });
      return { ok: false, note: 'channel not found' };
    }
    const id: string = await db.rpc('resolve_youtube_account', { acc: acc.id, channel_id: ch.id, title: ch.title ?? null });
    await db.update('accounts', `id=eq.${id}`, { last_checked_at: now, last_error: null });
    if (ch.subscribers !== undefined) await db.insert('account_snapshots', { library_id: acc.library_id, account_id: id, followers: ch.subscribers, source: 'api' });
    return { ok: true, accountId: id };
  }
  if (acc.platform === 'instagram') {
    const igUser = Deno.env.get('IG_USER_ID'); const token = Deno.env.get('IG_ACCESS_TOKEN');
    if (!igUser || !token) return { ok: false, note: 'Instagram tracking is not set up (README step 7)' };
    const url = igDiscoveryUrl(Deno.env.get('IG_GRAPH_BASE') ?? 'https://graph.facebook.com/v27.0', igUser, acc.handle, 1, 'id');
    if (!url) return { ok: false, note: 'not an Instagram username' };
    const res = await fetch(`${url}&access_token=${encodeURIComponent(token)}`, { signal: AbortSignal.timeout(8000) }).catch(() => null);
    const body = res ? await res.json().catch(() => ({})) : {};
    const p = res?.ok ? parseIgDiscovery(body) : null;
    if (!p) {
      const msg = res ? igErrorMessage(body, res.status) : 'Instagram did not answer';
      await db.update('accounts', `id=eq.${acc.id}`, { last_checked_at: now, last_error: msg });
      return { ok: false, note: msg };
    }
    await db.update('accounts', `id=eq.${acc.id}`, { display_name: p.name ?? null, last_checked_at: now, last_error: null });
    if (p.followers !== undefined) await db.insert('account_snapshots', { library_id: acc.library_id, account_id: acc.id, followers: p.followers, source: 'api' });
    return { ok: true, accountId: acc.id };
  }
  return { ok: true, accountId: acc.id, note: 'nothing to check for this platform' };
}
