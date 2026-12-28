// Signing out of this browser, and switching to another account.
import { withTimeout } from '@vl/core';
import type { Session } from '@supabase/supabase-js';
import { sb } from './client';
import { authStorageKey, disablePush, storedUser } from './phone';
import { outbox } from './use-outbox';

/** What this browser keeps for one account; cleared on sign-out so the next account starts clean. */
export const PER_ACCOUNT_KEYS = ['vl-web-library', 'vl-libraries-cache', 'vl-save-last', 'vl-assist-last', 'vl-last-folder', 'vl-pending-invite', 'vl-offline-saves'];
/** Kept for one page load after a sign-out, so the sign-in screen can say what happened. */
export const SIGNED_OUT_KEY = 'vl-signed-out';
export interface SignedOut { email: string | null; switching: boolean; waiting: number }

export interface SignOutDeps {
  storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
  session: Pick<Storage, 'setItem'>;
  /** Stops push alerts for this device (they would keep coming for the old account). */
  stopPush: () => Promise<void>;
  /** supabase-js sign-out of this browser only. */
  signOut: () => Promise<{ error: unknown } | void>;
  /** Marks this account's unsent saves as its own; answers how many wait. */
  keepUnsent: (owner: string) => number;
  user: () => { id: string; email: string | null } | null;
  authKey: () => string | null;
  /** Reloads the app, so nothing of the last account stays in memory (libraries, live updates, open pages). */
  reload: () => void;
  timeoutMs?: number;
}

/**
 * Signs this browser out (other devices, the extension and phones stay signed in: the default used to sign out every
 * device, and offline it did nothing). Push alerts for this device are turned off first, unsent saves stay marked as this
 * account's, the account's remembered choices (library, last folder and tags) are cleared, and the stored login goes even
 * when the library can't be reached. Then the app reloads to the sign-in screen; `switching` makes it offer Google's
 * account list and say so.
 */
export async function signOutHere(switching: boolean, deps: SignOutDeps = browserDeps()): Promise<SignedOut> {
  const ms = deps.timeoutMs ?? 4000;
  const me = deps.user();
  await withTimeout(deps.stopPush(), ms).catch(() => undefined);
  const waiting = me ? deps.keepUnsent(me.id) : 0;
  for (const k of PER_ACCOUNT_KEYS) { try { deps.storage.removeItem(k); } catch { /* storage blocked */ } }
  await withTimeout(Promise.resolve(deps.signOut()), ms).catch(() => undefined);
  const key = deps.authKey();
  if (key && deps.storage.getItem(key) !== null) deps.storage.removeItem(key);
  const note: SignedOut = { email: me?.email ?? null, switching, waiting };
  try { deps.session.setItem(SIGNED_OUT_KEY, JSON.stringify(note)); } catch { /* fine without the note */ }
  deps.reload();
  return note;
}

function browserDeps(): SignOutDeps {
  return {
    storage: localStorage, session: sessionStorage, stopPush: disablePush,
    signOut: () => sb().auth.signOut({ scope: 'local' }),
    keepUnsent: (owner) => outbox().signOut(owner),
    user: () => storedUser(), authKey: authStorageKey,
    reload: () => { location.replace(`${location.pathname}#/library`); location.reload(); },
  };
}

/**
 * The login supabase-js stored, as a session object, for when getSession() can't answer in time. Null when signed out
 * or when it has no user in it.
 */
export function storedSession(storage: Pick<Storage, 'getItem'> = localStorage): Session | null {
  const key = authStorageKey();
  if (!key) return null;
  try {
    const j = JSON.parse(storage.getItem(key) ?? 'null');
    const s = j?.user ? j : j?.currentSession;
    return s?.user && typeof s.user.id === 'string' && typeof s.access_token === 'string' ? (s as Session) : null;
  } catch { return null; }
}

/**
 * The stored login when it is good for at least another minute, so the app can open at once without waiting for
 * getSession() (which can take a network round trip, or up to 4 s offline). Null right after a Google sign-in (?code= in
 * the address is still being swapped for a login) and when there is no such login.
 */
export function freshStoredSession(storage: Pick<Storage, 'getItem'> = localStorage, search = typeof location !== 'undefined' ? location.search : '', now = Date.now()): Session | null {
  if (new URLSearchParams(search).has('code')) return null;
  const s = storedSession(storage);
  return s && typeof s.expires_at === 'number' && s.expires_at * 1000 > now + 60_000 ? s : null;
}

/** The note a sign-out left for the sign-in screen (read once). */
export function takeSignedOut(session: Pick<Storage, 'getItem' | 'removeItem'> = sessionStorage): SignedOut | null {
  try {
    const raw = session.getItem(SIGNED_OUT_KEY);
    session.removeItem(SIGNED_OUT_KEY);
    const j = raw ? JSON.parse(raw) : null;
    return j && typeof j === 'object' ? { email: typeof j.email === 'string' ? j.email : null, switching: j.switching === true, waiting: Number(j.waiting) || 0 } : null;
  } catch { return null; }
}

/** What the sign-in screen says after a sign-out. */
export function signedOutText(n: SignedOut): string {
  const who = n.email ? ` of ${n.email}` : '';
  const waits = n.waiting > 0 ? ` ${n.waiting} unsent save${n.waiting === 1 ? '' : 's'} will send when that account signs in again.` : '';
  return n.switching ? `Signed out${who}. Sign in with another account.${waits}` : `Signed out${who}.${waits}`;
}

/** Shown before signing out when saves haven't gone yet. Null when nothing waits. */
export function unsentWarning(pending: number): string | null {
  if (pending <= 0) return null;
  return `${pending} save${pending === 1 ? " hasn't" : "s haven't"} sent yet. ${pending === 1 ? 'It stays' : 'They stay'} in this browser and ${pending === 1 ? 'sends' : 'send'} when you sign in again.`;
}
