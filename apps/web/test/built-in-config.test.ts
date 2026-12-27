// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from 'vitest';

// A tiny stand-in for the browser's localStorage
const store = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); } });

// Made-up values only
const URL_OK = 'https://abcdefghijklmnop.supabase.co';
const CONFIG = 'https://config.example.workers.dev/config';
const B = { supabaseUrl: URL_OK, configUrl: CONFIG };
const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.fake';
const JWT2 = 'eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.other';
const answer = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

async function load(env: Record<string, string> = {}) {
  vi.resetModules();
  vi.unstubAllEnvs();
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  return import('../src/lib/client');
}
beforeEach(() => store.clear());

describe('built-in library (web)', () => {
  it('has none when the build sets no values', async () => {
    const c = await load();
    expect(c.BUILT_IN).toBeNull();
    expect(c.BUILD_CONFIG).toBeNull();
    expect(await c.connectBuiltIn()).toBe(false);
  });
  it('fetches, checks and caches the connection so later starts need no network', async () => {
    const c = await load({ VITE_SUPABASE_URL: URL_OK, VITE_CONFIG_URL: CONFIG });
    expect(c.BUILT_IN).toEqual(B);
    expect(c.loadWebConfig()).toBeNull();
    expect(await c.connectBuiltIn(B, answer({ supabaseUrl: URL_OK, anonKey: JWT }))).toBe(true);
    expect(c.loadWebConfig()).toEqual({ supabaseUrl: URL_OK, anonKey: JWT });
  });
  it('caches nothing when the answer names another project, is not a public key, or fails', async () => {
    const c = await load({ VITE_SUPABASE_URL: URL_OK, VITE_CONFIG_URL: CONFIG });
    expect(await c.connectBuiltIn(B, answer({ supabaseUrl: 'https://otherproject1234.supabase.co', anonKey: JWT }))).toBe(false);
    expect(await c.connectBuiltIn(B, answer({ supabaseUrl: URL_OK, anonKey: 'not-a-public-key-at-all' }))).toBe(false);
    expect(await c.connectBuiltIn(B, answer({ error: 'not configured' }, 503))).toBe(false);
    expect(await c.connectBuiltIn(B, (async () => { throw new TypeError('offline'); }) as unknown as typeof fetch)).toBe(false);
    expect(await c.connectBuiltIn(null, answer({ supabaseUrl: URL_OK, anonKey: JWT }))).toBe(false);
    expect(c.loadWebConfig()).toBeNull();
  });
  it('ignores a saved connection for any other project or with a bad key', async () => {
    const c = await load({ VITE_SUPABASE_URL: URL_OK, VITE_CONFIG_URL: CONFIG });
    store.set('vl-web-config', JSON.stringify({ supabaseUrl: 'https://otherproject1234.supabase.co', anonKey: JWT }));
    expect(c.loadWebConfig()).toBeNull();
    store.set('vl-web-config', JSON.stringify({ supabaseUrl: URL_OK, anonKey: 'junk' }));
    expect(c.loadWebConfig()).toBeNull();
    store.set('vl-web-config', 'not json');
    expect(c.loadWebConfig()).toBeNull();
  });
  it('picks up a changed public key on a later start', async () => {
    const c = await load({ VITE_SUPABASE_URL: URL_OK, VITE_CONFIG_URL: CONFIG });
    store.set('vl-web-config', JSON.stringify({ supabaseUrl: URL_OK, anonKey: JWT }));
    expect(await c.refreshBuiltIn(B, answer({ supabaseUrl: URL_OK, anonKey: JWT }))).toBe(false);
    expect(await c.refreshBuiltIn(B, answer({ error: 'down' }, 500))).toBe(false);
    expect(c.loadWebConfig()?.anonKey).toBe(JWT);
    expect(await c.refreshBuiltIn(B, answer({ supabaseUrl: URL_OK, anonKey: JWT2 }))).toBe(true);
    expect(c.loadWebConfig()?.anonKey).toBe(JWT2);
  });
});

describe('build-time key (dev and test builds only)', () => {
  it('is used directly, with no fetch, for a local project', async () => {
    const c = await load({ VITE_SUPABASE_URL: 'http://127.0.0.1:54321', VITE_SUPABASE_ANON_KEY: 'made-up-local-anon-key-000000' });
    const f = answer({});
    expect(c.loadWebConfig()).toEqual({ supabaseUrl: 'http://127.0.0.1:54321', anonKey: 'made-up-local-anon-key-000000' });
    expect(await c.connectBuiltIn(c.BUILT_IN, f)).toBe(true);
    expect(f).not.toHaveBeenCalled();
    expect(store.size).toBe(0);
  });
});
