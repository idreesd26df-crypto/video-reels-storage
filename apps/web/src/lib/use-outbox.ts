// The app's one outbox, wired to the browser: sends on start, when the connection comes back, when the app
// comes to the front, and when another tab adds something.
import { useSyncExternalStore } from 'react';
import { useMemo } from 'react';
import { createOutbox, OUTBOX_KEY, visibleTo, type Outbox } from './outbox';
import { saveLink, storedUser, takeLegacyQueue } from './phone';

let box: Outbox | null = null;
export function outbox(): Outbox {
  // Saves go out only with the login of the account that made them (another account may sign in on this browser)
  box ??= createOutbox({
    send: (r) => saveLink(r), storage: localStorage, owner: () => storedUser()?.id ?? null,
    // Development builds only: how long each save took from the press to the answer
    timing: import.meta.env.DEV ? (t) => console.debug(`[save] ${t.route} ${t.status} in ${t.ms} ms (press → answer): ${t.link}`) : undefined,
  });
  return box;
}

/** Starts the background sender; returns a function that stops listening. */
export function startOutbox(): () => void {
  const b = outbox();
  // Saves queued offline by older versions move into the outbox
  const legacy = takeLegacyQueue();
  if (legacy.length) b.add(legacy.map((r) => ({ link: r.url ?? r.text ?? '', req: r })));
  const kick = () => b.retryAllNow();
  const vis = () => { if (document.visibilityState === 'visible') b.pump(); };
  const storage = (e: StorageEvent) => { if (e.key === OUTBOX_KEY) b.changed(); };
  window.addEventListener('online', kick);
  document.addEventListener('visibilitychange', vis);
  window.addEventListener('storage', storage);
  b.pump();
  return () => { window.removeEventListener('online', kick); document.removeEventListener('visibilitychange', vis); window.removeEventListener('storage', storage); };
}

export function useOutbox() {
  const b = outbox();
  const all = useSyncExternalStore(b.subscribe, b.items, b.items);
  // Only this account's saves are listed; another account's wait unseen until it signs in again
  const me = storedUser()?.id ?? null;
  const items = useMemo(() => visibleTo(all, me), [all, me]);
  return { items, box: b };
}
