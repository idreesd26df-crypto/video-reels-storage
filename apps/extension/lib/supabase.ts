import { createClient } from '@supabase/supabase-js';
import type { Config } from './config';
import type { KV } from './storage';

export function makeClient(config: Config, kv: KV) {
  return createClient(config.supabaseUrl, config.anonKey, {
    auth: {
      storage: { getItem: (k) => kv.get(k), setItem: (k, v) => kv.set(k, v), removeItem: (k) => kv.remove(k) },
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
      // Google sign-in returns a one-time code that is swapped for a session here
      flowType: 'pkce',
    },
  });
}
