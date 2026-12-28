import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Service, TIMEOUTS } from '../lib/service';
import { QueueDB, counts } from '../lib/queue';
import { memoryKV } from '../lib/storage';
import { saveConfig } from '../lib/config';
import { knownLabel, outcomeText, VIDEO_LINK_PATTERNS } from '../lib/menus';
import type { ReadResult } from '@vl/core';

const LIB = '11111111-1111-4111-8111-111111111111';
const read: ReadResult = { platform: 'youtube', platform_id: 'madeupid001', format: 'long', url: 'https://www.youtube.com/watch?v=madeupid001', title: 'Made-up video' };
const never = () => new Promise<never>(() => {});

/** A Supabase client stand-in: every query chain ends in `answer(table)`. */
function client(o: { session?: () => Promise<unknown>; rpc?: (fn: string, args: any) => Promise<unknown>; answer?: (table: string) => unknown } = {}) {
  const rpc = vi.fn(o.rpc ?? (async () => ({ data: 'video-1', error: null })));
  const from = vi.fn((table: string) => {
    const chain: any = { then: (ok: any, bad: any) => Promise.resolve(o.answer ? o.answer(table) : { data: [{ role: 'editor', libraries: { id: LIB, name: 'Made Up Library' } }], error: null }).then(ok, bad) };
    for (const m of ['select', 'eq', 'is', 'limit', 'order', 'in', 'not']) chain[m] = () => chain;
    return chain;
  });
  return {
    rpc, from,
    c: {
      auth: { getSession: o.session ?? (async () => ({ data: { session: { access_token: 'made-up-token', user: { id: 'user-1', email: 'made.up@example.com' } } } })), getUser: async () => ({ data: { user: { id: 'user-1' } } }) },
      from, rpc, functions: { invoke: vi.fn().mockResolvedValue({ data: {}, error: null }) },
    } as any,
  };
}

let db: QueueDB; let kv: ReturnType<typeof memoryKV>;
const saved = { ...TIMEOUTS };
beforeEach(async () => {
  db = new QueueDB(`f-${Math.random()}`); await db.open();
  kv = memoryKV();
  await saveConfig(kv, { supabaseUrl: 'https://abcd1234.supabase.co', anonKey: 'x'.repeat(40), defaultLibraryId: LIB, webAppUrl: 'https://made-up.pages.dev' });
  Object.assign(TIMEOUTS, { session: 40, libraries: 40, save: 60, lookup: 40, transcript: 40 });
});
afterEach(() => { Object.assign(TIMEOUTS, saved); });

describe('the Save button never spins forever', () => {
  it('a save request that hangs ends as "saved offline" with the reason, and stays queued', async () => {
    const f = client({ rpc: () => never() });
    const t0 = Date.now();
    const r = await new Service(kv, db, () => f.c).save({ read });
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(r).toMatchObject({ ok: true, status: 'queued', reason: 'The library took too long to answer' });
    expect(await counts(db)).toMatchObject({ pending: 1, failed: 0 });
  });
  it('a stuck sign-in check does not block the save (the server still checks the library)', async () => {
    const f = client({ session: () => never() });
    // The login supabase-js stored is read directly when getSession() is stuck (made-up values)
    await kv.set('sb-abcd1234-auth-token', JSON.stringify({ access_token: 'made-up-token', user: { id: 'user-1', email: 'made.up@example.com' } }));
    const r = await new Service(kv, db, () => f.c).save({ read });
    expect(r).toMatchObject({ ok: true, status: 'saved', videoId: 'video-1' });
    // Nobody stored at all: the save says to sign in instead of queueing it for whoever signs in next
    await kv.remove('sb-abcd1234-auth-token');
    expect(await new Service(kv, db, () => f.c).save({ read })).toEqual({ ok: false, error: 'Sign in first: click the Video Library icon' });
  });
  it('does not ask for the library list again on every save', async () => {
    const f = client();
    const s = new Service(kv, db, () => f.c);
    await s.save({ read }); await s.save({ read: { ...read, platform_id: 'madeupid002', url: 'https://www.youtube.com/watch?v=madeupid002' } });
    expect(f.from.mock.calls.filter(([t]) => t === 'library_members')).toHaveLength(1);
  });
  it('captions go separately after the save and never hold it', async () => {
    const f = client();
    const s = new Service(kv, db, () => f.c);
    expect(await s.saveTranscript('video-1', 'made-up words')).toBe(true);
    expect(f.rpc).toHaveBeenCalledWith('save_video_transcript', { v: 'video-1', t: 'made-up words' });
    const stuck = client({ rpc: () => never() });
    expect(await new Service(kv, db, () => stuck.c).saveTranscript('video-1', 'x')).toBe(false);
  });
});

describe('"Saved by …" on the page', () => {
  it('finds who saved this video in the default library, then answers from memory', async () => {
    const f = client({ answer: (t) => (t === 'videos' ? { data: [{ id: 'video-9', library_id: LIB, created_at: '2026-12-26T10:00:00Z', saved_by: 'user-2', profiles: { display_name: 'Sam Demo' }, libraries: { name: 'Made Up Library' } }], error: null } : { data: [], error: null }) });
    const s = new Service(kv, db, () => f.c);
    const k = await s.lookup('youtube', 'madeupid001');
    expect(k).toEqual({ videoId: 'video-9', libraryId: LIB, libraryName: 'Made Up Library', savedBy: 'Sam Demo', savedAt: '2026-12-26T10:00:00Z', mine: false, title: null });
    expect(knownLabel(k!)).toBe('Saved by Sam Demo');
    await s.lookup('youtube', 'madeupid001');
    expect(f.from.mock.calls.filter(([t]) => t === 'videos')).toHaveLength(1);
  });
  it('a video just saved here shows as "Saved by you" without asking', async () => {
    const f = client();
    const s = new Service(kv, db, () => f.c);
    await s.save({ read });
    expect(knownLabel((await s.lookup('youtube', 'madeupid001'))!)).toBe('Saved by you');
    expect(f.from.mock.calls.filter(([t]) => t === 'videos')).toHaveLength(0);
  });
  it('says nothing when it can\'t tell in time, or for an odd id', async () => {
    const f = client({ answer: () => never() });
    expect(await new Service(kv, db, () => f.c).lookup('youtube', 'madeupid001')).toBeNull();
    expect(await new Service(kv, db, () => f.c).lookup('youtube', 'bad id;drop')).toBeNull();
  });
});

describe('right-click "Save link to Video Library"', () => {
  it('saves a normal video link through the queue without opening it', async () => {
    const f = client();
    const r = await new Service(kv, db, () => f.c).saveUrl('https://www.tiktok.com/@made.up/video/7400000000000000001?_t=x');
    expect(r).toMatchObject({ ok: true, status: 'saved' });
    expect(f.rpc).toHaveBeenCalledWith('save_video', { p: expect.objectContaining({ platform: 'tiktok', platform_id: '7400000000000000001', url: 'https://www.tiktok.com/@made.up/video/7400000000000000001' }) });
  });
  it('sends a TikTok share link to quick-save (the server opens it), with a time limit', async () => {
    const f = client();
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ status: 'exists', video_id: 'video-3', library_id: LIB, library_name: 'Made Up Library' }), { status: 200 }));
    const r = await new Service(kv, db, () => f.c, undefined, undefined, fetcher as unknown as typeof fetch).saveUrl('https://vm.tiktok.com/ZMmadeup1/');
    expect(r).toMatchObject({ ok: true, status: 'saved', videoId: 'video-3', existed: true });
    expect(outcomeText(r)).toBe('Already in Made Up Library');
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://abcd1234.supabase.co/functions/v1/quick-save');
    expect(JSON.parse(String(init.body))).toMatchObject({ url: 'https://vm.tiktok.com/ZMmadeup1/', saved_via: 'extension', library_id: LIB });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });
  it('explains a refused or unreachable share link', async () => {
    const f = client();
    const refuse = vi.fn(async () => new Response(JSON.stringify({ error: 'TikTok didn\'t open this share link in time.' }), { status: 422 }));
    expect(await new Service(kv, db, () => f.c, undefined, undefined, refuse as unknown as typeof fetch).saveUrl('https://vm.tiktok.com/ZMmadeup1/')).toEqual({ ok: false, error: 'TikTok didn\'t open this share link in time.' });
    const down = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    expect(await new Service(kv, db, () => f.c, undefined, undefined, down as unknown as typeof fetch).saveUrl('https://vm.tiktok.com/ZMmadeup1/')).toEqual({ ok: false, error: "Couldn't reach the library" });
    expect(await new Service(kv, db, () => f.c).saveUrl('https://example.com/video')).toMatchObject({ ok: false });
  });
  it('the menu shows on video links of all three sites', () => {
    const toRe = (p: string) => new RegExp(`^${p.replace(/[.?+^$()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);
    const shows = (u: string) => VIDEO_LINK_PATTERNS.some((p) => toRe(p).test(u));
    expect(shows('https://www.youtube.com/watch?v=madeupid001')).toBe(true);
    expect(shows('https://youtu.be/madeupid001')).toBe(true);
    expect(shows('https://www.tiktok.com/@made.up/video/7400000000000000001')).toBe(true);
    expect(shows('https://vm.tiktok.com/ZMmadeup1/')).toBe(true);
    expect(shows('https://www.instagram.com/reel/Cmadeup123/')).toBe(true);
    expect(shows('https://example.com/watch?v=1')).toBe(false);
  });
});
