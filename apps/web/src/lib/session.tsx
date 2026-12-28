import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { startLibrary } from './current-library';
import { friendlyError } from '@vl/core';
import { sb } from './client';
import type { Library } from './model';
import { canAdd, type Area } from './team';

interface Ctx {
  /** How this account signs in: "google" or "email" (0.8.4), shown next to the library saves go to. */
  provider?: string;
  userId: string;
  email: string;
  displayName: string;
  libraries: Library[] | null;
  /** Why the library list couldn't be read (offline, the server down); null while fine. */
  librariesError: string | null;
  library: Library | null;
  /** How many libraries this person is paused in: they don't show, and the app says why (0.13). */
  paused: number;
  setLibraryId: (id: string) => void;
  reloadLibraries: () => Promise<void>;
  reloadProfile: () => Promise<void>;
}

const SessionCtx = createContext<Ctx | null>(null);

/** The last library list this browser read for an account, so the app (and Save) open at once; the list is read again right away. */
export const LIBRARIES_CACHE = 'vl-libraries-cache';
export function cachedLibraries(userId: string, storage: Pick<Storage, 'getItem'> = localStorage): Library[] | null {
  try {
    const j = JSON.parse(storage.getItem(LIBRARIES_CACHE) ?? 'null');
    return j?.userId === userId && Array.isArray(j.list) && j.list.length && j.list.every((l: any) => typeof l?.id === 'string' && typeof l?.name === 'string' && typeof l?.role === 'string') ? j.list : null;
  } catch { return null; }
}
function cacheLibraries(userId: string, list: Library[]) {
  try { if (list.length) localStorage.setItem(LIBRARIES_CACHE, JSON.stringify({ userId, list })); else localStorage.removeItem(LIBRARIES_CACHE); } catch { /* storage full or blocked */ }
}
export const useSession = () => {
  const c = useContext(SessionCtx);
  if (!c) throw new Error('useSession outside provider');
  return c;
};

export function SessionProvider({ userId, email, provider, children }: { userId: string; email: string; provider?: string; children: ReactNode }) {
  const [libraries, setLibraries] = useState<Library[] | null>(() => cachedLibraries(userId));
  const [libraryId, setLibraryIdState] = useState(() => localStorage.getItem('vl-web-library') ?? '');
  const [displayName, setDisplayName] = useState('');
  const [paused, setPaused] = useState(0);
  const [librariesError, setLibrariesError] = useState<string | null>(null);
  /** The account's current library (profiles.default_library_id), shared with the extension and the phone; undefined until read. */
  const [account, setAccount] = useState<string | null | undefined>(undefined);
  const started = useRef(false);

  const reloadLibraries = useCallback(async () => {
    const { data, error } = await sb().from('library_members').select('role, areas, manager, paused, libraries(id, name, outlier_threshold)').eq('user_id', userId);
    if (error) throw new Error(error.message);
    setLibrariesError(null);
    const list = (data ?? []).flatMap((r: any) => (r.libraries ? [{ id: r.libraries.id, name: r.libraries.name, role: r.role, areas: r.areas ?? null, manager: !!r.manager, outlier_threshold: Number(r.libraries.outlier_threshold) }] : []))
      .sort((a: Library, b: Library) => a.name.localeCompare(b.name));
    setLibraries(list);
    setPaused((data ?? []).filter((r: any) => r.paused).length);
    cacheLibraries(userId, list);
    setLibraryIdState((cur) => (list.some((l: Library) => l.id === cur) ? cur : list[0]?.id ?? ''));
  }, [userId]);

  const reloadProfile = useCallback(async () => {
    const { data, error } = await sb().from('profiles').select('display_name, default_library_id').eq('id', userId).maybeSingle();
    setDisplayName(data?.display_name ?? email);
    setAccount(error ? null : (data?.default_library_id ?? null));
  }, [userId, email]);

  // A failed first read used to leave the app on a spinner for good: it now says why and offers Try again
  useEffect(() => {
    reloadLibraries().catch((e: unknown) => setLibrariesError(friendlyError(e)));
    reloadProfile().catch(() => undefined);
  }, [reloadLibraries, reloadProfile]);
  // Role changes, removals and new memberships show up without a reload
  useEffect(() => {
    const ch = sb().channel(`me-${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'library_members', filter: `user_id=eq.${userId}` }, () => { void reloadLibraries().catch(() => {}); })
      .subscribe();
    return () => { void sb().removeChannel(ch); };
  }, [userId, reloadLibraries]);
  useEffect(() => { if (libraryId) localStorage.setItem('vl-web-library', libraryId); }, [libraryId]);

  /** Keeps the account's current library in step, so the extension and the phone save where this app shows. */
  const remember = useCallback((id: string) => {
    setAccount(id);
    void Promise.resolve(sb().from('profiles').update({ default_library_id: id }).eq('id', userId)).catch(() => undefined);
  }, [userId]);
  // On start: open the account's current library (picked here or on another device); with none yet, make this one it
  useEffect(() => {
    if (started.current || !libraries || account === undefined) return;
    started.current = true;
    const id = startLibrary({ account, stored: libraryId, libraries });
    if (id && id !== libraryId) setLibraryIdState(id);
    if (id && id !== account && libraries.some((l) => l.id === id && l.role !== 'viewer')) remember(id);
  }, [libraries, account]);
  /** Switching library here switches it for the extension and the phone too. */
  const setLibraryId = useCallback((id: string) => {
    setLibraryIdState(id);
    if (id && id !== account && (libraries ?? []).some((l) => l.id === id && l.role !== 'viewer')) remember(id);
  }, [account, libraries, remember]);

  const library = libraries?.find((l) => l.id === libraryId) ?? null;
  return (
    <SessionCtx.Provider value={{ userId, email, provider, displayName, libraries, librariesError, library, paused, setLibraryId, reloadLibraries, reloadProfile }}>
      {children}
    </SessionCtx.Provider>
  );
}

/** May this person add and change things in this part of the library? */
export const canEdit = (l: Library | null, area: Area = 'library') => canAdd(l, area);
