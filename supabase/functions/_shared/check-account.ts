// Reads one competitor's numbers right after it was added: used by enrich-video (the web app and the extension) and by
// quick-save (added from a phone). Only the official APIs, like the daily run.
import { channelLookup, igDiscoveryUrl, igErrorMessage, IG_MEDIA_FIELDS, parseChannel, parseIgDiscovery } from './enrich.ts';
import { parseIgCounts, uploadsToRead } from './creator.ts';
import { readYouTubeChannel, storeInstagram, storeYouTubeChannel, type TrackedAccount } from './creator-run.ts';
import { Rest } from './rest.ts';

export function serviceRest(): Rest | null {
  const k = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  return k ? new Rest(Deno.env.get('SUPABASE_URL')!, k, `Bearer ${k}`) : null;
}

/** The YouTube Data API with the server key (GET only; throws on an error answer). */
export function ytFetch(key: string) {
  return async (path: string, params: Record<string, string>) => {
    const u = new URL(`${Deno.env.get('YOUTUBE_API_BASE') ?? 'https://www.googleapis.com/youtube/v3'}/${path}`);
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
    u.searchParams.set('key', key);
    const r = await fetch(u, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) throw new Error(`YouTube ${path} answered ${r.status}`);
    return r.json();
  };
}

/** Right after someone adds a competitor: find the YouTube channel behind an @name, or check an Instagram account can be tracked.
 * `allowed`: the caller already checked that this person may add competitors (quick-save, which has no login to ask with). */
export async function checkAccount(db: Rest, accountId: string, allowed = false): Promise<{ ok: boolean; accountId?: string; note?: string; videos?: number }> {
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
    const writable = allowed || await db.rpc('can_add', { lib: acc.library_id, area: 'competitors' }).catch(() => null);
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
    const writable = allowed || await db.rpc('can_add', { lib: acc.library_id, area: 'competitors' }).catch(() => null);
    if (service && writable === true) {
      const videos = await storeInstagram(service, [{ id: acc.id, library_id: acc.library_id }], p, parseIgCounts(body)).catch(() => null);
      if (videos !== null) return { ok: true, accountId: acc.id, videos };
    }
    if (p.followers !== undefined) await db.insert('account_snapshots', { library_id: acc.library_id, account_id: acc.id, followers: p.followers, source: 'api' });
    return { ok: true, accountId: acc.id };
  }
  return { ok: true, accountId: acc.id, note: 'nothing to check for this platform' };
}
