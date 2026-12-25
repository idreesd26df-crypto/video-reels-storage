import { createClient, type SupabaseClient } from '@supabase/supabase-js';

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
