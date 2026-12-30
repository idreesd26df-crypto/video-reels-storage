// Telegram bot: send or share a video link to the bot, it saves it to your Inbox and offers tag buttons.
// Telegram calls this with the secret set in setWebhook; anything without it is refused.
import { readSharedLink } from '../_shared/links.ts';
import { Rest } from '../_shared/rest.ts';
import { enrichVideo } from '../_shared/enrich-run.ts';
import { notifyFriends } from '../_shared/push-run.ts';
import { b64u, fromB64u } from '../_shared/webpush.ts';

const ok = () => new Response('ok');

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
// Button data is limited to 64 bytes, so UUIDs travel as 22-character base64url
const pack = (uuid: string) => b64u(Uint8Array.from(uuid.replace(/-/g, '').match(/../g)!.map((h) => parseInt(h, 16))));
const unpack = (s: string) => {
  const b = fromB64u(s); if (b.length !== 16) return null;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};

Deno.serve(async (req) => {
  const secret = Deno.env.get('TELEGRAM_WEBHOOK_SECRET') ?? '';
  const given = req.headers.get('x-telegram-bot-api-secret-token') ?? '';
  if (secret.length < 16 || !safeEqual(given, secret)) return new Response('forbidden', { status: 403 });
  const bot = Deno.env.get('TELEGRAM_BOT_TOKEN');
  if (!bot) return ok();
  const api = `${Deno.env.get('TELEGRAM_API_BASE') ?? 'https://api.telegram.org'}/bot${bot}`;
  const tg = (method: string, payload: unknown) => fetch(`${api}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(8000),
  }).catch(() => null);

  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const service = new Rest(Deno.env.get('SUPABASE_URL')!, serviceKey, `Bearer ${serviceKey}`);
  let update: any;
  try { update = await req.json(); } catch { return ok(); }

  // A tag button was pressed
  if (update.callback_query) {
    const q = update.callback_query;
    const chat = String(q.message?.chat?.id ?? '');
    const [kind, v, t] = String(q.data ?? '').split(':');
    const [link] = /^-?\d{3,20}$/.test(chat) ? await service.select('telegram_links', `chat_id=eq.${chat}&select=user_id`) : [];
    const vid = v ? unpack(v) : null; const tag = t ? unpack(t) : null;
    let text = 'That button no longer works';
    if (kind === 't' && link && vid && tag) {
      try { text = `Tagged: ${await service.rpc('tag_video_for', { uid: link.user_id, vid, tag })}`; }
      catch { text = 'You can only view this library, so tags are off'; }
    }
    await tg('answerCallbackQuery', { callback_query_id: q.id, text });
    return ok();
  }

  const msg = update.message ?? update.channel_post;
  if (!msg?.chat?.id) return ok();
  const chat = String(msg.chat.id);
  if (!/^-?\d{3,20}$/.test(chat)) return ok();
  const text: string = (msg.text ?? msg.caption ?? '').slice(0, 2000);
  const send = (t: string, extra: Record<string, unknown> = {}) => tg('sendMessage', { chat_id: chat, text: t, disable_web_page_preview: true, ...extra });

  const code = text.match(/^\/(?:start|link)\s+([A-Fa-f0-9]{10})\b/);
  if (code) {
    const name = await service.rpc('claim_telegram_link', { c: code[1], chat }).catch(() => null);
    await send(name ? `Linked to ${name}. Send or share me any video link and I'll save it to your Inbox.`
      : 'That code didn\'t work. Codes last 10 minutes; make a new one in Settings, Telegram.');
    return ok();
  }

  const [link] = await service.select('telegram_links', `chat_id=eq.${chat}&select=user_id`);
  if (!link) {
    await send('Link this chat first: in the app open Settings, tap Link Telegram, and send me the code it shows.');
    return ok();
  }
  const found = await readSharedLink({ text });
  if (!found) {
    await send('Send me a video link (TikTok, Instagram, YouTube, Douyin, RedNote and more) and I\'ll save it to your Inbox.');
    return ok();
  }
  let saved: any;
  try {
    saved = await service.rpc('save_link_core', { uid: link.user_id, p: {
      platform: found.platform, platform_id: found.platform_id, format: found.format, url: found.url, saved_via: 'telegram', inbox: true,
    } });
  } catch (e) {
    await send((e as { code?: string }).code === 'VL403' ? (e as Error).message : 'Saving failed; try again in a minute.');
    return ok();
  }
  const name = saved.library_name ?? 'your library';
  const tags: any[] = await service.select('tags', `library_id=eq.${saved.library_id}&kind=in.(hook,format)&select=id,name&order=name.asc&limit=8`);
  const keyboard = tags.map((t) => ({ text: t.name.slice(0, 30), callback_data: `t:${pack(saved.video_id)}:${pack(t.id)}` }));
  const rows: unknown[][] = [];
  for (let i = 0; i < keyboard.length; i += 2) rows.push(keyboard.slice(i, i + 2));
  await send(saved.status === 'exists' ? `Already in ${name}${saved.saved_by_name ? `, saved by ${saved.saved_by_name}` : ''}.` : `Saved to the Inbox in ${name}.${rows.length ? ' Tap to tag it:' : ''}`,
    rows.length ? { reply_markup: { inline_keyboard: rows } } : {});
  if (saved.status === 'saved') {
    const work = (async () => {
      const [video] = await service.select('videos', `id=eq.${saved.video_id}&select=*`);
      if (video) await enrichVideo(service, video);
      await notifyFriends(service, saved.video_id);
    })().catch(() => undefined);
    // @ts-ignore EdgeRuntime exists in Supabase's runtime
    if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work); else await work;
  }
  return ok();
});
