import type { KV } from './storage';

export interface Config {
  supabaseUrl: string;
  anonKey: string;
  webAppUrl?: string;
  defaultLibraryId?: string;
}

const KEY = 'vl-config';

/** A Supabase cloud project, or a local one on this computer (for testing and self-hosting). */
export function isProjectUrl(u: string): boolean {
  return /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/i.test(u) || /^http:\/\/(127\.0\.0\.1|localhost):\d{2,5}\/?$/.test(u);
}

export function validateConfig(c: Partial<Config>): string | null {
  if (!c.supabaseUrl || !isProjectUrl(c.supabaseUrl.trim()))
    return 'Project URL should look like https://abcd1234.supabase.co';
  if (!c.anonKey || c.anonKey.trim().length < 20) return 'Paste the public (anon) key from Supabase';
  if (c.webAppUrl && !/^https?:\/\//i.test(c.webAppUrl)) return 'Web app address should start with https://';
  return null;
}

export async function loadConfig(kv: KV): Promise<Config | null> {
  const raw = await kv.get(KEY);
  if (!raw) return null;
  try { return JSON.parse(raw) as Config; } catch { return null; }
}

export async function saveConfig(kv: KV, c: Config): Promise<void> {
  const clean: Config = { ...c, supabaseUrl: c.supabaseUrl.trim().replace(/\/$/, ''), anonKey: c.anonKey.trim() };
  await kv.set(KEY, JSON.stringify(clean));
}
