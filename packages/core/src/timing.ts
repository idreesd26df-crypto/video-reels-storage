// Time limits and retry spacing shared by the web app and the extension, so no wait in a save can hang forever.

/** A wait that ran past its time limit. */
export class TimeoutError extends Error {
  constructor(message = 'Timed out') { super(message); this.name = 'TimeoutError'; }
}

/** Resolves like `p`, or rejects with TimeoutError after `ms`. The timer is always cleared. */
export function withTimeout<T>(p: PromiseLike<T>, ms: number, message?: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new TimeoutError(message ?? `Timed out after ${ms} ms`)), ms); });
  return Promise.race([Promise.resolve(p), limit]).finally(() => clearTimeout(timer));
}

/** Resolves like `p`, or with `fallback` after `ms` (for optional extras such as page details or captions). */
export function orFallback<T, F>(p: PromiseLike<T>, ms: number, fallback: F): Promise<T | F> {
  return withTimeout(p, ms).catch(() => fallback);
}

/** Wait before retry number `attempt` (1 = first retry): 1 s, 2 s, 4 s … up to `maxMs` (default 2 minutes). */
export function backoffMs(attempt: number, maxMs = 120_000): number {
  const n = Math.max(1, Math.floor(attempt));
  return Math.min(maxMs, 1000 * 2 ** Math.min(n - 1, 20));
}
