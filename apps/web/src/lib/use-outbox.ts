// The app's one outbox, wired to the browser: sends on start, when the connection comes back, when the app
// comes to the front, and when another tab adds something.
import { useSyncExternalStore } from 'react';
import { createOutbox, OUTBOX_KEY, type Outbox } from './outbox';
import { saveLink, takeLegacyQueue } from './phone';

let box: Outbox | null = null;
export function outbox(): Outbox {
  box ??= createOutbox({ send: (r) => saveLink(r), storage: localStorage });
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
  const items = useSyncExternalStore(b.subscribe, b.items, b.items);
  return { items, box: b };
}
