// Phone features: saving a link (now or later when offline), what a Share or a home screen shortcut handed us,
// the copied link, push alerts and installing the app.
import { withTimeout } from '@vl/core';
import { loadWebConfig, sb } from './client';
import { findLink, isShortLink, parseVideoLink, readLinkError, type VideoLink } from '../../../../supabase/functions/_shared/links';
import { buildSavePayload, saveMessage, type SavePayload } from '../../../../supabase/functions/_shared/save-payload';

export interface SaveRequest {
  url?: string; text?: string; library_id?: string | null; folder_id?: string | null; notes?: string;
  tags?: { kind: string; name: string }[]; saved_via?: string; inbox?: boolean; client_id: string;
}
export interface SaveResult {
  status: 'saved' | 'exists'; video_id: string; library_id: string; library_name: string; message: string; saved_by_name?: string | null;
  /** The video has no title yet (0.8.4 databases say so): its details are asked for, also when it was already saved. */
  needs_details?: boolean;
  /** Which way it went: straight to the database (rpc) or through the quick-save function. */
  route?: SaveRoute['kind'];
}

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
  // The stored login, when it is good for at least 30 more seconds: no lock, no network (supabase-js renews it in the
  // background on its own). Only a login about to run out waits for getSession(), which may renew it over the network.
  const stored = storedAccessToken();
  if (stored) return stored;
  try {
    const { data, error } = await withTimeout(sb().auth.getSession(), timeoutMs, 'session check timed out');
    if (data.session) return data.session.access_token;
    // The login couldn't be renewed (usually no connection): try again later rather than asking to sign in
    if (error) throw new TransientError('Couldn\'t renew your sign-in; trying again');
  } catch (e) {
    if (e instanceof TransientError) throw e;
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
 * How a save goes out. A full video link (YouTube watch/shorts/youtu.be/live, TikTok /video/, Instagram /reel/ /p/) is
 * read here and saved straight into the database with save_link(): one round trip to an always-running server.
 * Share links (vm.tiktok.com, vt.tiktok.com, tiktok.com/t/, instagram.com/share/) must be opened by the server first, so
 * they go through the quick-save function. Anything else is refused here with the same words the server would use.
 */
export type SaveRoute = { kind: 'rpc'; link: VideoLink } | { kind: 'quick-save' } | { kind: 'refused'; message: string };
export function routeSave(req: Pick<SaveRequest, 'url' | 'text'>): SaveRoute {
  const str = (v: unknown) => (typeof v === 'string' ? v.slice(0, 2000) : '');
  const found = findLink(str(req.url)) ?? findLink(str(req.text));
  if (!found) return { kind: 'refused', message: readLinkError({ ok: false, reason: 'no_link' }) };
  if (isShortLink(found)) return { kind: 'quick-save' };
  const link = parseVideoLink(found);
  return link ? { kind: 'rpc', link } : { kind: 'refused', message: readLinkError({ ok: false, reason: 'not_video', found }) };
}

/** The payload save_link() gets for a request: the same one quick-save builds (saved_via defaults to "web"). */
export function savePayload(link: VideoLink, req: SaveRequest): SavePayload {
  return buildSavePayload(link, req as unknown as Record<string, unknown>, 'web');
}

/** save_link() isn't there (an older database): the save goes through quick-save instead. */
class MissingRpc extends Error {}

/** Turns a refused database answer into the right kind of error. */
export function rpcFailure(status: number, j: { code?: string; message?: string } | null): Error {
  const code = j?.code ?? '';
  const msg = j?.message ?? '';
  if (status === 401 || code === 'VL401' || /^PGRST30[0-3]$/.test(code)) return new AuthError('Sign in again to send this save');
  if (code === 'VL403') return new RefusedError(msg || 'You can only view this library', 403);
  if (code === 'VL400') return new RefusedError(readLinkError({ ok: false, reason: 'not_video' }), 400);
  if (status === 404 || code === 'PGRST202') return new MissingRpc('save_link is not on this database');
  if (status >= 500 || status === 429 || status === 408 || status === 0) return new TransientError(`The library had a problem (${status}); trying again`);
  return new RefusedError(msg ? `Saving failed: ${msg}` : `Saving failed (${status})`, status);
}

/** One POST to save_link() through the database's API, with a hard time limit on the whole exchange. */
async function rpcSave(p: SavePayload, f: typeof fetch, timeoutMs: number): Promise<SaveResult> {
  const c = loadWebConfig();
  if (!c) throw new TransientError('Not connected to the library yet');
  const headers = await authHeaders();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    let res: Response;
    try { res = await f(`${c.supabaseUrl}/rest/v1/rpc/save_link`, { method: 'POST', headers, body: JSON.stringify({ p }), signal: ctrl.signal }); }
    catch { throw ctrl.signal.aborted ? new TransientError('The library took too long to answer') : new OfflineError('Couldn\'t reach the library'); }
    let j: any = null;
    try { j = await res.json(); } catch { if (ctrl.signal.aborted) throw new TransientError('The library took too long to answer'); }
    if (!res.ok) throw rpcFailure(res.status, j);
    if (!j || (j.status !== 'saved' && j.status !== 'exists') || typeof j.video_id !== 'string') throw new TransientError('The library\'s answer was cut off; checking again');
    return { status: j.status, video_id: j.video_id, library_id: j.library_id, library_name: j.library_name, saved_by_name: j.saved_by_name ?? null, message: saveMessage(j), route: 'rpc',
      ...(typeof j.needs_details === 'boolean' ? { needs_details: j.needs_details } : {}) };
  } finally { clearTimeout(timer); }
}

/** How long to wait before asking for a video's details a second time, when the first ask didn't get through. */
export const ENRICH_RETRY_MS = 20_000;

/**
 * Asks the server to fill a new save's title, thumbnail and views (and tell friends who asked for push alerts), without
 * anyone waiting on it. A failed ask (no connection, server busy or starting) is tried once more a little later.
 */
export function enrichSoon(videoId: string, f: typeof fetch = fetch, retryMs = ENRICH_RETRY_MS): Promise<boolean> {
  const answered = (res: Response) => res.ok || (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429); // a refusal won't change
  const once = async (): Promise<boolean> => {
    let init: RequestInit;
    try { init = { method: 'POST', headers: await authHeaders(), body: JSON.stringify({ videoId }) }; } catch { return false; }
    // keepalive lets the ask finish if the page is closed; some browsers refuse it for a request that needs a CORS
    // check (this one does: it carries the login), so a refused keepalive ask is sent again as a plain one at once
    try { return answered(await f(functionsUrl('enrich-video'), { ...init, keepalive: true })); }
    catch (e) {
      if (!(e instanceof TypeError)) return false;
      try { return answered(await f(functionsUrl('enrich-video'), init)); } catch { return false; }
    }
  };
  return once().then((ok) => ok ? true : new Promise<boolean>((r) => setTimeout(() => void once().then(r), retryMs)));
}

/**
 * Saves now, with a time limit on every step (sign-in check 4 s, request 12 s).
 * Full video links go straight to the database (rpc save_link); share links and old databases go through quick-save.
 * Throws TransientError (incl. OfflineError) when it should be retried later, AuthError or RefusedError otherwise.
 */
export async function saveLink(req: SaveRequest, f: typeof fetch = fetch, timeoutMs = TIMEOUTS.save): Promise<SaveResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new OfflineError('No connection');
  const route = routeSave(req);
  if (route.kind === 'refused') throw new RefusedError(route.message, 400);
  if (route.kind === 'rpc') {
    try {
      const r = await rpcSave(savePayload(route.link, req), f, timeoutMs);
      // Details and friends' alerts follow by themselves; the row shows "Saved" now
      // (also for a video already there that still has no title, e.g. one whose details never came)
      if (r.status === 'saved' || r.needs_details === true) void enrichSoon(r.video_id, f);
      return r;
    } catch (e) {
      if (!(e instanceof MissingRpc)) throw e;
    }
  }
  return quickSave(req, f, timeoutMs);
}

async function quickSave(req: SaveRequest, f: typeof fetch, timeoutMs: number): Promise<SaveResult> {
  const { res, j } = await postJson('quick-save', req, f, timeoutMs);
  if (!res.ok) throw failure(res, j, 'Saving');
  if (j.status !== 'saved' && j.status !== 'exists') throw new TransientError('The library\'s answer was cut off; checking again');
  return { ...(j as SaveResult), route: 'quick-save' };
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

/** What the Work page offers this device: a button, how to get one on iPhone, or nothing (already on, or no alerts here). */
export function alertOffer(d: { ready: boolean; supported: boolean; ios: boolean; installed: boolean; on: boolean }): 'button' | 'install' | null {
  if (!d.ready || d.on) return null;
  if (d.supported) return 'button';
  return d.ios && !d.installed ? 'install' : null;
}

/** Turns on push for this phone or computer. Call from a tap (iPhone requires it). */
export async function enablePush(friendSaves: boolean): Promise<void> {
  if (!pushSupported()) throw new Error(isIos() && !isStandalone() ? 'On iPhone, add the app to your Home Screen first, then turn this on from there.' : 'This browser can\'t show push alerts.');
  const { vapidPublicKey } = await serverConfig();
  if (!vapidPublicKey) throw new Error('Phone alerts aren\'t set up yet. The person who runs this app can turn them on.');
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
