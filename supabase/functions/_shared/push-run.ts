// Sends push messages to members' phones and computers, removing subscriptions the browser has dropped.
import { Rest } from './rest.ts';
import { sendPush, VapidKeys } from './webpush.ts';

export function vapidKeys(): VapidKeys | null {
  const publicKey = Deno.env.get('VAPID_PUBLIC_KEY'); const privateKey = Deno.env.get('VAPID_PRIVATE_KEY');
  if (!publicKey || !privateKey) return null;
  return { publicKey, privateKey, subject: Deno.env.get('VAPID_SUBJECT') ?? 'mailto:video-library@example.com' };
}

export function appLink(path: string): string | undefined {
  const base = Deno.env.get('APP_URL');
  return base && /^https?:\/\//.test(base) ? `${base.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}` : undefined;
}

export async function pushToUsers(service: Rest, userIds: string[], message: { title: string; body: string; url?: string; tag?: string },
  onlyFriendSaves = false): Promise<number> {
  const keys = vapidKeys();
  if (!keys || !userIds.length) return 0;
  const subs: any[] = await service.select('push_subscriptions',
    `user_id=in.(${userIds.join(',')})${onlyFriendSaves ? '&friend_saves=eq.true' : ''}&select=id,endpoint,p256dh,auth`);
  let sent = 0;
  for (const s of subs) {
    const r = await sendPush(s, message, keys).catch(() => 'failed' as const);
    if (r === 'ok') sent++;
    if (r === 'gone') await service.call('DELETE', `push_subscriptions?id=eq.${s.id}`).catch(() => undefined);
  }
  return sent;
}

/** Only members who can open this part of the library: not paused, and with the area switched on if their access is limited (0.13). */
export const mayOpen = (area: 'library' | 'competitors') => `paused=is.false&or=(areas.is.null,areas.cs.{${area}})`;

/** Tells the other members, once, that someone saved a video (only those who asked for it). */
export async function notifyFriends(service: Rest, videoId: string): Promise<number> {
  const recent = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const rows: any[] = await service.call('PATCH', `videos?id=eq.${videoId}&friends_notified_at=is.null&source=eq.saved&created_at=gt.${recent}`,
    { friends_notified_at: new Date().toISOString() }, 'return=representation');
  const v = rows?.[0];
  if (!v || !v.saved_by) return 0;
  const [who] = await service.select('profiles', `id=eq.${v.saved_by}&select=display_name`);
  const members: any[] = await service.select('library_members', `library_id=eq.${v.library_id}&user_id=neq.${v.saved_by}&${mayOpen('library')}&select=user_id`);
  return pushToUsers(service, members.map((m) => m.user_id), {
    title: `${who?.display_name ?? 'A friend'} saved a video`,
    body: v.title ?? v.url, url: appLink(`#/inbox`), tag: `save-${v.id}`,
  }, true);
}
