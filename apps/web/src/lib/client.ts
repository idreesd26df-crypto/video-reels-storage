import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { buildTimeConnection, builtInFrom, fetchBuiltInConfig, isBuiltInProject, looksLikePublicKey, type BuiltIn } from '@vl/core';

const KEY = 'vl-web-config';
export interface WebConfig { supabaseUrl: string; anonKey: string }

/**
 * The library this build connects to by itself: the project URL comes from build-time env (VITE_SUPABASE_URL),
 * the public key from the config worker (VITE_CONFIG_URL), fetched on first start and cached in this browser.
 */
export const BUILT_IN: BuiltIn | null = builtInFrom(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_CONFIG_URL);

/**
 * Dev and test builds only: VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY given at build time (e.g. a local Supabase),
 * used directly with no fetch. .env.production never sets the key.
 */
export const BUILD_CONFIG: WebConfig | null = buildTimeConnection(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY);

/** The connection in use: the build-time one (dev/test), or the cached built-in one. Null until it has been fetched. */
export function loadWebConfig(): WebConfig | null {
  if (BUILD_CONFIG) return BUILD_CONFIG;
  try {
    const c = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    // Only the built-in project counts: anything else saved by an older version is ignored and replaced
    return c && isBuiltInProject(c, BUILT_IN) && looksLikePublicKey(c.anonKey) ? { supabaseUrl: BUILT_IN!.supabaseUrl, anonKey: c.anonKey } : null;
  } catch { return null; }
}

function cacheWebConfig(c: WebConfig) { localStorage.setItem(KEY, JSON.stringify({ supabaseUrl: c.supabaseUrl, anonKey: c.anonKey })); }

/** Fetches the built-in library's public key, checks it and caches it. True when this browser is now connected. */
export async function connectBuiltIn(builtIn: BuiltIn | null = BUILT_IN, fetcher?: typeof fetch, timeoutMs = 6000): Promise<boolean> {
  if (BUILD_CONFIG) return true;
  if (!builtIn) return false;
  const c = await fetchBuiltInConfig(builtIn, fetcher, timeoutMs);
  if (!c) return false;
  cacheWebConfig(c);
  return true;
}

/** Later starts: picks up a changed public key quietly. True when the cached key was replaced. */
export async function refreshBuiltIn(builtIn: BuiltIn | null = BUILT_IN, fetcher?: typeof fetch): Promise<boolean> {
  const saved = loadWebConfig();
  if (BUILD_CONFIG || !builtIn || !saved) return false;
  const c = await fetchBuiltInConfig(builtIn, fetcher);
  if (!c || c.anonKey === saved.anonKey) return false;
  cacheWebConfig(c);
  return true;
}

let client: SupabaseClient | null = null;
export function sb(): SupabaseClient {
  if (client) return client;
  const c = loadWebConfig();
  if (!c) throw new Error('Not connected');
  // pkce: Google sign-in comes back with ?code=, which the client swaps for a session on load
  client = createClient(c.supabaseUrl, c.anonKey, { auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true } });
  return client;
}

/** True when Google sign-in is turned on in this Supabase project. */
export async function googleEnabled(): Promise<boolean> {
  const c = loadWebConfig();
  if (!c) return false;
  try {
    const r = await fetch(`${c.supabaseUrl}/auth/v1/settings`, { headers: { apikey: c.anonKey } });
    const j = await r.json();
    return r.ok && j?.external?.google === true;
  } catch { return false; }
}

const PENDING_INVITE = 'vl-pending-invite';
/** Keeps an invite code through the trip to Google and back. */
export function rememberInvite(code: string | null) { if (code && /^[0-9a-f]{6,64}$/i.test(code)) localStorage.setItem(PENDING_INVITE, code); }
export function takeRememberedInvite(): string | null { const c = localStorage.getItem(PENDING_INVITE); localStorage.removeItem(PENDING_INVITE); return c; }
