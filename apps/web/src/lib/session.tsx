import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { sb } from './client';
import type { Library } from './model';

interface Ctx {
  userId: string;
  email: string;
  displayName: string;
  libraries: Library[] | null;
  library: Library | null;
  setLibraryId: (id: string) => void;
  reloadLibraries: () => Promise<void>;
  reloadProfile: () => Promise<void>;
}

const SessionCtx = createContext<Ctx | null>(null);
export const useSession = () => {
  const c = useContext(SessionCtx);
  if (!c) throw new Error('useSession outside provider');
  return c;
};

export function SessionProvider({ userId, email, children }: { userId: string; email: string; children: ReactNode }) {
  const [libraries, setLibraries] = useState<Library[] | null>(null);
  const [libraryId, setLibraryIdState] = useState(() => localStorage.getItem('vl-web-library') ?? '');
  const [displayName, setDisplayName] = useState('');

  const reloadLibraries = useCallback(async () => {
    const { data, error } = await sb().from('library_members').select('role, libraries(id, name, outlier_threshold)').eq('user_id', userId);
    if (error) throw new Error(error.message);
    const list = (data ?? []).flatMap((r: any) => (r.libraries ? [{ id: r.libraries.id, name: r.libraries.name, role: r.role, outlier_threshold: Number(r.libraries.outlier_threshold) }] : []))
      .sort((a: Library, b: Library) => a.name.localeCompare(b.name));
    setLibraries(list);
    setLibraryIdState((cur) => (list.some((l: Library) => l.id === cur) ? cur : list[0]?.id ?? ''));
  }, [userId]);

  const reloadProfile = useCallback(async () => {
    const { data } = await sb().from('profiles').select('display_name').eq('id', userId).maybeSingle();
    setDisplayName(data?.display_name ?? email);
  }, [userId, email]);

  useEffect(() => { void reloadLibraries(); void reloadProfile(); }, [reloadLibraries, reloadProfile]);
  // Role changes, removals and new memberships show up without a reload
  useEffect(() => {
    const ch = sb().channel(`me-${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'library_members', filter: `user_id=eq.${userId}` }, () => { void reloadLibraries().catch(() => {}); })
      .subscribe();
    return () => { void sb().removeChannel(ch); };
  }, [userId, reloadLibraries]);
  useEffect(() => { if (libraryId) localStorage.setItem('vl-web-library', libraryId); }, [libraryId]);

  const library = libraries?.find((l) => l.id === libraryId) ?? null;
  return (
    <SessionCtx.Provider value={{ userId, email, displayName, libraries, library, setLibraryId: setLibraryIdState, reloadLibraries, reloadProfile }}>
      {children}
    </SessionCtx.Provider>
  );
}

export const canEdit = (l: Library | null) => l?.role === 'owner' || l?.role === 'editor';
