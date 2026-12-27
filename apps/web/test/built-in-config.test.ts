// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from 'vitest';

// A tiny stand-in for the browser's localStorage
const store = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); } });
const { BUILT_IN, connectBuiltIn, loadWebConfig, setManualConnect, wantsManualConnect } = await import('../src/lib/client');

// Made-up values only
const URL_OK = 'https://abcdefghijklmnop.supabase.co';
const B = { supabaseUrl: URL_OK, configUrl: 'https://config.example.workers.dev/config' };
const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.fake';
const answer = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
beforeEach(() => store.clear());

describe('built-in library (web)', () => {
  it('has none in test builds, so the manual form shows', () => {
    expect(BUILT_IN).toBeNull();
  });
  it('fetches, checks and saves the connection so later starts need no network', async () => {
    expect(await connectBuiltIn(B, answer({ supabaseUrl: URL_OK, anonKey: JWT }))).toBe(true);
    expect(loadWebConfig()).toEqual({ supabaseUrl: URL_OK, anonKey: JWT });
  });
  it('saves nothing when the answer names another project, is not a public key, or fails', async () => {
    expect(await connectBuiltIn(B, answer({ supabaseUrl: 'https://otherproject1234.supabase.co', anonKey: JWT }))).toBe(false);
    expect(await connectBuiltIn(B, answer({ supabaseUrl: URL_OK, anonKey: 'not-a-public-key-at-all' }))).toBe(false);
    expect(await connectBuiltIn(B, answer({ error: 'not configured' }, 503))).toBe(false);
    expect(await connectBuiltIn(B, (async () => { throw new TypeError('offline'); }) as unknown as typeof fetch)).toBe(false);
    expect(await connectBuiltIn(null, answer({ supabaseUrl: URL_OK, anonKey: JWT }))).toBe(false);
    expect(loadWebConfig()).toBeNull();
  });
  it('remembers a choice to use a different library', () => {
    expect(wantsManualConnect()).toBe(false);
    setManualConnect(true); expect(wantsManualConnect()).toBe(true);
    setManualConnect(false); expect(wantsManualConnect()).toBe(false);
  });
});
