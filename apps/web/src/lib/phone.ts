// Phone features: saving a link (now or later when offline), what a Share or a home screen shortcut handed us,
// the copied link, push alerts and installing the app.
import { loadWebConfig, sb } from './client';

export interface SaveRequest {
  url?: string; text?: string; library_id?: string | null; folder_id?: string | null; notes?: string;
  tags?: { kind: string; name: string }[]; saved_via?: string; inbox?: boolean; client_id: string;
}
export interface SaveResult { status: 'saved' | 'exists'; video_id: string; library_id: string; library_name: string; message: string; saved_by_name?: string | null }

export function functionsUrl(name: string): string {
  const c = loadWebConfig();
  if (!c) throw new Error('Not connected');
  return `${c.supabaseUrl}/functions/v1/${name}`;
}

async function authHeaders(): Promise<Record<string, string>> {
  const c = loadWebConfig()!;
  const { data } = await sb().auth.getSession();
  if (!data.session) throw new Error('Sign in first');
  return { Authorization: `Bearer ${data.session.access_token}`, apikey: c.anonKey, 'Content-Type': 'application/json' };
}

/** Saves now. Throws OfflineError when the phone has no connection, so the caller can queue it. */
export class OfflineError extends Error {}
export async function saveLink(req: SaveRequest, f: typeof fetch = fetch): Promise<SaveResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new OfflineError('offline');
  let res: Response;
  try { res = await f(functionsUrl('quick-save'), { method: 'POST', headers: await authHeaders(), body: JSON.stringify(req) }); }
  catch { throw new OfflineError('offline'); }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error ?? `Saving failed (${res.status})`);
  return j as SaveResult;
}

export async function importLinks(links: string[], libraryId: string): Promise<{ saved: number; existing: number; skipped: number }> {
  const res = await fetch(functionsUrl('quick-save'), { method: 'POST', headers: await authHeaders(), body: JSON.stringify({ links, library_id: libraryId }) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error ?? `Import failed (${res.status})`);
  return j;
}

/* ---------- Offline queue: saves wait in this browser and go out when the phone is back online ---------- */
const QUEUE = 'vl-offline-saves';
export function queued(): SaveRequest[] { try { return JSON.parse(localStorage.getItem(QUEUE) ?? '[]'); } catch { return []; } }
export function enqueue(req: SaveRequest) { const q = queued().filter((r) => r.client_id !== req.client_id); q.push(req); localStorage.setItem(QUEUE, JSON.stringify(q.slice(-200))); }
/** Sends every waiting save. Keeps the ones that still can't go; drops ones the server refused for good. */
let flushing: Promise<{ sent: number; failed: string[] }> | null = null;
export function flushQueue(f: typeof fetch = fetch): Promise<{ sent: number; failed: string[] }> {
  // The browser's own "online" event and the app opening can both ask at once; send each save only once
  if (flushing) return flushing.then(() => ({ sent: 0, failed: [] }));
  flushing = doFlush(f).finally(() => { flushing = null; });
  return flushing;
}
async function doFlush(f: typeof fetch): Promise<{ sent: number; failed: string[] }> {
  const q = queued(); let sent = 0; const keep: SaveRequest[] = []; const failed: string[] = [];
  for (const r of q) {
    try { await saveLink(r, f); sent++; }
    catch (e) { if (e instanceof OfflineError) keep.push(r); else failed.push((e as Error).message); }
  }
  // Keep saves queued while this ran, too
  const added = queued().filter((r) => !q.some((o) => o.client_id === r.client_id));
  localStorage.setItem(QUEUE, JSON.stringify([...keep, ...added]));
  return { sent, failed };
}

/* ---------- What a Share handed us (Android share target sends ?share_title=&share_text=&share_url=) ---------- */
export function takeShared(loc: Location = location): { text: string } | null {
  const q = new URLSearchParams(loc.search);
  const parts = ['share_url', 'share_text', 'share_title'].map((k) => q.get(k) ?? '').filter(Boolean);
  if (!parts.length) return null;
  history.replaceState(null, '', loc.pathname + (loc.hash || '#/save'));
  return { text: parts.join(' ').slice(0, 2000) };
}

/* ---------- Choices the save screen remembers ---------- */
const LAST = 'vl-save-last';
export interface LastChoice { library_id?: string; folder_id?: string; tags?: { kind: string; name: string }[] }
export function lastChoice(): LastChoice { try { return JSON.parse(localStorage.getItem(LAST) ?? '{}'); } catch { return {}; } }
export function rememberChoice(c: LastChoice) { localStorage.setItem(LAST, JSON.stringify(c)); }

/** Reads the copied link. Must run from a tap: iPhone shows a small Paste bubble, Chrome may ask once. */
export async function readClipboard(): Promise<string> {
  if (!navigator.clipboard?.readText) throw new Error('This browser can\'t read the clipboard; paste the link into the box instead.');
  return (await navigator.clipboard.readText()).slice(0, 2000);
}

/* ---------- Push alerts ---------- */
export function pushSupported() { return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window; }
export function isIos() { return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); }
export function isStandalone() { return matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true; }

function keyBytes(b64: string) {
  const pad = b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4);
  return Uint8Array.from(atob(pad), (c) => c.charCodeAt(0));
}
const b64u = (buf: ArrayBuffer | null) => (buf ? btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : '');

export async function serverConfig(): Promise<{ vapidPublicKey: string | null; telegramBot: string | null }> {
  const res = await fetch(functionsUrl('quick-save'));
  return res.ok ? res.json() : { vapidPublicKey: null, telegramBot: null };
}

/** Turns on push for this phone or computer. Call from a tap (iPhone requires it). */
export async function enablePush(friendSaves: boolean): Promise<void> {
  if (!pushSupported()) throw new Error(isIos() && !isStandalone() ? 'On iPhone, add the app to your Home Screen first, then turn this on from there.' : 'This browser can\'t show push alerts.');
  const { vapidPublicKey } = await serverConfig();
  if (!vapidPublicKey) throw new Error('Push isn\'t set up on the server yet (README step 9).');
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('Alerts are blocked for this site in the browser settings.');
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(vapidPublicKey) });
  const { error } = await sb().rpc('save_push_subscription', { ep: sub.endpoint, key_p256dh: b64u(sub.getKey('p256dh')), key_auth: b64u(sub.getKey('auth')), friends: friendSaves });
  if (error) throw new Error(error.message);
}
export async function disablePush(): Promise<void> {
  if (!pushSupported()) return;
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) { await sb().from('push_subscriptions').delete().eq('endpoint', sub.endpoint); await sub.unsubscribe(); }
}
export async function currentPush(): Promise<{ on: boolean; friends: boolean }> {
  if (!pushSupported()) return { on: false, friends: false };
  const reg = await navigator.serviceWorker.getRegistration();
  // Some browsers never answer when no push service is reachable; treat that as off
  const sub = reg ? await Promise.race([reg.pushManager.getSubscription(), new Promise<null>((r) => setTimeout(() => r(null), 3000))]) : null;
  if (!sub) return { on: false, friends: false };
  const { data } = await sb().from('push_subscriptions').select('friend_saves').eq('endpoint', sub.endpoint).maybeSingle();
  return { on: !!data, friends: !!data?.friend_saves };
}

/* ---------- Install prompt (Chrome, Edge, Android) ---------- */
let deferred: (Event & { prompt: () => Promise<void> }) | null = null;
const listeners = new Set<() => void>();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e as typeof deferred; listeners.forEach((l) => l()); });
}
export function canInstall() { return !!deferred; }
export function onInstallChange(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; }
export async function install() { if (deferred) { await deferred.prompt(); deferred = null; listeners.forEach((l) => l()); } }

/* ---------- Embeds for study mode (official embed pages) ---------- */
export function embedUrl(v: { platform: string; platform_id: string }): string | null {
  if (v.platform === 'youtube' && /^[A-Za-z0-9_-]{11}$/.test(v.platform_id)) return `https://www.youtube-nocookie.com/embed/${v.platform_id}?playsinline=1`;
  if (v.platform === 'tiktok' && /^\d{15,25}$/.test(v.platform_id)) return `https://www.tiktok.com/embed/v2/${v.platform_id}`;
  if (v.platform === 'instagram' && /^[A-Za-z0-9_-]{5,40}$/.test(v.platform_id)) return `https://www.instagram.com/reel/${v.platform_id}/embed/`;
  return null;
}
