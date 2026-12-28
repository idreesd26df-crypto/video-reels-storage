// The outbox: every save goes here first, so pressing Save is instant and nothing is lost.
// A sender in the background sends each item at once, retries with growing gaps when the network or the server
// is slow, and keeps the outcome so the Save screen can show "Sending… / Saved / Already in library / Failed".
// Kept in localStorage; several open tabs share it (an item being sent is leased to one tab).
import { backoffMs } from '@vl/core';
import { AuthError, RefusedError, type SaveRequest, type SaveResult } from './phone';

export type OutboxStatus = 'sending' | 'waiting' | 'saved' | 'exists' | 'failed';
export interface OutboxItem {
  id: string;
  req: SaveRequest;
  /** The link as pasted, shown in the list. */
  link: string;
  status: OutboxStatus;
  attempts: number;
  /** Login refusals in a row (a renewing login gets a few tries before the item shows as failed). */
  authFails?: number;
  createdAt: number;
  updatedAt: number;
  /** When a waiting item is tried again. */
  nextAt: number;
  /** A tab is sending it until then (so two tabs never send the same item at once). */
  leaseUntil?: number;
  error?: string;
  result?: Pick<SaveResult, 'video_id' | 'library_id' | 'library_name' | 'message' | 'saved_by_name'>;
  /** The account that made the save: it is only sent with that account's login (kept while another one is signed in). */
  owner?: string;
  /** Milliseconds from pressing Save to the library's answer (set when it is saved). */
  tookMs?: number;
}

export interface OutboxDeps {
  send: (req: SaveRequest) => Promise<SaveResult>;
  storage: Pick<Storage, 'getItem' | 'setItem'>;
  now?: () => number;
  uuid?: () => string;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (t: unknown) => void;
  concurrency?: number;
  key?: string;
  /** The signed-in account's id (null when signed out: nothing is sent). Left out, every save is sent (tests). */
  owner?: () => string | null;
  /** Told how long each save took from the press to the answer, and which way it went (development builds log it). */
  timing?: (t: { ms: number; route: string; link: string; status: string }) => void;
}

export const OUTBOX_KEY = 'vl-outbox';
/** Longest a send can take (sign-in check + request) plus room; a lease older than this belongs to a closed tab. */
const LEASE_MS = 25_000;
/** Login refusals are retried this many times (the login may be renewing) before the item shows as failed. */
const AUTH_TRIES = 3;
const KEEP_DONE = 40;
const KEEP_DONE_MS = 3 * 86400_000;
const MAX_PENDING = 300;

export const isPending = (i: OutboxItem) => i.status === 'sending' || i.status === 'waiting';
export const isDone = (i: OutboxItem) => i.status === 'saved' || i.status === 'exists';
/** Saves this account may see and send: its own, and ones from before 0.8.2 that carry no owner. */
export const ownedBy = (i: OutboxItem, owner: string | null | undefined) => owner === undefined || (owner !== null && (!i.owner || i.owner === owner));
/** The outbox as one account sees it. */
export const visibleTo = (items: OutboxItem[], owner: string | null | undefined) => items.filter((i) => ownedBy(i, owner));

export interface Outbox {
  items(): OutboxItem[];
  add(entries: { link: string; req: Omit<SaveRequest, 'client_id'> & { client_id?: string } }[]): string[];
  retry(id: string): void;
  retryAllNow(): void;
  remove(id: string): void;
  clearDone(): void;
  pump(): void;
  subscribe(fn: () => void): () => void;
  /** Call when another tab changed the outbox. */
  changed(): void;
  /** Resolves when nothing is being sent by this tab (tests). */
  idle(): Promise<void>;
  /**
   * Signing out: this account's finished saves are cleared, and the ones still waiting are kept, marked as its own, so
   * they are sent only when it signs in again (never with the next account's login). Answers how many wait.
   */
  signOut(owner: string): number;
}

export function createOutbox(deps: OutboxDeps): Outbox {
  const now = deps.now ?? Date.now;
  const uuid = deps.uuid ?? (() => crypto.randomUUID());
  const setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((t) => clearTimeout(t as ReturnType<typeof setTimeout>));
  const concurrency = deps.concurrency ?? 3;
  const key = deps.key ?? OUTBOX_KEY;
  const listeners = new Set<() => void>();
  const inFlight = new Map<string, Promise<void>>();
  let timer: unknown = null;
  let cache: OutboxItem[] | null = null;

  function read(): OutboxItem[] {
    try { const v = JSON.parse(deps.storage.getItem(key) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
  }
  function prune(list: OutboxItem[]): OutboxItem[] {
    const t = now();
    const done = list.filter((i) => isDone(i)).sort((a, b) => b.updatedAt - a.updatedAt).filter((i, n) => n < KEEP_DONE && t - i.updatedAt < KEEP_DONE_MS);
    const keepDone = new Set(done.map((i) => i.id));
    return list.filter((i) => !isDone(i) || keepDone.has(i.id));
  }
  function mutate(fn: (list: OutboxItem[]) => void) {
    const list = read();
    fn(list);
    const next = prune(list);
    try { deps.storage.setItem(key, JSON.stringify(next)); } catch { /* storage full: keep going in memory */ }
    cache = next;
    listeners.forEach((l) => l());
  }

  function schedule() {
    if (timer != null) { clearTimer(timer); timer = null; }
    const t = now();
    let next = Infinity;
    for (const i of read()) {
      if (inFlight.has(i.id)) continue;
      if (!ownedBy(i, deps.owner?.())) continue;
      if (i.status === 'waiting') next = Math.min(next, i.nextAt);
      else if (i.status === 'sending') next = Math.min(next, i.leaseUntil ?? 0);
    }
    if (next === Infinity) return;
    timer = setTimer(() => { timer = null; pump(); }, Math.max(0, Math.min(next - t, 300_000)));
  }

  function settle(id: string, fn: (i: OutboxItem) => void) {
    mutate((list) => { const i = list.find((x) => x.id === id); if (i) { fn(i); i.updatedAt = now(); i.leaseUntil = undefined; } });
  }

  async function sendOne(item: OutboxItem) {
    try {
      const r = await deps.send(item.req);
      const ms = Math.max(0, now() - item.createdAt);
      settle(item.id, (i) => {
        // Already answered "saved" (by another tab, or an earlier send whose answer arrived late): an "exists" for the
        // same video now is this very save seen again, so it stays "saved"
        if (i.status === 'saved' && i.result?.video_id === r.video_id && r.status === 'exists') return;
        i.status = r.status === 'exists' ? 'exists' : 'saved'; i.error = undefined; i.attempts += 1; i.authFails = 0; i.tookMs = ms;
        i.result = { video_id: r.video_id, library_id: r.library_id, library_name: r.library_name, message: r.message, saved_by_name: r.saved_by_name ?? null };
      });
      try { deps.timing?.({ ms, route: r.route ?? 'quick-save', link: item.link, status: r.status }); } catch { /* logging never breaks a save */ }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      settle(item.id, (i) => {
        i.attempts += 1; i.error = msg;
        i.authFails = e instanceof AuthError ? (i.authFails ?? 0) + 1 : 0;
        if (e instanceof RefusedError || i.authFails >= AUTH_TRIES) i.status = 'failed';
        else { i.status = 'waiting'; i.nextAt = now() + backoffMs(i.attempts); }
      });
    }
  }

  function pump() {
    const t = now();
    const claimed: OutboxItem[] = [];
    const me = deps.owner?.();
    if (me === null) { schedule(); return; } // signed out: everything waits
    mutate((list) => {
      for (const i of list) {
        if (inFlight.size + claimed.length >= concurrency) break;
        if (inFlight.has(i.id) || !ownedBy(i, me)) continue;
        const due = (i.status === 'waiting' && i.nextAt <= t) || (i.status === 'sending' && (i.leaseUntil ?? 0) <= t);
        if (!due) continue;
        i.status = 'sending'; i.leaseUntil = t + LEASE_MS; i.updatedAt = t;
        if (me && !i.owner) i.owner = me; // a save from before 0.8.2 belongs to whoever sends it first
        claimed.push({ ...i });
      }
    });
    launch(claimed);
  }

  function launch(claimed: OutboxItem[]) {
    for (const i of claimed) {
      const p = sendOne(i).finally(() => { inFlight.delete(i.id); pump(); });
      inFlight.set(i.id, p);
    }
    schedule();
  }

  return {
    items: () => (cache ??= read()),
    add(entries) {
      const t = now(); const ids: string[] = [];
      const claimed: OutboxItem[] = [];
      const me = deps.owner?.();
      mutate((list) => {
        const room = Math.max(0, MAX_PENDING - list.filter(isPending).length);
        for (const e of entries.slice(0, room)) {
          const id = e.req.client_id ?? uuid();
          if (list.some((i) => i.id === id)) continue;
          ids.push(id);
          const owner = me ?? undefined;
          // Leased to this tab in the same write that adds it (0.8.4): another open tab never sees it as due, so the
          // same save is never sent from two tabs at once (the second send used to answer "Already in"). Saves over the
          // limit of sends at once wait, due now, for whichever tab is free first.
          const sendNow = me !== null && inFlight.size + claimed.length < concurrency;
          const item: OutboxItem = { id, link: e.link, req: { ...e.req, client_id: id }, status: sendNow ? 'sending' : 'waiting', attempts: 0, createdAt: t, updatedAt: t, nextAt: t,
            ...(sendNow ? { leaseUntil: t + LEASE_MS } : {}), ...(owner ? { owner } : {}) };
          list.push(item);
          if (sendNow) claimed.push({ ...item });
        }
      });
      launch(claimed);
      return ids;
    },
    retry(id) {
      mutate((list) => {
        const i = list.find((x) => x.id === id);
        if (!i || (i.status !== 'failed' && i.status !== 'waiting')) return;
        // A retry by hand starts the count again (so a login refusal gets its tries again)
        if (i.status === 'failed') { i.attempts = 0; i.authFails = 0; }
        i.status = 'waiting'; i.nextAt = 0; i.error = undefined;
      });
      pump();
    },
    retryAllNow() {
      mutate((list) => list.forEach((i) => { if (i.status === 'waiting') i.nextAt = 0; }));
      pump();
    },
    remove(id) { mutate((list) => { const n = list.findIndex((x) => x.id === id && !inFlight.has(x.id)); if (n >= 0) list.splice(n, 1); }); },
    clearDone() { mutate((list) => { for (let n = list.length - 1; n >= 0; n--) if (isDone(list[n]!)) list.splice(n, 1); }); },
    pump,
    subscribe(fn) { listeners.add(fn); return () => { listeners.delete(fn); }; },
    changed() { cache = null; listeners.forEach((l) => l()); schedule(); },
    async idle() { while (inFlight.size) await Promise.all([...inFlight.values()]); },
    signOut(owner) {
      let waiting = 0;
      mutate((list) => {
        for (let n = list.length - 1; n >= 0; n--) {
          const i = list[n]!;
          if (!ownedBy(i, owner)) continue;
          if (isDone(i)) { list.splice(n, 1); continue; }
          i.owner = owner; waiting++;
        }
      });
      if (timer != null) { clearTimer(timer); timer = null; }
      return waiting;
    },
  };
}

export function outboxCounts(items: OutboxItem[]) {
  return { pending: items.filter(isPending).length, failed: items.filter((i) => i.status === 'failed').length };
}
