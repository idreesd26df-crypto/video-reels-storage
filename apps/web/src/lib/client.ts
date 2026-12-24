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
  client = createClient(c.supabaseUrl, c.anonKey);
  return client;
}
