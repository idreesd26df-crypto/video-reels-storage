// Fills a saved video's details from official sources after a save.
// Runs with the caller's own login, so row-level security decides what they may change.
import { channelLookup, igDiscoveryUrl, igErrorMessage, IG_MEDIA_FIELDS, parseChannel, parseIgDiscovery } from '../_shared/enrich.ts';
import { parseIgCounts, uploadsToRead } from '../_shared/creator.ts';
import { readYouTubeChannel, storeInstagram, storeYouTubeChannel, type TrackedAccount } from '../_shared/creator-run.ts';
import { enrichVideo } from '../_shared/enrich-run.ts';
import { notifyFriends } from '../_shared/push-run.ts';
import { channelsInSearch, similarChannels, type SimilarChannel } from '../_shared/similar.ts';
import { tellAboutTasks } from '../_shared/task-run.ts';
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

  let videoId: unknown, accountId: unknown, taskIds: unknown, similar: unknown, libraryId: unknown;
  try { ({ videoId, accountId, taskIds, similar, libraryId } = await req.json()); } catch { return json({ error: 'bad JSON' }, 400); }
  const db = new Rest(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, auth);
  if (Array.isArray(taskIds)) {
    const service = serviceRest();
    const ids = taskIds.filter((t): t is string => typeof t === 'string' && UUID.test(t)).slice(0, 200);
    return json({ told: service ? await tellAboutTasks(db, service, auth, ids).catch(() => 0) : 0 });
  }
  if (typeof similar === 'string') {
    if (typeof libraryId !== 'string' || !UUID.test(libraryId)) return json({ error: 'libraryId must be a UUID' }, 400);
    return json(await findSimilar(db, libraryId, similar));
  }
  if (typeof accountId === 'string') {
    if (!UUID.test(accountId)) return json({ error: 'accountId must be a UUID' }, 400);
    return json(await checkAccount(db, accountId));
  }
  if (typeof videoId !== 'string' || !UUID.test(videoId)) return json({ error: 'videoId must be a UUID' }, 400);

  let video: any;
  try { [video] = await db.select('videos', `id=eq.${videoId}&select=*`); }
  catch (e) { return json({ error: (e as Error).message }, 500); }
  if (!video) return json({ error: 'not found' }, 404);
  // Viewers can see a video but not change it: say so plainly instead of failing half way
  const writable = await db.rpc('can_add', { lib: video.library_id, area: 'library' }).catch(() => null);
  if (writable !== true) return json({ error: 'You can only view this library, so you can\'t refresh its videos' }, 403);

  const result = await enrichVideo(db, video);
  // Friends who asked for it get a push about a new save (once per video)
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (serviceKey && video.source === 'saved') {
    const service = new Rest(Deno.env.get('SUPABASE_URL')!, serviceKey, `Bearer ${serviceKey}`);
    const work = notifyFriends(service, video.id).catch(() => 0);
    // @ts-ignore EdgeRuntime exists in Supabase's runtime
    if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work); else await work;
  }
  return json(result);
});

/** Right after someone adds a competitor: find the YouTube channel behind an @name, or check an Instagram account can be tracked. */
function serviceRest(): Rest | null {
  const k = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  return k ? new Rest(Deno.env.get('SUPABASE_URL')!, k, `Bearer ${k}`) : null;
}

/** The YouTube Data API with the server key (GET only; throws on an error answer). */
function ytFetch(key: string) {
  return async (path: string, params: Record<string, string>) => {
    const u = new URL(`${Deno.env.get('YOUTUBE_API_BASE') ?? 'https://www.googleapis.com/youtube/v3'}/${path}`);
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
    u.searchParams.set('key', key);
    const r = await fetch(u, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(`YouTube ${path} answered ${r.status}`);
    return r.json();
  };
}

/** YouTube channels whose recent videos match some words (0.13): one official search and one read of their totals. Nothing is stored. */
async function findSimilar(db: Rest, libraryId: string, words: string): Promise<{ ok: boolean; note?: string; channels?: SimilarChannel[] }> {
  const q = words.replace(/\s+/g, ' ').trim().slice(0, 120);
  if (q.length < 2) return { ok: false, note: 'Type a few words about the niche' };
  if ((await db.rpc('can_add', { lib: libraryId, area: 'competitors' }).catch(() => null)) !== true) return { ok: false, note: 'You can only view this library' };
  const key = Deno.env.get('YOUTUBE_API_KEY');
  if (!key) return { ok: false, note: 'YOUTUBE_API_KEY is not set' };
  try { await db.rpc('take_ai_quota', { what: 'similar' }); } catch (e) { return { ok: false, note: (e as Error).message }; }
  const yt = ytFetch(key);
  try {
    const found = channelsInSearch(await yt('search', { part: 'snippet', type: 'video', q, maxResults: '50', publishedAfter: new Date(Date.now() - 180 * 86400_000).toISOString() }));
    if (!found.length) return { ok: true, channels: [] };
    return { ok: true, channels: similarChannels(found, await yt('channels', { part: 'snippet,statistics', id: found.map((c) => c.id).slice(0, 50).join(','), maxResults: '50' })) };
  } catch (e) {
    return { ok: false, note: /answered (403|429)/.test((e as Error).message) ? 'YouTube’s free searches for today are used up. Try again tomorrow' : 'YouTube did not answer. Try again in a moment' };
  }
}

async function checkAccount(db: Rest, accountId: string): Promise<{ ok: boolean; accountId?: string; note?: string; videos?: number }> {
  let acc: any;
  try { [acc] = await db.select('accounts', `id=eq.${accountId}&select=id,library_id,platform,handle,post_limit,last_checked_at`); } catch (e) { return { ok: false, note: (e as Error).message }; }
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
    // 0.9.0: subscribers, videos and channel views now, plus the newest uploads with their counts (the newest 200 once a
    // week) for Top videos. Written with the service key after this member's own access was checked above.
    const service = serviceRest();
    const writable = await db.rpc('can_add', { lib: acc.library_id, area: 'competitors' }).catch(() => null);
    if (service && writable === true) {
      try {
        const [row]: TrackedAccount[] = await service.select('accounts', `id=eq.${id}&select=id,library_id,post_limit,uploads_scanned_at`);
        // Pressed again within 10 minutes: totals only (1 unit), so a busy button can't use up the daily quota
        const recent = acc.last_checked_at && Date.now() - Date.parse(acc.last_checked_at) < 10 * 60_000 && row?.uploads_scanned_at;
        const plan = recent ? { count: 0, full: false } : uploadsToRead(row?.uploads_scanned_at, row?.post_limit ?? 20);
        const read = await readYouTubeChannel(ytFetch(key), ch.id, plan.count);
        const videos = row ? await storeYouTubeChannel(service, [row], read, plan.full) : 0;
        return { ok: true, accountId: id, videos };
      } catch (e) {
        if (!/upload|uploads_scanned_at|does not exist/i.test((e as Error).message)) return { ok: true, accountId: id, note: (e as Error).message.slice(0, 160) };
      }
    }
    if (ch.subscribers !== undefined) await db.insert('account_snapshots', { library_id: acc.library_id, account_id: id, followers: ch.subscribers, source: 'api' });
    return { ok: true, accountId: id };
  }
  if (acc.platform === 'instagram') {
    const igUser = Deno.env.get('IG_USER_ID'); const token = Deno.env.get('IG_ACCESS_TOKEN');
    if (!igUser || !token) return { ok: false, note: 'Instagram’s official numbers are not set up. The extension can send them from the creator’s profile page' };
    // 0.9.0: followers, posts and each recent video's counts in the same one call
    const url = igDiscoveryUrl(Deno.env.get('IG_GRAPH_BASE') ?? 'https://graph.facebook.com/v27.0', igUser, acc.handle, acc.post_limit ?? 20, IG_MEDIA_FIELDS);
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
    const service = serviceRest();
    const writable = await db.rpc('can_add', { lib: acc.library_id, area: 'competitors' }).catch(() => null);
    if (service && writable === true) {
      const videos = await storeInstagram(service, [{ id: acc.id, library_id: acc.library_id }], p, parseIgCounts(body)).catch(() => null);
      if (videos !== null) return { ok: true, accountId: acc.id, videos };
    }
    if (p.followers !== undefined) await db.insert('account_snapshots', { library_id: acc.library_id, account_id: acc.id, followers: p.followers, source: 'api' });
    return { ok: true, accountId: acc.id };
  }
  return { ok: true, accountId: acc.id, note: 'nothing to check for this platform' };
}
