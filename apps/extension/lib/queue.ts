import Dexie, { type Table } from 'dexie';
import type { SavePayload } from '@vl/core';

export interface QueueItem {
  client_id: string;
  payload: SavePayload;
  created_at: number;
  attempts: number;
  status: 'pending' | 'failed';
  last_error?: string;
  /** The member who made the save: it is only ever sent with their login (kept when another account signs in). */
  owner?: string;
  /** Their email, so the popup can say whose saves are waiting. */
  owner_email?: string | null;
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

export async function enqueue(db: QueueDB, payload: SavePayload, owner?: { id: string; email: string | null }): Promise<void> {
  await db.queue.put({ client_id: payload.client_id, payload, created_at: Date.now(), attempts: 0, status: 'pending', owner: owner?.id, owner_email: owner?.email });
}

/** True when the save is this member's to send (saves from before 0.8.2 carry no owner and count as theirs). */
export const ownedBy = (item: QueueItem, owner: string | undefined) => owner === undefined || !item.owner || item.owner === owner;

/** Gives saves with no owner (made before 0.8.2) to this member, so a later account never sends them. */
export async function claimUnowned(db: QueueDB, owner: { id: string; email: string | null }): Promise<number> {
  return db.queue.filter((i) => !i.owner).modify({ owner: owner.id, owner_email: owner.email });
}

export interface FlushResult { sent: { client_id: string; video_id: string }[]; failed: number; waiting: number }

/**
 * Sends pending saves oldest first. Stops at the first network-type error (try again later);
 * marks server refusals as failed so they don't block the rest.
 */
export async function flush(db: QueueDB, send: Sender, owner?: string): Promise<FlushResult> {
  const result: FlushResult = { sent: [], failed: 0, waiting: 0 };
  // Only the signed-in member's saves: another account's wait until that account signs in again
  const items = (await db.queue.where('status').equals('pending').sortBy('created_at')).filter((i) => ownedBy(i, owner));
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

/** pending and failed: this member's saves; held: saves waiting for another account to sign in. */
export async function counts(db: QueueDB, owner?: string | null) {
  const all = await db.queue.toArray();
  const mine = owner === null ? [] : all.filter((i) => ownedBy(i, owner));
  return {
    pending: mine.filter((i) => i.status === 'pending').length,
    failed: mine.filter((i) => i.status === 'failed').length,
    held: all.length - mine.length,
  };
}
