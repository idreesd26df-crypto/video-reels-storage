import Dexie, { type Table } from 'dexie';
import type { SavePayload } from '@vl/core';

export interface QueueItem {
  client_id: string;
  payload: SavePayload;
  created_at: number;
  attempts: number;
  status: 'pending' | 'failed';
  last_error?: string;
}

export class QueueDB extends Dexie {
  queue!: Table<QueueItem, string>;
  constructor(name = 'video-library') {
    super(name);
    this.version(1).stores({ queue: '&client_id, created_at, status' });
  }
}

/** A send error the server gave (bad data, no permission). Retrying won't help. */
export class PermanentError extends Error {}

export type Sender = (p: SavePayload) => Promise<string>;

export async function enqueue(db: QueueDB, payload: SavePayload): Promise<void> {
  await db.queue.put({ client_id: payload.client_id, payload, created_at: Date.now(), attempts: 0, status: 'pending' });
}

export interface FlushResult { sent: { client_id: string; video_id: string }[]; failed: number; waiting: number }

/**
 * Sends pending saves oldest first. Stops at the first network-type error (try again later);
 * marks server refusals as failed so they don't block the rest.
 */
export async function flush(db: QueueDB, send: Sender): Promise<FlushResult> {
  const result: FlushResult = { sent: [], failed: 0, waiting: 0 };
  const items = await db.queue.where('status').equals('pending').sortBy('created_at');
  for (let i = 0; i < items.length; i++) {
    const item = items[i]!;
    try {
      const video_id = await send(item.payload);
      await db.queue.delete(item.client_id);
      result.sent.push({ client_id: item.client_id, video_id });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (e instanceof PermanentError) {
        await db.queue.update(item.client_id, { status: 'failed', attempts: item.attempts + 1, last_error: msg });
        result.failed++;
        continue;
      }
      await db.queue.update(item.client_id, { attempts: item.attempts + 1, last_error: msg });
      result.waiting = items.length - i;
      break;
    }
  }
  return result;
}

export async function counts(db: QueueDB) {
  const [pending, failed] = await Promise.all([
    db.queue.where('status').equals('pending').count(),
    db.queue.where('status').equals('failed').count(),
  ]);
  return { pending, failed };
}
