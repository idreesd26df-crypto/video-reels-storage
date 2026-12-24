import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Service } from '../lib/service';
import { QueueDB, counts } from '../lib/queue';
import { memoryKV } from '../lib/storage';
import { saveConfig } from '../lib/config';
import type { ReadResult } from '@vl/core';

const LIB = '11111111-1111-4111-8111-111111111111';
const read: ReadResult = { platform: 'tiktok', platform_id: '7300000000000000001', format: 'short', url: 'https://www.tiktok.com/@madeup/video/7300000000000000001', caption: 'made-up' };

function fakeClient(opts: { role?: string; rpc?: () => Promise<{ data: unknown; error: { code?: string; message: string } | null }> } = {}) {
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
    expect(await counts(db)).toEqual({ pending: 0, failed: 0 });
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
    expect(r).toEqual({ ok: true, status: 'queued', libraryName: 'Test library' });
    expect(await counts(db)).toEqual({ pending: 1, failed: 0 });
  });

  it('reports a server refusal instead of pretending it was saved', async () => {
    const f = fakeClient({ rpc: async () => ({ data: null, error: { code: '42501', message: 'new row violates row-level security policy' } }) });
    const r = await new Service(kv, db, () => f.client).save({ read });
    expect(r.ok).toBe(false);
    expect(await counts(db)).toEqual({ pending: 0, failed: 0 });
  });

  it('rejects a page that gave no usable link', async () => {
    const f = fakeClient();
    const r = await new Service(kv, db, () => f.client).save({ read: { ...read, url: 'javascript:alert(1)' } });
    expect(r.ok).toBe(false);
    expect(f.rpc).not.toHaveBeenCalled();
  });
});

describe('Service.configure', () => {
  it('rejects an address that is not a Supabase project', async () => {
    const s = new Service(memoryKV(), db, () => fakeClient().client);
    await expect(s.configure({ supabaseUrl: 'https://evil.example.com', anonKey: 'x'.repeat(40) })).rejects.toThrow(/supabase\.co/);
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

  it('sends a TikTok profile snapshot to each library it can edit, then waits 6 hours', async () => {
    const f = fakeClient({ rpc: async () => ({ data: 3, error: null }) });
    const s = new Service(kv, db, () => f.client);
    const snap = { platform: 'tiktok' as const, handle: 'madeupcreator', followers: 1000, items: [{ platform_id: '7300000000000000009', url: 'https://www.tiktok.com/@madeupcreator/video/7300000000000000009', views: 50 }] };
    expect(await s.profileSnapshot(snap)).toBe(3);
    expect(f.rpc).toHaveBeenCalledWith('record_profile_snapshot', { p: expect.objectContaining({ library_id: LIB, handle: 'madeupcreator' }) });
    expect(await s.profileSnapshot(snap)).toBe(0);
    expect(f.rpc).toHaveBeenCalledTimes(1);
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

  it('forgets the project on disconnect', async () => {
    const f = fakeClient();
    f.client.auth.signOut = vi.fn().mockResolvedValue({});
    const s = new Service(kv, db, () => f.client);
    await s.disconnect();
    expect((await s.state()).configured).toBe(false);
  });

  it('refuses a web app address that is not http(s)', async () => {
    const s = new Service(kv, db, () => fakeClient().client);
    await expect(s.setWebApp('javascript:alert(1)')).rejects.toThrow();
    await s.setWebApp('https://my-library.pages.dev');
    expect((await s.state()).webAppUrl).toBe('https://my-library.pages.dev');
  });
});
