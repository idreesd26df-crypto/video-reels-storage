import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Service, TIMEOUTS } from '../lib/service';
import { QueueDB, counts, enqueue } from '../lib/queue';
import { memoryKV } from '../lib/storage';
import { saveConfig } from '../lib/config';
import { ago, pasteSummary } from '../lib/popup-text';

// Made-up data only
const LIB = '11111111-1111-4111-8111-111111111111';
const YT1 = 'NMmadeup0Ab'; const YT2 = 'NMmadeup0Cd';
const TT = '7400000000000000001';
const never = () => new Promise<never>(() => {});

function client(o: { rpc?: (fn: string, args: any) => Promise<unknown>; videos?: () => unknown; libs?: unknown[] } = {}) {
  let n = 0;
  const rpc = vi.fn(o.rpc ?? (async () => ({ data: `video-${++n}`, error: null })));
  const calls: { table: string; ops: [string, unknown[]][] }[] = [];
  const from = vi.fn((table: string) => {
    const rec = { table, ops: [] as [string, unknown[]][] }; calls.push(rec);
    const chain: any = {
      then: (ok: any, bad: any) => Promise.resolve(table === 'videos' && o.videos ? o.videos()
        : { data: o.libs ?? [{ role: 'editor', libraries: { id: LIB, name: 'Made Up Library' } }], error: null }).then(ok, bad),
    };
    for (const m of ['select', 'eq', 'limit', 'order', 'in', 'not']) chain[m] = (...a: unknown[]) => { rec.ops.push([m, a]); return chain; };
    return chain;
  });
  return {
    rpc, from, calls,
    c: {
      auth: { getSession: async () => ({ data: { session: { access_token: 'made-up-token', user: { id: 'user-1', email: 'made.up@example.com' } } } }), getUser: async () => ({ data: { user: { id: 'user-1' } } }) },
      from, rpc, functions: { invoke: vi.fn().mockResolvedValue({ data: {}, error: null }) },
    } as any,
  };
}

let db: QueueDB; let kv: ReturnType<typeof memoryKV>;
const saved = { ...TIMEOUTS };
beforeEach(async () => {
  db = new QueueDB(`p-${Math.random()}`); await db.open();
  kv = memoryKV();
  await saveConfig(kv, { supabaseUrl: 'https://abcd1234.supabase.co', anonKey: 'x'.repeat(40), defaultLibraryId: LIB, webAppUrl: 'https://made-up.pages.dev' });
  Object.assign(TIMEOUTS, { session: 40, libraries: 40, save: 60, lookup: 40, transcript: 40, recent: 40 });
});
afterEach(() => { Object.assign(TIMEOUTS, saved); });

describe('pasting several links in the popup', () => {
  it('saves every video link in one go, in paste order, skipping duplicates and other text', async () => {
    const f = client();
    const text = `look https://www.youtube.com/watch?v=${YT1}&t=3 and https://youtu.be/${YT1} again\nhttps://www.tiktok.com/@made.up/video/${TT}?lang=en\nhttps://example.com/nothing\nhttps://www.youtube.com/shorts/${YT2}`;
    const r = await new Service(kv, db, () => f.c).saveUrls(text);
    expect(r.map((x) => x.url)).toEqual([`https://www.youtube.com/watch?v=${YT1}&t=3`, `https://www.tiktok.com/@made.up/video/${TT}?lang=en`, `https://www.youtube.com/shorts/${YT2}`]);
    expect(r.every((x) => x.outcome.ok && x.outcome.status === 'saved')).toBe(true);
    const sent = f.rpc.mock.calls.filter((c) => c[0] === 'save_video').map((c) => (c[1] as any).p.platform_id);
    expect(sent).toEqual([YT1, TT, YT2]);
    expect(await counts(db)).toMatchObject({ pending: 0, failed: 0 });
  });

  it('offline: all stay in the outbox as "saved offline", quickly', async () => {
    const f = client({ rpc: () => never() });
    const t0 = Date.now();
    const r = await new Service(kv, db, () => f.c).saveUrls([`https://www.youtube.com/watch?v=${YT1}`, `https://www.youtube.com/watch?v=${YT2}`]);
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(r.map((x) => x.outcome)).toMatchObject([{ ok: true, status: 'queued' }, { ok: true, status: 'queued' }]);
    expect(await counts(db)).toMatchObject({ pending: 2, failed: 0 });
  });

  it('a link the server refuses is reported, the others are saved', async () => {
    const f = client({ rpc: async (_fn, a) => a.p.platform_id === YT2 ? { data: null, error: { code: '23514', message: 'made-up check failed' } } : { data: 'video-ok', error: null } });
    const r = await new Service(kv, db, () => f.c).saveUrls(`https://www.youtube.com/watch?v=${YT1} https://www.youtube.com/watch?v=${YT2}`);
    expect(r[0]!.outcome).toMatchObject({ ok: true, status: 'saved', videoId: 'video-ok' });
    expect(r[1]!.outcome).toEqual({ ok: false, error: 'The library refused this save: made-up check failed' });
  });

  it('view-only library: nothing is queued', async () => {
    const f = client({ libs: [{ role: 'viewer', libraries: { id: LIB, name: 'Made Up Library' } }] });
    const r = await new Service(kv, db, () => f.c).saveUrls(`https://www.youtube.com/watch?v=${YT1}`);
    expect(r[0]!.outcome).toEqual({ ok: false, error: 'You can view this library but not save to it' });
    expect(await counts(db)).toMatchObject({ pending: 0, failed: 0 });
  });

  it('no video links: empty answer', async () => {
    expect(await new Service(kv, db, () => client().c).saveUrls('hello https://example.com')).toEqual([]);
  });

  it('share links go through quick-save', async () => {
    const f = client();
    const fetcher = vi.fn(async (_url: unknown, _init?: unknown) => new Response(JSON.stringify({ status: 'saved', video_id: 'video-short', library_id: LIB, library_name: 'Made Up Library' }), { status: 200 }));
    const r = await new Service(kv, db, () => f.c, undefined, undefined, fetcher as unknown as typeof fetch).saveUrls('https://vm.tiktok.com/ZMmadeup1/');
    expect(r).toEqual([{ url: 'https://vm.tiktok.com/ZMmadeup1/', outcome: expect.objectContaining({ ok: true, status: 'saved', videoId: 'video-short' }) }]);
    expect(String(fetcher.mock.calls[0]![0])).toContain('/functions/v1/quick-save');
  });

  it('goes through the background message too', async () => {
    const f = client();
    const r = await new Service(kv, db, () => f.c).handle({ type: 'save-urls', text: `https://www.youtube.com/watch?v=${YT1}` }) as unknown[];
    expect(r).toHaveLength(1);
  });
});

describe('recent saves in the popup', () => {
  const now = new Date('2026-12-27T10:00:00Z').toISOString();
  it('outbox first (waiting / refused), then the newest from the library, saved by me', async () => {
    await enqueue(db, { client_id: '22222222-2222-4222-8222-222222222222', library_id: LIB, platform: 'tiktok', platform_id: TT, format: 'short', url: `https://www.tiktok.com/@made.up/video/${TT}` });
    await db.queue.update('22222222-2222-4222-8222-222222222222', { last_error: 'Couldn\'t reach the library' });
    const f = client({ videos: () => ({ data: [{ id: 'video-9', platform: 'youtube', url: `https://www.youtube.com/watch?v=${YT1}`, title: 'Made-up saved video', caption: null, created_at: now, libraries: { name: 'Made Up Library' } }], error: null }) });
    const r = await new Service(kv, db, () => f.c).recent();
    expect(r).toMatchObject([
      { key: '22222222-2222-4222-8222-222222222222', platform: 'tiktok', status: 'waiting', detail: 'Couldn\'t reach the library', title: null },
      { key: 'video-9', videoId: 'video-9', status: 'saved', title: 'Made-up saved video', libraryName: 'Made Up Library', at: now },
    ]);
    const q = f.calls.find((c) => c.table === 'videos')!;
    expect(q.ops).toContainEqual(['eq', ['saved_by', 'user-1']]);
    expect(q.ops).toContainEqual(['limit', [7]]);
  });

  it('library unreachable: the outbox alone, within the time limit', async () => {
    const f = client({ videos: () => never() });
    const t0 = Date.now();
    expect(await new Service(kv, db, () => f.c).recent()).toEqual([]);
    expect(Date.now() - t0).toBeLessThan(1000);
  });

  it('a refused save can be removed from the outbox; a waiting one cannot', async () => {
    const s = new Service(kv, db, () => client().c);
    await enqueue(db, { client_id: '33333333-3333-4333-8333-333333333333', library_id: LIB, platform: 'youtube', platform_id: YT1, format: 'long', url: `https://www.youtube.com/watch?v=${YT1}` });
    await s.dismissQueued('33333333-3333-4333-8333-333333333333');
    expect(await counts(db)).toMatchObject({ pending: 1, failed: 0 });
    await db.queue.update('33333333-3333-4333-8333-333333333333', { status: 'failed' });
    await s.handle({ type: 'dismiss-queued', client_id: '33333333-3333-4333-8333-333333333333' });
    expect(await counts(db)).toMatchObject({ pending: 0, failed: 0 });
  });
});

describe('popup words', () => {
  it('ago', () => {
    const t = Date.parse('2026-12-27T10:00:00Z');
    expect(ago('2026-12-27T09:59:30Z', t)).toBe('just now');
    expect(ago('2026-12-27T09:55:00Z', t)).toBe('5m');
    expect(ago('2026-12-27T07:00:00Z', t)).toBe('3h');
    expect(ago('2026-12-25T10:00:00Z', t)).toBe('2d');
    expect(ago('not a date', t)).toBe('just now');
  });
  it('pasteSummary', () => {
    const s = pasteSummary([
      { url: 'a', outcome: { ok: true, status: 'saved', libraryName: 'Made Up', videoId: '1', libraryId: 'l', canEdit: true } },
      { url: 'b', outcome: { ok: true, status: 'saved', libraryName: 'Made Up', videoId: '2', libraryId: 'l', canEdit: true, existed: true } },
      { url: 'c', outcome: { ok: true, status: 'queued', libraryName: 'Made Up' } },
      { url: 'd', outcome: { ok: false, error: 'nope' } },
    ]);
    expect(s).toMatchObject({ saved: 1, already: 1, queued: 1, libraryName: 'Made Up' });
    expect(s.failed.map((f) => f.url)).toEqual(['d']);
  });
});
