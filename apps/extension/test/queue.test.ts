import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach } from 'vitest';
import { QueueDB, enqueue, flush, counts, PermanentError } from '../lib/queue';
import type { SavePayload } from '@vl/core';

const p = (n: number): SavePayload => ({
  client_id: `00000000-0000-4000-8000-00000000000${n}`, library_id: '11111111-1111-4111-8111-111111111111',
  platform: 'tiktok', platform_id: String(n), format: 'short', url: `https://www.tiktok.com/@a/video/${n}`,
});

let db: QueueDB;
beforeEach(async () => { db = new QueueDB(`t-${Math.random()}`); await db.open(); });

describe('save queue', () => {
  it('sends in order and empties the queue', async () => {
    await enqueue(db, p(1)); await new Promise((r) => setTimeout(r, 2)); await enqueue(db, p(2));
    const order: string[] = [];
    const r = await flush(db, async (x) => { order.push(x.platform_id); return `vid-${x.platform_id}`; });
    expect(order).toEqual(['1', '2']);
    expect(r.sent.map((s) => s.video_id)).toEqual(['vid-1', 'vid-2']);
    expect(await counts(db)).toMatchObject({ pending: 0, failed: 0 });
  });

  it('keeps everything when offline and sends later', async () => {
    await enqueue(db, p(1)); await enqueue(db, p(2));
    const r = await flush(db, async () => { throw new TypeError('Failed to fetch'); });
    expect(r.sent).toHaveLength(0);
    expect(r.waiting).toBe(2);
    expect(await counts(db)).toMatchObject({ pending: 2, failed: 0 });
    const r2 = await flush(db, async (x) => `v${x.platform_id}`);
    expect(r2.sent).toHaveLength(2);
  });

  it('marks a refused save as failed and carries on', async () => {
    await enqueue(db, p(1)); await new Promise((r) => setTimeout(r, 2)); await enqueue(db, p(2));
    const r = await flush(db, async (x) => { if (x.platform_id === '1') throw new PermanentError('no permission'); return 'ok'; });
    expect(r.failed).toBe(1);
    expect(r.sent).toHaveLength(1);
    expect(await counts(db)).toMatchObject({ pending: 0, failed: 1 });
  });

  it('a retried save with the same ID stays one queued item', async () => {
    await enqueue(db, p(1)); await enqueue(db, p(1));
    expect(await counts(db)).toMatchObject({ pending: 1, failed: 0 });
  });
});
