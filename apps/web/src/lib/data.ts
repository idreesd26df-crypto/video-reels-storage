import { useCallback, useEffect, useRef, useState } from 'react';
import { sb } from './client';

/** Loads data and reloads it when any of the given tables change in this library. */
export function useLive<T>(load: () => Promise<T>, tables: string[], libraryId: string | null, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const loadRef = useRef(load);
  loadRef.current = load;
  // Only the newest request may set the data: an older, slower one (the previous video, before a live update) is dropped
  const seq = useRef(0);
  const reload = useCallback(async () => {
    const n = ++seq.current;
    try { const v = await loadRef.current(); if (n === seq.current) { setData(v); setError(''); } }
    catch (e) { if (n === seq.current) setError((e as Error).message); }
  }, []);
  useEffect(() => {
    void reload();
    if (!libraryId || tables.length === 0) return;
    let timer: number | undefined;
    const tag = Math.random().toString(36).slice(2);
    // One channel per table, so a table the server can't stream doesn't stop the others
    const channels = tables.map((t) => sb().channel(`live-${t}-${libraryId}-${tag}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: t, filter: `library_id=eq.${libraryId}` }, () => {
        clearTimeout(timer); timer = window.setTimeout(() => void reload(), 250);
      }).subscribe());
    return () => { clearTimeout(timer); channels.forEach((ch) => void sb().removeChannel(ch)); };
  }, [libraryId, ...deps]);
  return { data, error, reload, setData };
}

/** Unwraps a Supabase result; callers state the row shape with `as Promise<Row[]>`. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function must(p: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<any> {
  const { data, error } = await p;
  if (error) throw new Error(error.message);
  return data;
}
