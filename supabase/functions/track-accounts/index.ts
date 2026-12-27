// Daily job: refresh tracked YouTube channels and Instagram Business/Creator accounts, then send new outlier alerts to Telegram.
// Called by the Cloudflare cron worker with the shared secret. Uses the service key, so it checks the secret first.
import { Rest } from '../_shared/rest.ts';
import { enrichVideo, formatRecheckQuery, missingDetailsQuery } from '../_shared/enrich-run.ts';
import { appLink, pushToUsers } from '../_shared/push-run.ts';
import {
  alertMessage, channelLookup, formatCorrection, formatFromSignals, igDiscoveryUrl, igErrorMessage, IG_MEDIA_FIELDS, parseChannel, parseIgDiscovery,
  parsePlaylistVideoIds, parseSubscriberCount, parseYouTubeVideos, uploadsPlaylistId, youtubeUrl, YT_VIDEO_PARTS,
} from '../_shared/enrich.ts';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

Deno.serve(async (req) => {
  const secret = Deno.env.get('CRON_SECRET');
  const given = req.headers.get('x-cron-secret') ?? '';
  if (!secret || secret.length < 16 || !safeEqual(given, secret)) return json({ error: 'forbidden' }, 403);

  const started = Date.now();
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const db = new Rest(Deno.env.get('SUPABASE_URL')!, serviceKey, `Bearer ${serviceKey}`);
  const ytKey = Deno.env.get('YOUTUBE_API_KEY');
  const ytBase = Deno.env.get('YOUTUBE_API_BASE') ?? 'https://www.googleapis.com/youtube/v3';
  const yt = async (path: string, params: Record<string, string>) => {
    const u = new URL(`${ytBase}/${path}`);
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
    u.searchParams.set('key', ytKey!);
    const r = await fetch(u, { signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error(`YouTube ${path} answered ${r.status}`);
    return r.json();
  };

  const report = { channels: 0, instagram: 0, posts: 0, imported: 0, detailsFilled: 0, formatsFixed: 0, errors: [] as string[], alertsSent: 0, pushesSent: 0 };
  const now = () => new Date().toISOString();
  const status = (ids: string[], error: string | null) =>
    ids.length ? db.update('accounts', `id=in.(${ids.join(',')})`, { last_checked_at: now(), last_error: error?.slice(0, 300) ?? null }).catch(() => undefined) : undefined;

  if (ytKey) {
    // Channels added by @name or /user/ name: find their channel ID first
    const unresolved: any[] = await db.select('accounts', 'tracked=eq.true&platform=eq.youtube&platform_account_id=is.null&select=id,handle');
    for (const a of unresolved) {
      const look = channelLookup(a.handle);
      if (!look) { await status([a.id], 'Not a YouTube channel link'); continue; }
      try {
        const ch = parseChannel(await yt('channels', { part: 'id,snippet', ...look }));
        if (!ch) { await status([a.id], 'YouTube has no channel with this name'); continue; }
        await db.rpc('resolve_youtube_account', { acc: a.id, channel_id: ch.id, title: ch.title ?? null });
      } catch (e) { report.errors.push(`${a.handle}: ${(e as Error).message}`); }
    }
    const accounts: any[] = await db.select('accounts', 'tracked=eq.true&platform=eq.youtube&select=id,library_id,platform_account_id,post_limit');
    // One API read per channel even if several libraries track it
    const byChannel = new Map<string, any[]>();
    for (const a of accounts) if (a.platform_account_id) byChannel.set(a.platform_account_id, [...(byChannel.get(a.platform_account_id) ?? []), a]);
    for (const [channelId, accs] of byChannel) {
      try {
        const playlist = uploadsPlaylistId(channelId);
        if (!playlist) continue;
        const limit = Math.max(...accs.map((a) => a.post_limit ?? 20));
        const ids = parsePlaylistVideoIds(await yt('playlistItems', { part: 'contentDetails', playlistId: playlist, maxResults: String(Math.min(limit, 50)) }));
        const videos = ids.length ? parseYouTubeVideos(await yt('videos', { ...YT_VIDEO_PARTS, id: ids.join(',') })) : [];
        const subs = parseSubscriberCount(await yt('channels', { part: 'statistics', id: channelId }));
        report.channels++;
        await status(accs.map((a) => a.id), null);
        for (const a of accs) {
          if (subs !== undefined) await db.insert('account_snapshots', { library_id: a.library_id, account_id: a.id, followers: subs, source: 'api' });
          // Oldest first, so each post's outlier check compares it with the posts before it
          for (const v of [...videos].sort((x, y) => (x.published_at ?? '').localeCompare(y.published_at ?? ''))) {
            // Short or long from the player's shape, never from length alone
            const format = formatFromSignals(v).format;
            const videoId: string = await db.rpc('upsert_tracked_video', { p: {
              library_id: a.library_id, account_id: a.id, platform: 'youtube', platform_id: v.id, format,
              url: youtubeUrl(v.id, format),
              title: v.title ?? null, published_at: v.published_at ?? null, thumbnail_url: v.thumbnail_url ?? null,
            } });
            if (videoId && Object.keys(v.stats).length) {
              await db.insert('video_stats', { library_id: a.library_id, video_id: videoId, ...v.stats, source: 'api' });
              report.posts++;
            }
          }
        }
      } catch (e) {
        report.errors.push(`${channelId}: ${(e as Error).message}`);
        await status(accs.map((a) => a.id), (e as Error).message);
      }
    }

    // Each library's import playlist (public or unlisted): new videos go to its Inbox, saved as the library owner
    const libs: any[] = await db.select('libraries', 'youtube_import_playlist_id=not.is.null&select=id,owner_id,youtube_import_playlist_id');
    for (const l of libs) {
      try {
        const ids = parsePlaylistVideoIds(await yt('playlistItems', { part: 'contentDetails', playlistId: l.youtube_import_playlist_id, maxResults: '50' }));
        const have: any[] = ids.length ? await db.select('videos', `library_id=eq.${l.id}&platform=eq.youtube&platform_id=in.(${ids.join(',')})&select=platform_id`) : [];
        const fresh = ids.filter((id) => !have.some((h) => h.platform_id === id));
        const details = fresh.length ? parseYouTubeVideos(await yt('videos', { ...YT_VIDEO_PARTS, id: fresh.join(',') })) : [];
        for (const v of details) {
          const format = formatFromSignals(v).format;
          const saved: any = await db.rpc('save_link_core', { uid: l.owner_id, p: {
            library_id: l.id, platform: 'youtube', platform_id: v.id, format, saved_via: 'import', inbox: true,
            url: youtubeUrl(v.id, format),
          } });
          if (saved?.status !== 'saved') continue;
          await db.update('videos', `id=eq.${saved.video_id}`, { title: v.title ?? null, caption: v.caption ?? null, published_at: v.published_at ?? null, thumbnail_url: v.thumbnail_url ?? null });
          if (Object.keys(v.stats).length) await db.insert('video_stats', { library_id: l.id, video_id: saved.video_id, ...v.stats, source: 'api' });
          report.imported++;
        }
        await db.update('libraries', `id=eq.${l.id}`, { youtube_import_checked_at: now(), youtube_import_error: null });
      } catch (e) {
        const msg = /404/.test((e as Error).message) ? 'Playlist not found; it must be public or unlisted' : (e as Error).message;
        report.errors.push(`playlist ${l.youtube_import_playlist_id}: ${msg}`);
        await db.update('libraries', `id=eq.${l.id}`, { youtube_import_checked_at: now(), youtube_import_error: msg.slice(0, 300) }).catch(() => undefined);
      }
    }
  }

  // Instagram: official Graph API Business Discovery, read through your own Business or Creator account
  const igUser = Deno.env.get('IG_USER_ID'); const igToken = Deno.env.get('IG_ACCESS_TOKEN');
  if (igUser && igToken) {
    const igBase = Deno.env.get('IG_GRAPH_BASE') ?? 'https://graph.facebook.com/v27.0';
    const igAccounts: any[] = await db.select('accounts', 'tracked=eq.true&platform=eq.instagram&select=id,library_id,handle,post_limit');
    const byName = new Map<string, any[]>();
    for (const a of igAccounts) byName.set(a.handle.toLowerCase(), [...(byName.get(a.handle.toLowerCase()) ?? []), a]);
    for (const [name, accs] of byName) {
      const ids = accs.map((a) => a.id);
      const url = igDiscoveryUrl(igBase, igUser, name, Math.max(...accs.map((a) => a.post_limit ?? 20)), IG_MEDIA_FIELDS);
      if (!url) { await status(ids, 'Not an Instagram username'); continue; }
      try {
        const res = await fetch(`${url}&access_token=${encodeURIComponent(igToken)}`, { signal: AbortSignal.timeout(15000) });
        const body = await res.json().catch(() => ({}));
        const p = res.ok ? parseIgDiscovery(body) : null;
        if (!p) {
          const msg = igErrorMessage(body, res.status);
          await status(ids, msg); report.errors.push(`@${name}: ${msg}`);
          if (/token/.test(msg)) break; // the same token fails for every account
          continue;
        }
        report.instagram++;
        await status(ids, null);
        for (const a of accs) {
          if (p.name) await db.update('accounts', `id=eq.${a.id}`, { display_name: p.name });
          if (p.followers !== undefined) await db.insert('account_snapshots', { library_id: a.library_id, account_id: a.id, followers: p.followers, source: 'api' });
          for (const post of [...p.posts].sort((x, y) => (x.published_at ?? '').localeCompare(y.published_at ?? ''))) {
            const videoId: string = await db.rpc('upsert_tracked_video', { p: {
              library_id: a.library_id, account_id: a.id, platform: 'instagram', platform_id: post.platform_id, format: 'short', url: post.url,
              title: null, published_at: post.published_at ?? null, thumbnail_url: post.thumbnail_url ?? null,
            } });
            if (post.caption) await db.update('videos', `id=eq.${videoId}&caption=is.null`, { caption: post.caption });
            if (videoId && (post.views !== undefined || post.likes !== undefined)) {
              await db.insert('video_stats', { library_id: a.library_id, video_id: videoId, views: post.views ?? null, likes: post.likes ?? null, comments: post.comments ?? null, source: 'api' });
              report.posts++;
            }
          }
        }
      } catch (e) {
        report.errors.push(`@${name}: ${(e as Error).message}`);
        await status(ids, (e as Error).message);
      }
    }
  }

  // One-off correction: videos labelled Short by length alone (before v0.7). YouTube's player shape says which are really
  // long videos (a 19-second horizontal clip is one). 50 a day in one API call; only Short -> long, only on a sure answer.
  if (ytKey) {
    try {
      const unsure: any[] = await db.select('videos', formatRecheckQuery(50));
      const ids = [...new Set(unsure.map((v) => v.platform_id).filter((id) => /^[A-Za-z0-9_-]{11}$/.test(id)))];
      const found = ids.length ? parseYouTubeVideos(await yt('videos', { part: 'contentDetails,player', maxHeight: YT_VIDEO_PARTS.maxHeight, id: ids.join(',') })) : [];
      const byId = new Map(found.map((f) => [f.id, f]));
      for (const v of unsure) {
        const info = byId.get(v.platform_id);
        const fix = info ? formatCorrection(v, info) : null;
        // Checked either way once YouTube answered for it, so it isn't asked again; a video YouTube no longer has is left as it is
        if (info) await db.update('videos', `id=eq.${v.id}`, { ...(fix ?? {}), format_checked_at: now() }).catch(() => undefined);
        if (fix) report.formatsFixed++;
      }
    } catch (e) { report.errors.push(`format check: ${(e as Error).message}`); }
  }

  // Saved videos whose details never arrived (saved before the YouTube key was set, or a lookup failed):
  // retry up to 25 a day, 3 tries each, so it stays far inside the free YouTube quota
  const missing: any[] = await db.select('videos', missingDetailsQuery(Date.now(), 25)).catch(() => []);
  const todo = missing.filter((v) => v.platform !== 'youtube' || ytKey);
  // Five at a time, and never past 60 seconds of the run, so the job always finishes inside the function's time limit
  for (let i = 0; i < todo.length && Date.now() - started < 60_000; i += 5) {
    await Promise.all(todo.slice(i, i + 5).map(async (v) => {
      const r = await enrichVideo(db, v);
      await db.update('videos', `id=eq.${v.id}`, { enrich_attempts: (v.enrich_attempts ?? 0) + 1, enrich_tried_at: now() }).catch(() => undefined);
      if (r.filled.includes('title')) report.detailsFilled++;
      else if (r.note) report.errors.push(`details for ${v.platform} ${v.platform_id}: ${r.note}`);
    }));
  }

  // Telegram: send alerts that haven't been sent yet
  const bot = Deno.env.get('TELEGRAM_BOT_TOKEN');
  if (bot) {
    const pending: any[] = await db.select('alerts',
      'notified_at=is.null&select=id,ratio,library_id,libraries(name),videos(title,url,accounts(display_name,handle))&order=created_at.asc&limit=50');
    for (const al of pending) {
      const members: any[] = await db.select('library_members', `library_id=eq.${al.library_id}&select=profiles(telegram_chat_id)`);
      const text = alertMessage({
        library: al.libraries?.name ?? 'Library', account: al.videos?.accounts?.display_name ?? al.videos?.accounts?.handle ?? null,
        title: al.videos?.title ?? null, ratio: Number(al.ratio), url: al.videos?.url ?? '',
      });
      for (const m of members) {
        const chat = m.profiles?.telegram_chat_id;
        if (!chat || !/^-?\d{3,20}$/.test(chat)) continue;
        const r = await fetch(`${Deno.env.get('TELEGRAM_API_BASE') ?? 'https://api.telegram.org'}/bot${bot}/sendMessage`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true }),
        }).catch(() => null);
        if (r?.ok) report.alertsSent++;
      }
      await db.update('alerts', `id=eq.${al.id}`, { notified_at: new Date().toISOString() });
    }
  }

  // Push: the same alerts on phones and computers that turned on alerts in Settings
  const toPush: any[] = await db.select('alerts',
    'pushed_at=is.null&select=id,ratio,library_id,videos(title,url,accounts(display_name,handle))&order=created_at.asc&limit=50');
  for (const al of toPush) {
    const members: any[] = await db.select('library_members', `library_id=eq.${al.library_id}&select=user_id`);
    const who = al.videos?.accounts?.display_name ?? al.videos?.accounts?.handle ?? 'A tracked account';
    report.pushesSent += await pushToUsers(db, members.map((m) => m.user_id), {
      title: `${Number(al.ratio)}x usual views`, body: `${who}: ${al.videos?.title ?? al.videos?.url ?? 'a new post'}`.slice(0, 180),
      url: appLink('#/alerts'), tag: `alert-${al.id}`,
    }).catch(() => 0);
    await db.update('alerts', `id=eq.${al.id}`, { pushed_at: new Date().toISOString() });
  }

  return json(report);
});
