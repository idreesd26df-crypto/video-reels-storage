// Fills a saved video's details from official sources after a save.
// Runs with the caller's own login, so row-level security decides what they may change.
import { checkAccount, serviceRest, ytFetch } from '../_shared/check-account.ts';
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
