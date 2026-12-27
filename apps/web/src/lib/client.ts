import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { builtInFrom, fetchBuiltInConfig, type BuiltIn } from '@vl/core';

const KEY = 'vl-web-config';
export interface WebConfig { supabaseUrl: string; anonKey: string }

export function loadWebConfig(): WebConfig | null {
  try { return JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { return null; }
}

export function saveWebConfig(c: WebConfig): string | null {
  const url = c.supabaseUrl.trim().replace(/\/$/, '');
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url) && !/^http:\/\/(127\.0\.0\.1|localhost):\d{2,5}$/.test(url)) return 'Project URL should look like https://abcd1234.supabase.co';
  if (c.anonKey.trim().length < 20) return 'Paste the public (anon) key from Supabase';
  localStorage.setItem(KEY, JSON.stringify({ supabaseUrl: url, anonKey: c.anonKey.trim() }));
  return null;
}

export function forgetWebConfig() { localStorage.removeItem(KEY); }

/**
 * The library this build connects to by itself: the project URL comes from build-time env (VITE_SUPABASE_URL),
 * the public key from the config worker (VITE_CONFIG_URL). Null in dev and test builds, which show the manual form.
 */
export const BUILT_IN: BuiltIn | null = builtInFrom(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_CONFIG_URL);

const MANUAL = 'vl-manual-connect';
/** Set when someone chose "Use a different library": the app then shows the manual form instead of connecting by itself. */
export function wantsManualConnect(): boolean { return localStorage.getItem(MANUAL) === '1'; }
export function setManualConnect(on: boolean) { if (on) localStorage.setItem(MANUAL, '1'); else localStorage.removeItem(MANUAL); }

/** Fetches the built-in library's public key, checks it and saves it. True when this browser is now connected. */
export async function connectBuiltIn(builtIn: BuiltIn | null = BUILT_IN, fetcher?: typeof fetch, timeoutMs = 6000): Promise<boolean> {
  if (!builtIn) return false;
  const c = await fetchBuiltInConfig(builtIn, fetcher, timeoutMs);
  return !!c && saveWebConfig(c) === null;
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
