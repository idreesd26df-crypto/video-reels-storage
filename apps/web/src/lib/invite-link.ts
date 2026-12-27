import type { WebConfig } from './client';

/**
 * Invite links carry the library's connection (Project URL + public anon key) in the hash,
 * as #/invite/<code>?c=<base64url JSON {u, k}>, so a friend on a new device only taps Connect.
 * The hash is never sent to a server, and the part after ? is removed from the address once read.
 */

const URL_RE = /^https:\/\/[a-z0-9-]+\.supabase\.co$/;
const JWT_RE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const PUBLISHABLE_RE = /^sb_publishable_[A-Za-z0-9_-]+$/;

/** Only a hosted Supabase project address and a public key are accepted from a link. */
export function validConnection(c: { supabaseUrl?: unknown; anonKey?: unknown }): c is WebConfig {
  const { supabaseUrl: u, anonKey: k } = c;
  return typeof u === 'string' && typeof k === 'string' && u.length <= 200 && k.length <= 2000
    && URL_RE.test(u) && (JWT_RE.test(k) || PUBLISHABLE_RE.test(k));
}

function toB64url(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = ''; bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromB64url(s: string): string {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder().decode(Uint8Array.from(bin, (ch) => ch.charCodeAt(0)));
}

export function encodeConnection(c: WebConfig): string {
  return toB64url(JSON.stringify({ u: c.supabaseUrl, k: c.anonKey }));
}

export function decodeConnection(s: string): WebConfig | null {
  if (!s || s.length > 4000 || !/^[A-Za-z0-9_-]+$/.test(s)) return null;
  try {
    const j = JSON.parse(fromB64url(s));
    const c = { supabaseUrl: j?.u, anonKey: j?.k };
    return validConnection(c) ? c : null;
  } catch { return null; }
}

/** The invite hash, with this browser's connection added when it has one a link may carry (a local test project isn't). */
export function inviteHash(code: string, c: WebConfig | null): string {
  return `#/invite/${code}` + (c && validConnection(c) ? `?c=${encodeConnection(c)}` : '');
}

export const sameConnection = (a: WebConfig, b: WebConfig) => a.supabaseUrl === b.supabaseUrl && a.anonKey === b.anonKey;

export interface InviteJoin {
  code: string;
  config: WebConfig;
  host: string;
  /** join: this browser has no library yet. switch: it already uses another one. */
  kind: 'join' | 'switch';
}

/**
 * Reads #/invite/<code>?c=... once at start-up and removes the ?c= part from the address bar and history.
 * Returns what to ask the person, or null when there is nothing to ask (no or bad parameter, or same library).
 * For a switch the invite route is dropped too, so it isn't tried against the library this browser uses now.
 */
export function takeInviteConnection(saved: WebConfig | null): InviteJoin | null {
  const m = /^#\/invite\/([^/?]+)\?(.*)$/.exec(location.hash);
  if (!m) return null;
  const code = m[1]!;
  const config = decodeConnection(new URLSearchParams(m[2]).get('c') ?? '');
  // Same project address = same library, even if the key differs (a rotated key): nothing to ask
  const kind = !config ? null : !saved ? 'join' : saved.supabaseUrl === config.supabaseUrl ? null : 'switch';
  history.replaceState(history.state, '', `${location.pathname}${location.search}${kind === 'switch' ? '#/' : `#/invite/${code}`}`);
  if (!config || !kind) return null;
  return { code, config, host: new URL(config.supabaseUrl).hostname, kind };
}
