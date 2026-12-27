// Saves a video link from a phone: the installed app's Share screen, iPhone Shortcuts, the Android app, the Telegram-free paths.
// Two ways in: a personal save key (header x-save-key, for Shortcuts and the Android app) or the member's own login.
// GET returns the public settings the app needs (the push key). Nothing secret.
import { readSharedLink } from '../_shared/links.ts';
import { Rest } from '../_shared/rest.ts';
import { enrichVideo } from '../_shared/enrich-run.ts';
import { notifyFriends } from '../_shared/push-run.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-save-key',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};
const VIA = new Set(['share', 'shortcut', 'app', 'android', 'web', 'import']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function reply(body: Record<string, unknown>, status: number, asText: boolean) {
  if (asText) return new Response(String(body.message ?? body.error ?? ''), { status, headers: { ...cors, 'Content-Type': 'text/plain; charset=utf-8' } });
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}

function when(iso: string | null | undefined) {
  if (!iso) return '';
  const d = new Date(iso);
  return ` on ${d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })}`;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const url = new URL(req.url);
  const asText = url.searchParams.get('format') === 'text';
  if (req.method === 'GET') {
    return reply({ vapidPublicKey: Deno.env.get('VAPID_PUBLIC_KEY') ?? null, telegramBot: Deno.env.get('TELEGRAM_BOT_USERNAME') ?? null }, 200, false);
  }
  if (req.method !== 'POST') return reply({ error: 'POST only' }, 405, asText);

  let body: any;
  try { body = await req.json(); } catch { return reply({ error: 'Send JSON with a "url" or "text" field' }, 400, asText); }
  if (!body || typeof body !== 'object') return reply({ error: 'Send JSON with a "url" or "text" field' }, 400, asText);

  const base = Deno.env.get('SUPABASE_URL')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const service = new Rest(base, serviceKey, `Bearer ${serviceKey}`);
  const saveKey = req.headers.get('x-save-key');
  const auth = req.headers.get('Authorization');

  let uid: string | null = null;
  if (saveKey) {
    try { uid = await service.rpc('use_save_key', { raw: saveKey.trim() }); }
    catch (e) {
      const code = (e as { code?: string }).code;
      if (code === 'VL429') return reply({ error: 'Too many saves this hour with this key. Try again later.' }, 429, asText);
      return reply({ error: 'This save key is not valid. Make a new one in Settings.' }, 401, asText);
    }
  } else if (!auth) {
    return reply({ error: 'Sign in, or send your save key in the x-save-key header' }, 401, asText);
  }

  const anonRest = auth ? new Rest(base, Deno.env.get('SUPABASE_ANON_KEY')!, auth) : null;
  const save = (p: unknown) => (uid ? service.rpc('save_link_core', { uid, p }) : anonRest!.rpc('save_link', { p }));

  // Import: up to 50 links at once from a TikTok or Instagram data download
  if (Array.isArray(body.links)) {
    if (body.links.length > 50) return reply({ error: 'Send at most 50 links at a time' }, 400, asText);
    const counts = { saved: 0, existing: 0, skipped: 0 }; const fresh: string[] = [];
    const lib = typeof body.library_id === 'string' && UUID.test(body.library_id) ? body.library_id : null;
    for (const raw of body.links) {
      const l = typeof raw === 'string' ? await readSharedLink({ url: raw }) : null;
      if (!l) { counts.skipped++; continue; }
      try {
        const r: any = await save({ platform: l.platform, platform_id: l.platform_id, format: l.format, url: l.url, library_id: lib, saved_via: 'import', inbox: true });
        if (r.status === 'saved') { counts.saved++; fresh.push(r.video_id); } else counts.existing++;
      } catch (e) {
        const code = (e as { code?: string }).code;
        if (code === 'VL401' || code === 'VL403') return reply({ error: (e as Error).message, ...counts }, code === 'VL401' ? 401 : 403, asText);
        counts.skipped++;
      }
    }
    const work = (async () => {
      for (const id of fresh) { const [video] = await service.select('videos', `id=eq.${id}&select=*`); if (video) await enrichVideo(service, video); }
    })().catch(() => undefined);
    // @ts-ignore EdgeRuntime exists in Supabase's runtime
    if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work); else await work;
    return reply({ ...counts, message: `${counts.saved} new, ${counts.existing} already saved, ${counts.skipped} skipped` }, 200, asText);
  }

  const link = await readSharedLink({ url: body.url, text: body.text, title: body.title });
  if (!link) return reply({ error: 'No TikTok, Instagram or YouTube video link found in what was shared' }, 400, asText);

  const tags = Array.isArray(body.tags) ? body.tags.slice(0, 20).filter((t: any) => t && typeof t.name === 'string' && typeof t.kind === 'string') : [];
  const p = {
    platform: link.platform, platform_id: link.platform_id, format: link.format, url: link.url,
    library_id: typeof body.library_id === 'string' && UUID.test(body.library_id) ? body.library_id : null,
    folder_id: typeof body.folder_id === 'string' && UUID.test(body.folder_id) ? body.folder_id : null,
    client_id: typeof body.client_id === 'string' && UUID.test(body.client_id) ? body.client_id : null,
    notes: typeof body.notes === 'string' ? body.notes.slice(0, 5000) : null,
    saved_via: VIA.has(body.saved_via) ? body.saved_via : saveKey ? 'shortcut' : 'app',
    inbox: body.inbox === false ? false : true,
    tags,
  };

  let saved: any;
  try {
    saved = await save(p);
  } catch (e) {
    const err = e as { code?: string; message: string };
    const status = err.code === 'VL401' ? 401 : err.code === 'VL403' ? 403 : err.code === 'VL400' ? 400 : 500;
    return reply({ error: status === 500 ? 'Saving failed; try again' : err.message }, status, asText);
  }

  const name = saved.library_name ?? 'your library';
  const message = saved.status === 'exists'
    ? `Already in ${name}${saved.saved_by_name ? `, saved by ${saved.saved_by_name}${when(saved.saved_at)}` : ''}`
    : `Saved to the Inbox in ${name}`;

  if (saved.status === 'saved') {
    const work = (async () => {
      const [video] = await service.select('videos', `id=eq.${saved.video_id}&select=*`);
      if (video) await enrichVideo(service, video);
      await notifyFriends(service, saved.video_id);
    })().catch(() => undefined);
    // @ts-ignore EdgeRuntime exists in Supabase's runtime
    if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work); else await work;
  }
  return reply({ ...saved, platform: link.platform, url: link.url, message }, 200, asText);
});
