import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Service } from '../lib/service';
import { QueueDB, counts } from '../lib/queue';
import { memoryKV } from '../lib/storage';
import { saveConfig } from '../lib/config';
import type { ReadResult } from '@vl/core';

const LIB = '11111111-1111-4111-8111-111111111111';
const read: ReadResult = { platform: 'tiktok', platform_id: '7300000000000000001', format: 'short', url: 'https://www.tiktok.com/@madeup/video/7300000000000000001', caption: 'made-up' };

function fakeClient(opts: { role?: string; rpc?: (fn: string, args?: unknown) => Promise<{ data: unknown; error: { code?: string; message: string } | null }> } = {}) {
  const invoke = vi.fn().mockResolvedValue({ data: {}, error: null });
  const rpc = vi.fn(opts.rpc ?? (async () => ({ data: 'video-1', error: null })));
  const client: any = {
    auth: {
      getUser: async () => ({ data: { user: { id: 'user-1' } } }),
      getSession: async () => ({ data: { session: { user: { email: 'made.up@example.com' } } } }),
    },
    from: () => ({ select: () => ({ eq: async () => ({ data: [{ role: opts.role ?? 'editor', libraries: { id: LIB, name: 'Test library' } }], error: null }) }) }),
    rpc,
    functions: { invoke },
  };
  return { client, rpc, invoke };
}

let db: QueueDB;
let kv: ReturnType<typeof memoryKV>;
beforeEach(async () => {
  db = new QueueDB(`s-${Math.random()}`); await db.open();
  kv = memoryKV();
  await saveConfig(kv, { supabaseUrl: 'https://abcd1234.supabase.co', anonKey: 'x'.repeat(40), defaultLibraryId: LIB });
});

describe('Service.save', () => {
  it('saves to the default library and asks the server to fill details', async () => {
    const f = fakeClient();
    const s = new Service(kv, db, () => f.client);
    const r = await s.save({ read, tags: [{ kind: 'hook', name: 'question' }] });
    expect(r).toEqual({ ok: true, status: 'saved', libraryName: 'Test library', videoId: 'video-1', libraryId: LIB, canEdit: true });
    const sent = (f.rpc.mock.calls[0] as unknown[])[1] as { p: Record<string, unknown> };
    expect(sent.p).toMatchObject({ library_id: LIB, platform_id: '7300000000000000001', tags: [{ kind: 'hook', name: 'question' }] });
    expect(f.invoke).toHaveBeenCalledWith('enrich-video', { body: { videoId: 'video-1' } });
    expect(await counts(db)).toMatchObject({ pending: 0, failed: 0 });
  });

  it('refuses for a viewer before sending anything', async () => {
    const f = fakeClient({ role: 'viewer' });
    const r = await new Service(kv, db, () => f.client).save({ read });
    expect(r.ok).toBe(false);
    expect(f.rpc).not.toHaveBeenCalled();
  });

  it('keeps the save in the queue when the network fails', async () => {
    const f = fakeClient({ rpc: async () => ({ data: null, error: { message: 'TypeError: Failed to fetch' } }) });
    const r = await new Service(kv, db, () => f.client).save({ read });
    expect(r).toEqual({ ok: true, status: 'queued', libraryName: 'Test library', reason: "Couldn't reach the library" });
    expect(await counts(db)).toMatchObject({ pending: 1, failed: 0 });
  });

  it('reports a server refusal instead of pretending it was saved', async () => {
    const f = fakeClient({ rpc: async () => ({ data: null, error: { code: '42501', message: 'new row violates row-level security policy' } }) });
    const r = await new Service(kv, db, () => f.client).save({ read });
    expect(r.ok).toBe(false);
    expect(await counts(db)).toMatchObject({ pending: 0, failed: 0 });
  });

  it('rejects a page that gave no usable link', async () => {
    const f = fakeClient();
    const r = await new Service(kv, db, () => f.client).save({ read: { ...read, url: 'javascript:alert(1)' } });
    expect(r.ok).toBe(false);
    expect(f.rpc).not.toHaveBeenCalled();
  });
});

describe('Service.flush', () => {
  it('never sends the same queued save twice when two flushes overlap', async () => {
    let calls = 0;
    const f = fakeClient({ rpc: async () => { calls++; await new Promise((r) => setTimeout(r, 20)); return { data: 'v', error: null }; } });
    const s = new Service(kv, db, () => f.client);
    const { enqueue } = await import('../lib/queue');
    await enqueue(db, { client_id: '00000000-0000-4000-8000-000000000009', library_id: LIB, platform: 'tiktok', platform_id: '9', format: 'short', url: 'https://www.tiktok.com/@a/video/9' });
    await Promise.all([s.flush(), s.flush()]);
    expect(calls).toBe(1);
  });
});

describe('v0.2 background features', () => {
  it('stores the YouTube transcript after a save', async () => {
    const f = fakeClient();
    const s = new Service(kv, db, () => f.client);
    await s.save({ read: { ...read, platform: 'youtube', platform_id: 'madeupid001', url: 'https://www.youtube.com/watch?v=madeupid001' }, transcript: 'made-up words' });
    await new Promise((r) => setTimeout(r, 0));
    expect(f.rpc).toHaveBeenCalledWith('save_video_transcript', { v: 'video-1', t: 'made-up words' });
  });

  it('sends a TikTok profile snapshot to each library it can edit, then waits an hour, unless you pressed Refresh (0.9.0: totals and counts in one call)', async () => {
    const f = fakeClient({ rpc: async () => ({ data: { videos: 3 }, error: null }) });
    const s = new Service(kv, db, () => f.client);
    const snap = { platform: 'tiktok' as const, handle: 'madeupcreator', followers: 1000, items: [{ platform_id: '7300000000000000009', url: 'https://www.tiktok.com/@madeupcreator/video/7300000000000000009', views: 50, likes: 7 }] };
    expect(await s.profileSnapshot(snap)).toBe(3);
    expect(f.rpc).toHaveBeenCalledWith('record_creator_stats', { p: expect.objectContaining({ library_id: LIB, handle: 'madeupcreator', only_tracked: true,
      stats: { followers: 1000, following: null, total_likes: null, video_count: null },
      items: [{ platform_id: '7300000000000000009', views: 50, likes: 7, comments: null, shares: null, saves: null }] }) });
    expect(await s.profileSnapshot(snap)).toBe(0);
    expect(f.rpc).toHaveBeenCalledTimes(1);
    expect(await s.profileSnapshot({ ...snap, force: true })).toBe(3);
  });

  it('a look before the creator was tracked does not hold back the first real one (0.11.0)', async () => {
    let tracked = false;
    const f = fakeClient({ rpc: async () => ({ data: { videos: tracked ? 2 : 0 }, error: null }) });
    const s = new Service(kv, db, () => f.client);
    const snap = { platform: 'tiktok' as const, handle: 'madeupcreator3', items: [{ platform_id: '7300000000000000007', url: 'https://www.tiktok.com/@madeupcreator3/video/7300000000000000007', views: 5 }] };
    expect(await s.profileSnapshot(snap)).toBe(0);
    tracked = true;
    expect(await s.profileSnapshot(snap)).toBe(2);
  });

  it('falls back to the older snapshot call before the 0.9.0 database update', async () => {
    const f = fakeClient({ rpc: async (fn: string) => (fn === 'record_creator_stats' ? { data: null, error: { code: 'PGRST202', message: 'Could not find the function' } } : { data: 2, error: null }) });
    const s = new Service(kv, db, () => f.client);
    const snap = { platform: 'tiktok' as const, handle: 'madeupcreator2', items: [{ platform_id: '7300000000000000008', url: 'https://www.tiktok.com/@madeupcreator2/video/7300000000000000008', views: 5 }] };
    expect(await s.profileSnapshot(snap)).toBe(2);
    expect(f.rpc).toHaveBeenCalledWith('record_profile_snapshot', { p: expect.objectContaining({ handle: 'madeupcreator2', items: [{ platform_id: '7300000000000000008', url: 'https://www.tiktok.com/@madeupcreator2/video/7300000000000000008', views: 5 }] }) });
  });

  it('does not send snapshots for a viewer-only library', async () => {
    const f = fakeClient({ role: 'viewer', rpc: async () => ({ data: 3, error: null }) });
    const s = new Service(kv, db, () => f.client);
    expect(await s.profileSnapshot({ platform: 'tiktok', handle: 'x_demo', items: [] })).toBe(0);
    expect(f.rpc).not.toHaveBeenCalled();
  });

  it('keeps AI settings, and only allows a local Ollama address', async () => {
    const s = new Service(kv, db, () => fakeClient().client);
    await s.setAi({ order: ['gemini', 'ollama', 'nano'], geminiKey: ' made-up-key ', ollamaUrl: 'http://localhost:11434' });
    expect(await s.getAi()).toMatchObject({ order: ['gemini', 'ollama', 'nano'], geminiKey: 'made-up-key' });
    await expect(s.setAi({ order: ['nano'], ollamaUrl: 'https://evil.example' })).rejects.toThrow(/localhost/);
  });

  it('refuses a web app address that is not http(s)', async () => {
    const s = new Service(kv, db, () => fakeClient().client);
    await expect(s.setWebApp('javascript:alert(1)')).rejects.toThrow();
    await s.setWebApp('https://my-library.pages.dev');
    expect((await s.state()).webAppUrl).toBe('https://my-library.pages.dev');
  });
});

describe('Google sign-in (v0.3)', () => {
  const redirect = 'https://aimilfijkimeccbcamhalplfhclaeehb.chromiumapp.org/';
  function googleClient(exchange = vi.fn().mockResolvedValue({ data: {}, error: null })) {
    const f = fakeClient();
    f.client.auth.signInWithOAuth = vi.fn().mockResolvedValue({ data: { url: 'https://abcd1234.supabase.co/auth/v1/authorize?provider=google&redirect_to=x' }, error: null });
    f.client.auth.exchangeCodeForSession = exchange;
    return { f, exchange };
  }
  const oauth = (finished: string | Error) => ({ redirectUrl: () => redirect, open: vi.fn(async () => { if (finished instanceof Error) throw finished; return finished; }) });

  it('opens Google, then swaps the returned code for a session', async () => {
    const { f, exchange } = googleClient();
    const o = oauth(`${redirect}?code=made-up-code`);
    await new Service(kv, db, () => f.client, undefined, o).signInWithGoogle();
    expect(f.client.auth.signInWithOAuth).toHaveBeenCalledWith({ provider: 'google', options: { redirectTo: redirect, skipBrowserRedirect: true, queryParams: { prompt: 'select_account' } } });
    expect(o.open).toHaveBeenCalledWith(expect.stringMatching(/^https:\/\/abcd1234\.supabase\.co\/auth\/v1\/authorize/));
    expect(exchange).toHaveBeenCalledWith('made-up-code');
  });

  it('reports a cancelled window and a refused sign-in in plain words', async () => {
    const a = googleClient();
    await expect(new Service(kv, db, () => a.f.client, undefined, oauth(new Error('The user did not approve access.'))).signInWithGoogle()).rejects.toThrow('Google sign-in was cancelled');
    const b = googleClient();
    await expect(new Service(kv, db, () => b.f.client, undefined, oauth(`${redirect}#error=access_denied&error_description=Email+not+allowed`)).signInWithGoogle()).rejects.toThrow('Email not allowed');
    expect(b.exchange).not.toHaveBeenCalled();
  });

  it('refuses a sign-in that comes back to another address', async () => {
    const { f, exchange } = googleClient();
    await expect(new Service(kv, db, () => f.client, undefined, oauth('https://evil.example/?code=x')).signInWithGoogle()).rejects.toThrow(/unexpected address/);
    expect(exchange).not.toHaveBeenCalled();
  });

  it('hides Google only when the project says it is off (0.8.4: still offered when the settings can\'t be read)', async () => {
    const on = vi.fn(async () => new Response(JSON.stringify({ external: { google: true } })));
    expect(await new Service(kv, db, () => fakeClient().client, undefined, undefined, on as unknown as typeof fetch).googleAvailable()).toBe(true);
    expect(on).toHaveBeenCalledWith('https://abcd1234.supabase.co/auth/v1/settings', { headers: { apikey: 'x'.repeat(40) } });
    const off = vi.fn(async () => new Response(JSON.stringify({ external: { google: false } })));
    expect(await new Service(kv, db, () => fakeClient().client, undefined, undefined, off as unknown as typeof fetch).googleAvailable()).toBe(false);
    const down = vi.fn(async () => { throw new Error('offline'); });
    expect(await new Service(kv, db, () => fakeClient().client, undefined, undefined, down as unknown as typeof fetch).googleAvailable()).toBe(true);
    const busy = vi.fn(async () => new Response('busy', { status: 503 }));
    expect(await new Service(kv, db, () => fakeClient().client, undefined, undefined, busy as unknown as typeof fetch).googleAvailable()).toBe(true);
  });
});
