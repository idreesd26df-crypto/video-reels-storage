// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { createOutbox, outboxCounts, type OutboxDeps } from '../src/lib/outbox';
import { AuthError, OfflineError, RefusedError, TransientError, type SaveRequest, type SaveResult } from '../src/lib/phone';
import { describeBox, outboxLine } from '../src/pages/Save';

vi.mock('../src/lib/client', () => ({ loadWebConfig: () => null, sb: () => { throw new Error('no client in tests'); } }));

function memory() { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m }; }
const ok = (r: SaveRequest, status: 'saved' | 'exists' = 'saved'): SaveResult => ({ status, video_id: `v-${r.client_id}`, library_id: 'lib-1', library_name: 'Made Up Library', message: status === 'saved' ? 'Saved to the Inbox in Made Up Library' : 'Already in Made Up Library, saved by Sam Demo', saved_by_name: status === 'exists' ? 'Sam Demo' : null });

/** An outbox on a fake clock: timers fire only when the test moves time forward. */
function setup(send: OutboxDeps['send'], extra: Partial<OutboxDeps> = {}) {
  let t = 1_000_000; let n = 0;
  const timers: { at: number; fn: () => void; id: number }[] = [];
  const storage = memory();
  const box = createOutbox({
    send, storage, now: () => t, uuid: () => `id-${++n}`,
    setTimer: (fn, ms) => { const id = ++n; timers.push({ at: t + ms, fn, id }); return id; },
    clearTimer: (id) => { const i = timers.findIndex((x) => x.id === id); if (i >= 0) timers.splice(i, 1); },
    ...extra,
  });
  const advance = async (ms: number) => {
    t += ms;
    for (const due of timers.filter((x) => x.at <= t)) { timers.splice(timers.indexOf(due), 1); due.fn(); }
    await box.idle();
  };
  return { box, storage, advance, now: () => t };
}
const entry = (link: string) => ({ link, req: { text: link, library_id: 'lib-1' } });

describe('outbox: Save is instant and nothing is lost', () => {
  it('shows a new save as sending at once, then saved, without waiting on the caller', async () => {
    let release!: () => void;
    const send = vi.fn((r: SaveRequest) => new Promise<SaveResult>((res) => { release = () => res(ok(r)); }));
    const { box } = setup(send);
    const [id] = box.add([entry('https://youtu.be/abcdefghijk')]);
    expect(box.items()[0]).toMatchObject({ id, status: 'sending', req: { client_id: id } });
    expect(send).toHaveBeenCalledTimes(1);
    release(); await box.idle();
    expect(box.items()[0]).toMatchObject({ status: 'saved', result: { video_id: `v-${id}` } });
  });
  it('saves many pasted links, at most 3 at a time', async () => {
    let live = 0; let peak = 0;
    const send = vi.fn(async (r: SaveRequest) => { live++; peak = Math.max(peak, live); await new Promise((res) => setTimeout(res, 5)); live--; return ok(r); });
    const { box } = setup(send);
    box.add(Array.from({ length: 8 }, (_, i) => entry(`https://youtu.be/abcdefghij${i}`)));
    await box.idle();
    expect(send).toHaveBeenCalledTimes(8);
    expect(peak).toBeLessThanOrEqual(3);
    expect(outboxCounts(box.items())).toEqual({ pending: 0, failed: 0 });
  });
  it('keeps a save that hit a timeout or no connection and retries it with growing gaps', async () => {
    let calls = 0;
    const send = vi.fn(async (r: SaveRequest) => { calls++; if (calls <= 2) throw calls === 1 ? new OfflineError('No connection') : new TransientError('The library took too long to answer'); return ok(r); });
    const { box, advance } = setup(send);
    box.add([entry('https://youtu.be/abcdefghijk')]);
    await box.idle();
    expect(box.items()[0]).toMatchObject({ status: 'waiting', attempts: 1, error: 'No connection' });
    await advance(999); expect(calls).toBe(1);       // first retry after 1 s
    await advance(1);   expect(calls).toBe(2);
    expect(box.items()[0]).toMatchObject({ status: 'waiting', attempts: 2 });
    await advance(1999); expect(calls).toBe(2);      // then after 2 s
    await advance(1);   expect(calls).toBe(3);
    expect(box.items()[0]!.status).toBe('saved');
  });
  it('shows a server refusal on the item with its reason; Retry sends it again, Remove drops it', async () => {
    let refuse = true;
    const send = vi.fn(async (r: SaveRequest) => { if (refuse) throw new RefusedError('No TikTok, Instagram or YouTube video link found', 400); return ok(r); });
    const { box } = setup(send);
    const [id] = box.add([entry('https://example.com/nope')]);
    await box.idle();
    expect(box.items()[0]).toMatchObject({ status: 'failed', error: 'No TikTok, Instagram or YouTube video link found' });
    expect(outboxLine(box.items()[0]!)).toEqual({ tone: 'err', text: 'No TikTok, Instagram or YouTube video link found' });
    refuse = false; box.retry(id!); await box.idle();
    expect(box.items()[0]!.status).toBe('saved');
    box.remove(id!);
    expect(box.items()).toHaveLength(0);
  });
  it('retries a login refusal a few times (it may be renewing), then shows it', async () => {
    const send = vi.fn(async () => { throw new AuthError('Sign in again to send this save'); });
    const { box, advance } = setup(send);
    box.add([entry('https://youtu.be/abcdefghijk')]);
    await box.idle();
    expect(box.items()[0]!.status).toBe('waiting');
    await advance(1000); await advance(2000);
    expect(send).toHaveBeenCalledTimes(3);
    expect(box.items()[0]!.status).toBe('failed');
  });
  it('a login refusal after a long time offline still gets its own tries', async () => {
    let calls = 0;
    const send = vi.fn(async () => { calls++; throw calls <= 4 ? new OfflineError('No connection') : new AuthError('Sign in again to send this save'); });
    const { box, advance } = setup(send);
    box.add([entry('https://youtu.be/abcdefghijk')]);
    await box.idle();
    for (const ms of [1000, 2000, 4000, 8000]) await advance(ms);
    expect(calls).toBe(5);
    expect(box.items()[0]!.status).toBe('waiting');
  });
  it('says who saved it first when the video is already in the library', async () => {
    const { box } = setup(async (r) => ok(r, 'exists'));
    box.add([entry('https://youtu.be/abcdefghijk')]);
    await box.idle();
    expect(outboxLine(box.items()[0]!)).toEqual({ tone: 'info', text: 'Already in Made Up Library, saved by Sam Demo' });
  });
  it('survives a reload: a save that was being sent when the tab closed goes out again once its lease runs out', async () => {
    const storage = memory();
    const hang = vi.fn(() => new Promise<SaveResult>(() => {}));
    const first = setup(hang, { storage });
    first.box.add([entry('https://youtu.be/abcdefghijk')]);
    // "Reload": a new outbox on the same storage, 30 s later
    const send = vi.fn(async (r: SaveRequest) => ok(r));
    const second = setup(send, { storage, now: () => first.now() + 30_000 });
    second.box.pump(); await second.box.idle();
    expect(send).toHaveBeenCalledTimes(1);
    expect(second.box.items()[0]!.status).toBe('saved');
  });
  it('another tab does not send an item this tab is already sending', async () => {
    const storage = memory();
    const a = setup(vi.fn(() => new Promise<SaveResult>(() => {})), { storage });
    a.box.add([entry('https://youtu.be/abcdefghijk')]);
    const sendB = vi.fn(async (r: SaveRequest) => ok(r));
    const b = setup(sendB, { storage, now: () => a.now() + 1000 });
    b.box.pump(); await b.box.idle();
    expect(sendB).not.toHaveBeenCalled();
  });
  it('"back online" sends waiting saves straight away', async () => {
    let online = false;
    const send = vi.fn(async (r: SaveRequest) => { if (!online) throw new OfflineError('No connection'); return ok(r); });
    const { box } = setup(send);
    box.add([entry('https://youtu.be/abcdefghijk')]);
    await box.idle();
    online = true; box.retryAllNow(); await box.idle();
    expect(box.items()[0]!.status).toBe('saved');
  });
  it('keeps only the last 40 finished saves', async () => {
    const { box } = setup(async (r) => ok(r));
    for (let i = 0; i < 45; i++) box.add([entry(`https://youtu.be/abcdefgh${String(i).padStart(3, '0')}`)]);
    await box.idle();
    expect(box.items()).toHaveLength(40);
    box.clearDone();
    expect(box.items()).toHaveLength(0);
  });
});

describe('the Save box', () => {
  it('finds every video link in a pasted block, without duplicates', () => {
    const r = describeBox('https://youtu.be/abcdefghijk\nhttps://www.youtube.com/watch?v=abcdefghijk&si=x https://vm.tiktok.com/ZMmadeup1/\nwww.instagram.com/reel/Cmadeup123/');
    expect(r.links).toEqual(['https://youtu.be/abcdefghijk', 'https://vm.tiktok.com/ZMmadeup1/', 'https://www.instagram.com/reel/Cmadeup123/']);
    expect(r.label).toBe('3 video links');
  });
  it('labels a single link by kind, and refuses text with no video link', () => {
    expect(describeBox('look https://youtube.com/shorts/abcdefghijk').label).toBe('YouTube Short');
    expect(describeBox('hello there')).toMatchObject({ links: [], label: null });
  });
});
