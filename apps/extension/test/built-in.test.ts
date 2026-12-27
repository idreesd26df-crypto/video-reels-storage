import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Service } from '../lib/service';
import { QueueDB } from '../lib/queue';
import { memoryKV } from '../lib/storage';
import { loadConfig, saveConfig } from '../lib/config';
import { BUILT_IN } from '../lib/built-in';

// Made-up values only
const URL_OK = 'https://abcdefghijklmnop.supabase.co';
const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.fake';
const B = { supabaseUrl: URL_OK, configUrl: 'https://config.example.workers.dev/config', webAppUrl: 'https://library.example.pages.dev' };
const answer = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
const client: any = { auth: { getSession: async () => ({ data: { session: null } }), signOut: async () => ({}) } };

let db: QueueDB;
let kv: ReturnType<typeof memoryKV>;
beforeEach(async () => { db = new QueueDB(`b-${Math.random()}`); await db.open(); kv = memoryKV(); });
const service = (fetcher: typeof fetch, builtIn: typeof B | null = B) => new Service(kv, db, () => client, undefined, undefined, fetcher, builtIn);

describe('built-in library (extension)', () => {
  it('has none in test builds', () => {
    expect(BUILT_IN).toBeNull();
  });
  it('connects by itself on first run, saves it, and goes to sign-in', async () => {
    const f = answer({ supabaseUrl: URL_OK, anonKey: JWT });
    const s = service(f);
    const st = await s.state();
    expect(st).toMatchObject({ configured: true, signedIn: false, builtIn: true, manual: false, webAppUrl: B.webAppUrl });
    expect(await loadConfig(kv)).toEqual({ supabaseUrl: URL_OK, anonKey: JWT, webAppUrl: B.webAppUrl });
    // Later starts use the saved connection, with no network
    await s.state();
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('shows the manual form when the answer is wrong or the server is unreachable', async () => {
    for (const f of [answer({ supabaseUrl: 'https://otherproject1234.supabase.co', anonKey: JWT }), answer({ supabaseUrl: URL_OK, anonKey: 'not a key' }),
      answer({ error: 'not configured' }, 503), (async () => { throw new TypeError('offline'); }) as unknown as typeof fetch]) {
      expect(await service(f).state()).toMatchObject({ configured: false, builtIn: true, autoFailed: true });
      expect(await loadConfig(kv)).toBeNull();
    }
  });
  it('never fetches in a build with no built-in library', async () => {
    const f = answer({ supabaseUrl: URL_OK, anonKey: JWT });
    expect(await service(f, null).state()).toMatchObject({ configured: false, builtIn: false, autoFailed: false });
    expect(f).not.toHaveBeenCalled();
  });
  it('"Use a different library" forgets it and stops connecting by itself until asked', async () => {
    const f = answer({ supabaseUrl: URL_OK, anonKey: JWT });
    const s = service(f);
    await s.state();
    await s.handle({ type: 'use-other-library' });
    expect(await loadConfig(kv)).toBeNull();
    expect(await s.state()).toMatchObject({ configured: false, manual: true, autoFailed: false });
    expect(f).toHaveBeenCalledTimes(1);
    await s.handle({ type: 'use-built-in' });
    expect(await s.state()).toMatchObject({ configured: true, manual: false });
  });
  it('leaves an existing connection alone', async () => {
    await saveConfig(kv, { supabaseUrl: 'https://otherproject1234.supabase.co', anonKey: 'x'.repeat(40) });
    const f = answer({ supabaseUrl: URL_OK, anonKey: JWT });
    expect(await service(f).state()).toMatchObject({ configured: true });
    expect(f).not.toHaveBeenCalled();
  });
});
