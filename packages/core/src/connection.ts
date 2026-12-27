/**
 * The library's built-in connection. The project URL is public and baked into each build from build-time env;
 * the public (anon) key is served at run time by a small config worker, so it is never written into the repo or a build.
 * A fetched connection is used only when its project URL is exactly the built-in one and its key looks like a public key.
 */

export interface Connection { supabaseUrl: string; anonKey: string }
export interface BuiltIn { supabaseUrl: string; configUrl: string }

const PROJECT_URL = /^https:\/\/[a-z0-9-]+\.supabase\.co$/;
const JWT = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const PUBLISHABLE = /^sb_publishable_[A-Za-z0-9_-]+$/;

/** A public anon key (JWT: three base64url parts) or a new-style publishable key. */
export function looksLikePublicKey(k: unknown): k is string {
  return typeof k === 'string' && k.length >= 20 && k.length <= 2000 && (JWT.test(k) || PUBLISHABLE.test(k));
}

/** The built-in values from build-time env, or null when they're empty or malformed (dev and test builds). */
export function builtInFrom(supabaseUrl: string | undefined, configUrl: string | undefined): BuiltIn | null {
  const u = supabaseUrl?.trim().replace(/\/$/, '') ?? '';
  const c = configUrl?.trim() ?? '';
  if (!PROJECT_URL.test(u) || !/^https:\/\/[^\s/?#]+\/\S*$/.test(c)) return null;
  return { supabaseUrl: u, configUrl: c };
}

/**
 * Dev and test builds only: a project URL and public key given at build time (VITE_SUPABASE_ANON_KEY /
 * WXT_SUPABASE_ANON_KEY), used directly with no fetch. Production env files never set the key.
 * Accepts a hosted project or a local one (http://127.0.0.1:<port> or http://localhost:<port>).
 */
export function buildTimeConnection(supabaseUrl: string | undefined, anonKey: string | undefined): Connection | null {
  const u = supabaseUrl?.trim().replace(/\/$/, '') ?? '';
  const k = anonKey?.trim() ?? '';
  if (!PROJECT_URL.test(u) && !/^http:\/\/(127\.0\.0\.1|localhost):\d{2,5}$/.test(u)) return null;
  if (k.length < 20 || k.length > 2000 || /\s/.test(k)) return null;
  return { supabaseUrl: u, anonKey: k };
}

/** Accepts what the config worker returned only when it names exactly the built-in project. */
export function acceptFetchedConfig(json: unknown, builtIn: BuiltIn): Connection | null {
  if (!json || typeof json !== 'object') return null;
  const { supabaseUrl, anonKey } = json as Record<string, unknown>;
  if (typeof supabaseUrl !== 'string' || supabaseUrl !== builtIn.supabaseUrl) return null;
  if (!looksLikePublicKey(anonKey)) return null;
  return { supabaseUrl, anonKey };
}

/** True when this connection is the built-in project (any key: the key may have been rotated). */
export function isBuiltInProject(c: { supabaseUrl: string } | null | undefined, builtIn: BuiltIn | null): boolean {
  return !!c && !!builtIn && c.supabaseUrl.replace(/\/$/, '') === builtIn.supabaseUrl;
}

/** Fetches the public key from the config worker. Never throws: null on any failure, timeout or unexpected answer. */
export async function fetchBuiltInConfig(builtIn: BuiltIn, fetcher: typeof fetch = (...a) => fetch(...a), timeoutMs = 6000): Promise<Connection | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetcher(builtIn.configUrl, { signal: ctrl.signal, headers: { Accept: 'application/json' }, credentials: 'omit', cache: 'no-cache' });
    if (!r.ok) return null;
    const text = await r.text();
    if (text.length > 10_000) return null;
    return acceptFetchedConfig(JSON.parse(text), builtIn);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
