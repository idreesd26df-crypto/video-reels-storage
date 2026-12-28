import { useCallback, useEffect, useRef, useState } from 'react';
import { sb } from './client';

/** Least time between two reloads when the app comes back to the front. */
export const FOCUS_RELOAD_MS = 10_000;

/**
 * Loads data and reloads it when any of the given tables change in this library. `loaded` tells "still loading" apart
 * from an answer of null. Live lists also load again when the app comes back to the front: live updates can stop
 * while a tab sits in the background, and a video saved from the extension meanwhile should show without a reload.
 */
export function useLive<T>(load: () => Promise<T>, tables: string[], libraryId: string | null, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const loadRef = useRef(load);
  loadRef.current = load;
  // Only the newest request may set the data: an older, slower one (the previous video, before a live update) is dropped
  const seq = useRef(0);
  const lastAt = useRef(0);
  const reload = useCallback(async () => {
    const n = ++seq.current;
    lastAt.current = Date.now();
    try { const v = await loadRef.current(); if (n === seq.current) { setData(v); setError(''); setLoaded(true); } }
    catch (e) { if (n === seq.current) { setError((e as Error).message); setLoaded(true); } }
  }, []);
  useEffect(() => {
    setLoaded(false);
    void reload();
    if (!libraryId || tables.length === 0) return;
    let timer: number | undefined;
    const tag = Math.random().toString(36).slice(2);
    // One channel per table, so a table the server can't stream doesn't stop the others
    const channels = tables.map((t) => sb().channel(`live-${t}-${libraryId}-${tag}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: t, filter: `library_id=eq.${libraryId}` }, () => {
        clearTimeout(timer); timer = window.setTimeout(() => void reload(), 250);
      }).subscribe());
    const back = () => {
      if (document.visibilityState === 'hidden' || Date.now() - lastAt.current < FOCUS_RELOAD_MS) return;
      void reload();
    };
    window.addEventListener('focus', back);
    document.addEventListener('visibilitychange', back);
    return () => {
      clearTimeout(timer); channels.forEach((ch) => void sb().removeChannel(ch));
      window.removeEventListener('focus', back); document.removeEventListener('visibilitychange', back);
    };
  }, [libraryId, ...deps]);
  return { data, error, loaded, reload, setData };
}

/** Unwraps a Supabase result; callers state the row shape with `as Promise<Row[]>`. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function must(p: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<any> {
  const { data, error } = await p;
  if (error) throw new Error(error.message);
  return data;
}
