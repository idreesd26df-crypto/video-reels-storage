// Saves a video link from a phone: the installed app's Share screen, iPhone Shortcuts, the Android app, the Telegram-free paths.
// Two ways in: a personal save key (header x-save-key, for Shortcuts and the Android app) or the member's own login.
// GET returns the public settings the app needs (the push key). Nothing secret.
// Speed: the answer goes back as soon as the row is saved. Short links get 5 s in total to open; details, AI and
// friends' push alerts run afterwards (EdgeRuntime.waitUntil), never before the answer.
import { parseAccountLink, readLinkError, readSharedCreator, readSharedLinkDetailed } from '../_shared/links.ts';
import { checkAccount } from '../_shared/check-account.ts';
import { askCreator, creatorMessage } from '../_shared/creator-link.ts';
import { Rest } from '../_shared/rest.ts';
import { enrichVideo } from '../_shared/enrich-run.ts';
import { notifyFriends } from '../_shared/push-run.ts';
import { buildSavePayload, saveMessage } from '../_shared/save-payload.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-save-key',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  // Browsers ask "may I send this?" (a preflight, one more round trip) before every POST; this lets them remember the
  // answer for 2 hours (Chrome's longest) instead of 5 seconds
  'Access-Control-Max-Age': '7200',
};
/** Each database call gets this long; the answer must come back fast, so a stuck call fails instead of hanging. */
const DB_TIMEOUT_MS = 10000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function reply(body: Record<string, unknown>, status: number, asText: boolean) {
  if (asText) return new Response(String(body.message ?? body.error ?? ''), { status, headers: { ...cors, 'Content-Type': 'text/plain; charset=utf-8' } });
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
}

/** "a•••@example.com": enough to recognise the account, not enough to read it off a phone screen. */
export function maskEmail(email: string | null | undefined): string | null {
  if (!email || !email.includes('@')) return null;
  const [user, domain] = email.split('@');
  return `${user!.slice(0, 1)}•••@${domain}`;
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
  const service = new Rest(base, serviceKey, `Bearer ${serviceKey}`, DB_TIMEOUT_MS);
  // Background work (details, push) has no answer waiting on it, so it keeps the plain client
  const background = new Rest(base, serviceKey, `Bearer ${serviceKey}`);
  const saveKey = req.headers.get('x-save-key');
  const auth = req.headers.get('Authorization');

  let uid: string | null = null;
  if (saveKey) {
    try { uid = await service.rpc('use_save_key', { raw: saveKey.trim() }); }
    catch (e) {
      const code = (e as { code?: string }).code;
      if (code === 'VL429') return reply({ error: 'Too many saves this hour with this key. Try again later.' }, 429, asText);
      if (code === 'timeout' || code === 'network') return reply({ error: 'The library is slow to answer right now. Try again in a moment.', retry: true }, 503, asText);
      return reply({ error: 'This save key is not valid. Make a new one in Settings.' }, 401, asText);
    }
  } else if (!auth) {
    return reply({ error: 'Sign in, or send your save key in the x-save-key header' }, 401, asText);
  }

  // "Who is this key for?": the Android app shows it as "Connected as …", so a phone can tell whose save key it holds.
  // Only the save key's own account is described, and its email only in part.
  if (body.whoami === true) {
    if (!uid) return reply({ error: 'Send your save key in the x-save-key header' }, 400, asText);
    try {
      const [prof] = await service.select('profiles', `id=eq.${uid}&select=display_name,default_library_id`);
      const [lib] = prof?.default_library_id ? await service.select('libraries', `id=eq.${prof.default_library_id}&select=name`) : [];
      let email: string | null = null;
      try {
        const res = await fetch(`${base}/auth/v1/admin/users/${uid}`, { headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` }, signal: AbortSignal.timeout(5000) });
        if (res.ok) email = ((await res.json()) as { email?: string }).email ?? null;
      } catch { /* the name is enough */ }
      const name = (prof?.display_name as string | undefined)?.trim() || 'your account';
      const shown = maskEmail(email);
      const where = lib?.name ? ` · saves go to ${lib.name}` : '';
      return reply({ name, email: shown, library_name: lib?.name ?? null, message: `Connected as ${name}${shown ? ` (${shown})` : ''}${where}` }, 200, asText);
    } catch {
      return reply({ error: 'The library is slow to answer right now. Try again in a moment.', retry: true }, 503, asText);
    }
  }

  // 0.19.0: the Android app's "Disconnect": the key cancels itself, so a copy of it is worth nothing afterwards
  if (body.disconnect === true) {
    if (!uid) return reply({ error: 'Send your save key in the x-save-key header' }, 400, asText);
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(saveKey!.trim())))].map((b) => b.toString(16).padStart(2, '0')).join('');
    try { await service.update('save_keys', `key_hash=eq.${hash}`, { cancelled_at: new Date().toISOString() }); }
    catch { return reply({ error: 'The library is slow to answer right now. Try again in a moment.', retry: true }, 503, asText); }
    return reply({ message: 'Disconnected' }, 200, asText);
  }

  const anonRest = auth ? new Rest(base, Deno.env.get('SUPABASE_ANON_KEY')!, auth, DB_TIMEOUT_MS) : null;
  const save = (p: unknown) => (uid ? service.rpc('save_link_core', { uid, p }) : anonRest!.rpc('save_link', { p }));

  // Import: up to 50 links at once from a TikTok or Instagram data download
  if (Array.isArray(body.links)) {
    if (body.links.length > 50) return reply({ error: 'Send at most 50 links at a time' }, 400, asText);
    const counts = { saved: 0, existing: 0, skipped: 0 }; const fresh: string[] = [];
    const lib = typeof body.library_id === 'string' && UUID.test(body.library_id) ? body.library_id : null;
    let refused: { message: string; code: string } | null = null;
    // A few links at a time: short links open in parallel, so 50 links don't take 50 round trips
    const queue = [...body.links];
    async function worker() {
      while (queue.length && !refused) {
        const raw = queue.shift();
        const r = typeof raw === 'string' ? await readSharedLinkDetailed({ url: raw }) : null;
        if (!r?.ok) { counts.skipped++; continue; }
        const l = r.link;
        try {
          const s: any = await save({ platform: l.platform, platform_id: l.platform_id, format: l.format, url: l.url, library_id: lib, saved_via: 'import', inbox: true });
          if (s.status === 'saved') { counts.saved++; fresh.push(s.video_id); } else counts.existing++;
        } catch (e) {
          const code = (e as { code?: string }).code ?? '';
          if (code === 'VL401' || code === 'VL403') refused = { message: (e as Error).message, code };
          else counts.skipped++;
        }
      }
    }
    await Promise.all(Array.from({ length: 6 }, worker));
    if (refused) {
      const r = refused as { message: string; code: string };
      return reply({ error: r.message, ...counts }, r.code === 'VL401' ? 401 : 403, asText);
    }
    const work = (async () => {
      for (const id of fresh) { const [video] = await background.select('videos', `id=eq.${id}&select=*`); if (video) await enrichVideo(background, video); }
    })().catch(() => undefined);
    // @ts-ignore EdgeRuntime exists in Supabase's runtime
    if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work); else await work;
    return reply({ ...counts, message: `${counts.saved} new, ${counts.existing} already saved, ${counts.skipped} skipped` }, 200, asText);
  }

  // 0.19.0: "Add to Competitors": the creator of the shared video, or the shared profile. Works with a save key only
  // (the web app adds competitors itself, with the member's own login)
  if (body.competitor === true) {
    if (!uid) return reply({ error: 'Send your save key in the x-save-key header' }, 400, asText);
    // A phone that has the video's page open may send the creator that page names
    const named = parseAccountLink(typeof body.creator_url === 'string' ? body.creator_url.slice(0, 500) : null);
    const r = named ? { ok: true as const, account: named } : await readSharedCreator({ url: body.url, text: body.text }, askCreator);
    if (!r.ok) {
      const error = r.reason === 'no_creator' ? `This link doesn't say who made the video. Open the creator's profile, copy its link, and add that.`
        : r.reason === 'short_unresolved' ? readLinkError({ ok: false, reason: 'short_unresolved', found: r.found }) : 'No creator found in what was shared. Share a video or a profile link.';
      return reply({ error, reason: r.reason }, r.reason === 'short_unresolved' || r.reason === 'no_creator' ? 422 : 400, asText);
    }
    try {
      const lib = typeof body.library_id === 'string' && UUID.test(body.library_id) ? body.library_id : null;
      const name = typeof body.creator_name === 'string' ? body.creator_name.replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, 100) || null : null;
      const done: any = await service.rpc('track_account_core', { uid, p: { ...r.account, display_name: name, library_id: lib } });
      // Its numbers now, as when it is added in the web app; it used to wait for the next daily run
      if (done.status === 'added') {
        const work = checkAccount(background, done.account_id, true).catch(() => undefined);
        // @ts-ignore EdgeRuntime exists in Supabase's runtime
        if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work); else await work;
      }
      return reply({ ...done, platform: r.account.platform, url: r.account.url, message: creatorMessage(done) }, 200, asText);
    } catch (e) {
      const err = e as { code?: string; message: string };
      if (err.code === 'timeout' || err.code === 'network') return reply({ error: 'The library is slow to answer right now. Try again in a moment.', retry: true }, 503, asText);
      const known = err.code === 'VL403' || err.code === 'VL400';
      return reply({ error: known ? err.message : 'Adding failed; try again', ...(known ? {} : { retry: true }) }, err.code === 'VL403' ? 403 : err.code === 'VL400' ? 400 : 500, asText);
    }
  }

  const read = await readSharedLinkDetailed({ url: body.url, text: body.text, title: body.title });
  if (!read.ok) return reply({ error: readLinkError(read), reason: read.reason, retry: read.reason === 'short_unresolved' }, read.reason === 'short_unresolved' ? 422 : 400, asText);
  const link = read.link;

  const p = buildSavePayload(link, body, saveKey ? 'shortcut' : 'app');

  let saved: any;
  try {
    saved = await save(p);
  } catch (e) {
    const err = e as { code?: string; message: string };
    if (err.code === 'timeout' || err.code === 'network') return reply({ error: 'The library is slow to answer right now. Try again in a moment.', retry: true }, 503, asText);
    const status = err.code === 'VL401' ? 401 : err.code === 'VL403' ? 403 : err.code === 'VL400' ? 400 : 500;
    return reply({ error: status === 500 ? 'Saving failed; try again' : err.message, ...(status === 500 ? { retry: true } : {}) }, status, asText);
  }

  const message = saveMessage(saved);

  // A new save gets its details and friends' alerts; one already there without a title (0.8.4) gets its details again
  if (saved.status === 'saved' || saved.needs_details === true) {
    const work = (async () => {
      const [video] = await background.select('videos', `id=eq.${saved.video_id}&select=*`);
      if (video) await enrichVideo(background, video);
      if (saved.status === 'saved') await notifyFriends(background, saved.video_id);
    })().catch(() => undefined);
    // @ts-ignore EdgeRuntime exists in Supabase's runtime
    if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work); else await work;
  }
  return reply({ ...saved, platform: link.platform, url: link.url, message }, 200, asText);
});
