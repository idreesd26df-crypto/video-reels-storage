import { describe, it, expect, vi } from 'vitest';
import { acceptFetchedConfig, buildTimeConnection, builtInFrom, fetchBuiltInConfig, isBuiltInProject, looksLikePublicKey } from '../src/connection';

// Made-up values only
const URL_OK = 'https://abcdefghijklmnop.supabase.co';
const CONFIG = 'https://config.example.workers.dev/config';
const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.fake';
const PUB = 'sb_publishable_madeUpKey_123-abc';
const B = { supabaseUrl: URL_OK, configUrl: CONFIG };
const answer = (body: unknown, status = 200) => vi.fn(async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })) as unknown as typeof fetch;

describe('built-in values', () => {
  it('needs both a Supabase project URL and an https config URL', () => {
    expect(builtInFrom(URL_OK, CONFIG)).toEqual(B);
    expect(builtInFrom(`${URL_OK}/`, ` ${CONFIG} `)).toEqual(B);
    expect(builtInFrom('', CONFIG)).toBeNull();
    expect(builtInFrom(URL_OK, '')).toBeNull();
    expect(builtInFrom(undefined, undefined)).toBeNull();
    expect(builtInFrom('https://example.com', CONFIG)).toBeNull();
    expect(builtInFrom(URL_OK, 'http://config.example.workers.dev/config')).toBeNull();
  });
});

describe('accepting a fetched config', () => {
  it('takes a JWT or publishable key for exactly the built-in project', () => {
    expect(acceptFetchedConfig({ supabaseUrl: URL_OK, anonKey: JWT }, B)).toEqual({ supabaseUrl: URL_OK, anonKey: JWT });
    expect(acceptFetchedConfig({ supabaseUrl: URL_OK, anonKey: PUB, extra: 1 }, B)).toEqual({ supabaseUrl: URL_OK, anonKey: PUB });
  });
  it('refuses another project, a look-alike, or a key that is not a public key', () => {
    for (const j of [null, 'text', [], {}, { supabaseUrl: 'https://otherproject1234.supabase.co', anonKey: JWT },
      { supabaseUrl: `${URL_OK}/`, anonKey: JWT }, { supabaseUrl: URL_OK.toUpperCase(), anonKey: JWT },
      { supabaseUrl: URL_OK, anonKey: 'short' }, { supabaseUrl: URL_OK, anonKey: 'not a key with spaces in it at all' },
      { supabaseUrl: URL_OK, anonKey: 'sb_secret_madeUpKey_123456' }, { supabaseUrl: URL_OK, anonKey: 42 }])
      expect(acceptFetchedConfig(j, B)).toBeNull();
  });
  it('recognises public keys', () => {
    expect(looksLikePublicKey(JWT)).toBe(true);
    expect(looksLikePublicKey(PUB)).toBe(true);
    expect(looksLikePublicKey('a.b.c')).toBe(false);
  });
  it('tells the built-in project apart', () => {
    expect(isBuiltInProject({ supabaseUrl: URL_OK }, B)).toBe(true);
    expect(isBuiltInProject({ supabaseUrl: 'https://otherproject1234.supabase.co' }, B)).toBe(false);
    expect(isBuiltInProject(null, B)).toBe(false);
    expect(isBuiltInProject({ supabaseUrl: URL_OK }, null)).toBe(false);
  });
});

describe('fetching the config', () => {
  it('returns the accepted connection', async () => {
    const f = answer({ supabaseUrl: URL_OK, anonKey: JWT });
    expect(await fetchBuiltInConfig(B, f)).toEqual({ supabaseUrl: URL_OK, anonKey: JWT });
    expect((f as any).mock.calls[0][0]).toBe(CONFIG);
  });
  it('returns null on an error status, bad JSON, a wrong project or a network failure', async () => {
    expect(await fetchBuiltInConfig(B, answer({ error: 'not configured' }, 503))).toBeNull();
    expect(await fetchBuiltInConfig(B, answer('<html>'))).toBeNull();
    expect(await fetchBuiltInConfig(B, answer({ supabaseUrl: 'https://otherproject1234.supabase.co', anonKey: JWT }))).toBeNull();
    expect(await fetchBuiltInConfig(B, (async () => { throw new TypeError('offline'); }) as unknown as typeof fetch)).toBeNull();
  });
  it('gives up after the timeout', async () => {
    const hang = ((_u: string, init: RequestInit) => new Promise((_r, reject) => init.signal!.addEventListener('abort', () => reject(new Error('aborted'))))) as unknown as typeof fetch;
    expect(await fetchBuiltInConfig(B, hang, 20)).toBeNull();
  });
});

describe('build-time connection (dev and test builds only)', () => {
  it('takes a hosted or local project URL with a key', () => {
    expect(buildTimeConnection(`${URL_OK}/`, ` ${JWT} `)).toEqual({ supabaseUrl: URL_OK, anonKey: JWT });
    expect(buildTimeConnection('http://127.0.0.1:54321', PUB)).toEqual({ supabaseUrl: 'http://127.0.0.1:54321', anonKey: PUB });
    expect(buildTimeConnection('http://localhost:54321', JWT)).toEqual({ supabaseUrl: 'http://localhost:54321', anonKey: JWT });
  });
  it('is off when either value is missing or odd', () => {
    expect(buildTimeConnection(undefined, undefined)).toBeNull();
    expect(buildTimeConnection(URL_OK, undefined)).toBeNull();
    expect(buildTimeConnection(URL_OK, '')).toBeNull();
    expect(buildTimeConnection(undefined, JWT)).toBeNull();
    expect(buildTimeConnection('https://example.com', JWT)).toBeNull();
    expect(buildTimeConnection('http://192.168.1.5:54321', JWT)).toBeNull();
    expect(buildTimeConnection(URL_OK, 'short')).toBeNull();
    expect(buildTimeConnection(URL_OK, 'has a space in it, not a key')).toBeNull();
  });
});
