// Phone features: saving a link (now or later when offline), what a Share or a home screen shortcut handed us,
// the copied link, push alerts and installing the app.
import { withTimeout } from '@vl/core';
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

/** How long each step of a save may take before it counts as "try again later". */
export const TIMEOUTS = { session: 4000, save: 12000, import: 45000 };

/** A save that couldn't go out now (no connection, too slow, server busy). It stays in the outbox and is retried. */
export class TransientError extends Error {}
/** No connection at all. */
export class OfflineError extends TransientError {}
/** The login was refused or missing; retried a few times (the login may just be renewing), then shown. */
export class AuthError extends Error {}
/** The server refused this save for a reason retrying won't fix (not a video, no permission). */
export class RefusedError extends Error { constructor(message: string, public status: number) { super(message); } }

/** The login supabase-js keeps in this browser, read directly when getSession() is stuck (another tab holds its lock). */
export function storedAccessToken(now = Date.now()): string | null {
  const c = loadWebConfig();
  if (!c) return null;
  try {
    const ref = new URL(c.supabaseUrl).hostname.split('.')[0];
    const j = JSON.parse(localStorage.getItem(`sb-${ref}-auth-token`) ?? 'null');
    const s = j?.access_token ? j : j?.currentSession;
    if (!s?.access_token || typeof s.access_token !== 'string') return null;
    // Only a login that is still good for at least 30 seconds
    return typeof s.expires_at === 'number' && s.expires_at * 1000 > now + 30_000 ? s.access_token : null;
  } catch { return null; }
}

/** The key supabase-js keeps this browser's login under (its default for the project address). */
export function authStorageKey(): string | null {
  const c = loadWebConfig();
  if (!c) return null;
  try { return `sb-${new URL(c.supabaseUrl).hostname.split('.')[0]}-auth-token`; } catch { return null; }
}

/** Who is signed in here, read from the stored login without the network (expired or not). Null when signed out. */
export function storedUser(storage: Pick<Storage, 'getItem'> = localStorage): { id: string; email: string | null } | null {
  const key = authStorageKey();
  if (!key) return null;
  try {
    const j = JSON.parse(storage.getItem(key) ?? 'null');
    const u = (j?.user ? j : j?.currentSession)?.user;
    return u && typeof u.id === 'string' ? { id: u.id, email: typeof u.email === 'string' ? u.email : null } : null;
  } catch { return null; }
}

async function accessToken(timeoutMs = TIMEOUTS.session): Promise<string> {
  try {
    const { data, error } = await withTimeout(sb().auth.getSession(), timeoutMs, 'session check timed out');
    if (data.session) return data.session.access_token;
    // The login couldn't be renewed (usually no connection): try again later rather than asking to sign in
    if (error) throw new TransientError('Couldn\'t renew your sign-in; trying again');
  } catch (e) {
    if (e instanceof TransientError) throw e;
    const t = storedAccessToken();
    if (t) return t;
    throw new TransientError('Checking your sign-in took too long');
  }
  throw new AuthError('Sign in again to send this save');
}

async function authHeaders(): Promise<Record<string, string>> {
  const c = loadWebConfig();
  if (!c) throw new TransientError('Not connected to the library yet');
  return { Authorization: `Bearer ${await accessToken()}`, apikey: c.anonKey, 'Content-Type': 'application/json' };
}

/** POST to a function with a hard time limit on the whole exchange, body included. */
async function postJson(name: string, body: unknown, f: typeof fetch, timeoutMs: number): Promise<{ res: Response; j: any }> {
  const headers = await authHeaders();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    let res: Response;
    try { res = await f(functionsUrl(name), { method: 'POST', headers, body: JSON.stringify(body), signal: ctrl.signal }); }
    catch { throw ctrl.signal.aborted ? new TransientError('The library took too long to answer') : new OfflineError('Couldn\'t reach the library'); }
    let j: any = null;
    try { j = await res.json(); } catch { if (ctrl.signal.aborted) throw new TransientError('The library took too long to answer'); }
    return { res, j: j ?? {} };
  } finally { clearTimeout(timer); }
}

/** Turns a refused answer into the right kind of error. */
function failure(res: Response, j: { error?: string }, what: string): Error {
  if (res.status === 401) return new AuthError(j.error ?? 'Sign in again to send this save');
  if (res.status >= 500 || res.status === 429 || res.status === 408) return new TransientError(j.error ?? `The library had a problem (${res.status}); trying again`);
  return new RefusedError(j.error ?? `${what} failed (${res.status})`, res.status);
}

/**
 * Saves now, with a time limit on every step (sign-in check 4 s, request 12 s).
 * Throws TransientError (incl. OfflineError) when it should be retried later, AuthError or RefusedError otherwise.
 */
export async function saveLink(req: SaveRequest, f: typeof fetch = fetch, timeoutMs = TIMEOUTS.save): Promise<SaveResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new OfflineError('No connection');
  const { res, j } = await postJson('quick-save', req, f, timeoutMs);
  if (!res.ok) throw failure(res, j, 'Saving');
  if (j.status !== 'saved' && j.status !== 'exists') throw new TransientError('The library\'s answer was cut off; checking again');
  return j as SaveResult;
}

export async function importLinks(links: string[], libraryId: string, f: typeof fetch = fetch): Promise<{ saved: number; existing: number; skipped: number }> {
  const { res, j } = await postJson('quick-save', { links, library_id: libraryId }, f, TIMEOUTS.import);
  if (!res.ok) throw failure(res, j, 'Import');
  return j;
}

/* ---------- Saves kept by older versions (moved into the outbox on start) ---------- */
const QUEUE = 'vl-offline-saves';
export function takeLegacyQueue(): SaveRequest[] {
  try { const q = JSON.parse(localStorage.getItem(QUEUE) ?? '[]'); localStorage.removeItem(QUEUE); return Array.isArray(q) ? q : []; }
  catch { localStorage.removeItem(QUEUE); return []; }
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
  const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 8000);
  const res = await fetch(functionsUrl('quick-save'), { signal: ctrl.signal }).finally(() => clearTimeout(timer));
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
