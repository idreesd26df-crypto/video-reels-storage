import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Service, UNREACHABLE } from '../lib/service';
import { QueueDB } from '../lib/queue';
import { memoryKV } from '../lib/storage';
import { loadConfig, saveConfig } from '../lib/config';
import { SOURCE, sourceFrom, type LibrarySource } from '../lib/built-in';

// Made-up values only
const URL_OK = 'https://abcdefghijklmnop.supabase.co';
const CONFIG = 'https://config.example.workers.dev/config';
const WEB = 'https://library.example.pages.dev';
const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.fake';
const LOCAL_KEY = 'made-up-local-anon-key-000000';
const B: LibrarySource = sourceFrom({ supabaseUrl: URL_OK, configUrl: CONFIG, webAppUrl: WEB });
const answer = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
const client: any = { auth: { getSession: async () => ({ data: { session: null } }), signOut: async () => ({}) } };

let db: QueueDB;
let kv: ReturnType<typeof memoryKV>;
beforeEach(async () => { db = new QueueDB(`b-${Math.random()}`); await db.open(); kv = memoryKV(); });
const service = (fetcher: typeof fetch, source: LibrarySource | null = B) => new Service(kv, db, () => client, undefined, undefined, fetcher, source);

describe('where the connection comes from', () => {
  it('has nothing in unit-test builds', () => {
    expect(SOURCE).toEqual({ builtIn: null, build: null, webAppUrl: undefined });
  });
  it('production: project URL and config worker, no key', () => {
    expect(B).toEqual({ builtIn: { supabaseUrl: URL_OK, configUrl: CONFIG }, build: null, webAppUrl: WEB });
  });
  it('test builds: a local project and key given at build time', () => {
    expect(sourceFrom({ supabaseUrl: 'http://127.0.0.1:54321', anonKey: LOCAL_KEY, configUrl: 'off', webAppUrl: 'http://127.0.0.1:5173' }))
      .toEqual({ builtIn: null, build: { supabaseUrl: 'http://127.0.0.1:54321', anonKey: LOCAL_KEY }, webAppUrl: 'http://127.0.0.1:5173' });
  });
  it('drops a web app address that is not https (or local)', () => {
    expect(sourceFrom({ webAppUrl: 'javascript:alert(1)' }).webAppUrl).toBeUndefined();
    expect(sourceFrom({ webAppUrl: 'http://example.com' }).webAppUrl).toBeUndefined();
  });
});

describe('built-in library (extension)', () => {
  it('connects by itself on first run, saves it, and goes to sign-in', async () => {
    const f = answer({ supabaseUrl: URL_OK, anonKey: JWT });
    const s = service(f);
    const st = await s.state();
    expect(st).toMatchObject({ configured: true, signedIn: false, webAppUrl: WEB });
    expect(await loadConfig(kv)).toEqual({ supabaseUrl: URL_OK, anonKey: JWT, webAppUrl: WEB });
    // Later starts use the saved connection, with no network
    await s.state();
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('reports "not reachable" (no form) when the answer is wrong or the server is down, and Try again works', async () => {
    for (const f of [answer({ supabaseUrl: 'https://otherproject1234.supabase.co', anonKey: JWT }), answer({ supabaseUrl: URL_OK, anonKey: 'not a key' }),
      answer({ error: 'not configured' }, 503), (async () => { throw new TypeError('offline'); }) as unknown as typeof fetch]) {
      expect(await service(f).state()).toMatchObject({ configured: false, signedIn: false });
      expect(await loadConfig(kv)).toBeNull();
    }
    let up = false;
    const flaky = vi.fn(async () => (up ? new Response(JSON.stringify({ supabaseUrl: URL_OK, anonKey: JWT })) : new Response('', { status: 503 }))) as unknown as typeof fetch;
    const s = service(flaky);
    expect((await s.state()).configured).toBe(false);
    up = true;
    expect((await s.state()).configured).toBe(true);
  });
  it('says the library could not be reached when an action needs it', async () => {
    const s = service(answer({ error: 'down' }, 503));
    await expect(s.signIn('someone@example.com', 'made-up-password')).rejects.toThrow(UNREACHABLE);
  });
  it('replaces a library saved by hand in an older version with the built-in one', async () => {
    await saveConfig(kv, { supabaseUrl: 'https://otherproject1234.supabase.co', anonKey: 'x'.repeat(40), defaultLibraryId: 'old' });
    const f = answer({ supabaseUrl: URL_OK, anonKey: JWT });
    expect(await service(f).state()).toMatchObject({ configured: true });
    expect(await loadConfig(kv)).toEqual({ supabaseUrl: URL_OK, anonKey: JWT, webAppUrl: WEB });
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('keeps a saved connection to the built-in project with no fetch', async () => {
    await saveConfig(kv, { supabaseUrl: URL_OK, anonKey: JWT, defaultLibraryId: 'lib-1' });
    const f = answer({ supabaseUrl: URL_OK, anonKey: JWT });
    expect(await service(f).state()).toMatchObject({ configured: true, defaultLibraryId: 'lib-1' });
    expect(f).not.toHaveBeenCalled();
  });
  it('fetches only once when several messages arrive together', async () => {
    const f = answer({ supabaseUrl: URL_OK, anonKey: JWT });
    const s = service(f);
    await Promise.all([s.state(), s.state(), s.state()]);
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe('build-time key (dev and test builds only)', () => {
  const local = sourceFrom({ supabaseUrl: 'http://127.0.0.1:54321', anonKey: LOCAL_KEY, webAppUrl: 'http://127.0.0.1:5173' });
  it('is used directly with no fetch, keeping the chosen library', async () => {
    const f = answer({});
    await saveConfig(kv, { supabaseUrl: 'http://127.0.0.1:54321', anonKey: 'old-local-key-00000000000', defaultLibraryId: 'lib-1' });
    expect(await service(f, local).state()).toMatchObject({ configured: true, defaultLibraryId: 'lib-1', webAppUrl: 'http://127.0.0.1:5173' });
    expect(await loadConfig(kv)).toMatchObject({ supabaseUrl: 'http://127.0.0.1:54321', anonKey: LOCAL_KEY });
    expect(f).not.toHaveBeenCalled();
  });
});
