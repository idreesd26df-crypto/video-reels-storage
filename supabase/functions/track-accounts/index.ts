// Daily job: refresh tracked YouTube channels and Instagram Business/Creator accounts, then send new outlier alerts to Telegram.
// Called by the Cloudflare cron worker with the shared secret. Uses the service key, so it checks the secret first.
import { Rest } from '../_shared/rest.ts';
import {
  alertMessage, channelLookup, formatFromDuration, igDiscoveryUrl, igErrorMessage, IG_MEDIA_FIELDS, parseChannel, parseIgDiscovery,
  parsePlaylistVideoIds, parseSubscriberCount, parseYouTubeVideos, uploadsPlaylistId,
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

  const report = { channels: 0, instagram: 0, posts: 0, errors: [] as string[], alertsSent: 0 };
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
        const videos = ids.length ? parseYouTubeVideos(await yt('videos', { part: 'snippet,statistics,contentDetails', id: ids.join(',') })) : [];
        const subs = parseSubscriberCount(await yt('channels', { part: 'statistics', id: channelId }));
        report.channels++;
        await status(accs.map((a) => a.id), null);
        for (const a of accs) {
          if (subs !== undefined) await db.insert('account_snapshots', { library_id: a.library_id, account_id: a.id, followers: subs, source: 'api' });
          // Oldest first, so each post's outlier check compares it with the posts before it
          for (const v of [...videos].sort((x, y) => (x.published_at ?? '').localeCompare(y.published_at ?? ''))) {
            const short = formatFromDuration(v.duration_seconds);
            const videoId: string = await db.rpc('upsert_tracked_video', { p: {
              library_id: a.library_id, account_id: a.id, platform: 'youtube', platform_id: v.id, format: short,
              url: short === 'short' ? `https://www.youtube.com/shorts/${v.id}` : `https://www.youtube.com/watch?v=${v.id}`,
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
        const r = await fetch(`https://api.telegram.org/bot${bot}/sendMessage`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true }),
        }).catch(() => null);
        if (r?.ok) report.alertsSent++;
      }
      await db.update('alerts', `id=eq.${al.id}`, { notified_at: new Date().toISOString() });
    }
  }

  return json(report);
});
