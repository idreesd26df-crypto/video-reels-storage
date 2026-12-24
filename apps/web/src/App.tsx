import { useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { forgetWebConfig, loadWebConfig, saveWebConfig, sb } from './client';
import { applyFilters, bestStats, emptyFilters, formatCount, tagKey, type Filters, type VideoRow } from './model';

interface Library { id: string; name: string; role: 'owner' | 'editor' | 'viewer' }

export function App() {
  const [connected, setConnected] = useState(!!loadWebConfig());
  const [session, setSession] = useState<Session | null | undefined>(undefined);

  useEffect(() => {
    if (!connected) return;
    sb().auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = sb().auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, [connected]);

  if (!connected) return <Connect onDone={() => setConnected(true)} />;
  if (session === undefined) return <main className="center">Loading…</main>;
  if (!session) return <Auth />;
  return <Home userId={session.user.id} email={session.user.email ?? ''} />;
}

function Connect({ onDone }: { onDone: () => void }) {
  const [url, setUrl] = useState(''); const [key, setKey] = useState(''); const [error, setError] = useState('');
  return (
    <main className="narrow">
      <h1>Connect your library</h1>
      <p className="muted">Use the project URL and public key from your Supabase project (Settings, API). They are stored only in this browser.</p>
      <form onSubmit={(e) => { e.preventDefault(); const err = saveWebConfig({ supabaseUrl: url, anonKey: key }); if (err) setError(err); else onDone(); }}>
        <label>Project URL<input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://abcd1234.supabase.co" required /></label>
        <label>Public (anon) key<input value={key} onChange={(e) => setKey(e.target.value)} required /></label>
        {error && <p role="alert" className="error">{error}</p>}
        <button type="submit">Connect</button>
      </form>
    </main>
  );
}

function Auth() {
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [name, setName] = useState('');
  const [msg, setMsg] = useState(''); const [error, setError] = useState('');
  return (
    <main className="narrow">
      <h1>{mode === 'in' ? 'Sign in' : 'Create account'}</h1>
      <form onSubmit={async (e) => {
        e.preventDefault(); setError(''); setMsg('');
        if (mode === 'in') {
          const { error } = await sb().auth.signInWithPassword({ email: email.trim(), password });
          if (error) setError(error.message);
        } else {
          const { data, error } = await sb().auth.signUp({ email: email.trim(), password, options: { data: { display_name: name.trim() } } });
          if (error) setError(error.message); else if (!data.session) setMsg('Check your email to confirm, then sign in.');
        }
      }}>
        {mode === 'up' && <label>Your name<input value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} /></label>}
        <label>Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" /></label>
        <label>Password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8}
          autoComplete={mode === 'in' ? 'current-password' : 'new-password'} /></label>
        {error && <p role="alert" className="error">{error}</p>}
        {msg && <p role="status">{msg}</p>}
        <button type="submit">{mode === 'in' ? 'Sign in' : 'Create account'}</button>
      </form>
      <button className="link" onClick={() => setMode(mode === 'in' ? 'up' : 'in')}>
        {mode === 'in' ? 'New here? Create an account' : 'Have an account? Sign in'}
      </button>
      <button className="link" onClick={() => { forgetWebConfig(); location.reload(); }}>Use a different project</button>
    </main>
  );
}

function Home({ userId, email }: { userId: string; email: string }) {
  const [libs, setLibs] = useState<Library[] | null>(null);
  const [current, setCurrent] = useState<string>(() => localStorage.getItem('vl-web-library') ?? '');
  const [newName, setNewName] = useState('');
  const [error, setError] = useState('');

  const loadLibs = async () => {
    const { data, error } = await sb().from('library_members').select('role, libraries(id, name)').eq('user_id', userId);
    if (error) return setError(error.message);
    const list = (data ?? []).flatMap((r: any) => (r.libraries ? [{ id: r.libraries.id, name: r.libraries.name, role: r.role }] : []));
    setLibs(list);
    if (!list.some((l) => l.id === current) && list[0]) setCurrent(list[0].id);
  };
  useEffect(() => { void loadLibs(); }, []);
  useEffect(() => { if (current) localStorage.setItem('vl-web-library', current); }, [current]);

  return (
    <div className="app">
      <header className="top">
        <strong>Video Library</strong>
        {libs && libs.length > 0 && (
          <label className="inline">Library
            <select value={current} onChange={(e) => setCurrent(e.target.value)}>
              {libs.map((l) => <option key={l.id} value={l.id}>{l.name}{l.role === 'viewer' ? ' (view only)' : ''}</option>)}
            </select>
          </label>
        )}
        <span className="muted">{email}</span>
        <button className="link" onClick={() => sb().auth.signOut()}>Sign out</button>
      </header>
      {error && <p role="alert" className="error">{error}</p>}
      {libs?.length === 0 && (
        <main className="narrow">
          <h1>Create your first library</h1>
          <form onSubmit={async (e) => {
            e.preventDefault();
            const id = crypto.randomUUID();
            const { error } = await sb().from('libraries').insert({ id, name: newName.trim(), owner_id: userId });
            if (error) return setError(error.message);
            setCurrent(id); void loadLibs();
          }}>
            <label>Library name<input value={newName} onChange={(e) => setNewName(e.target.value)} required maxLength={80} /></label>
            <button type="submit">Create</button>
          </form>
        </main>
      )}
      {current && <LibraryView key={current} libraryId={current} />}
    </div>
  );
}

const SELECT = 'id, platform, platform_id, format, url, title, caption, notes, thumbnail_url, published_at, created_at, folder_id, ' +
  'accounts(handle, display_name), profiles(display_name), video_stats(views, likes, comments, taken_at), video_tags(added_by, tags(kind, name))';

function LibraryView({ libraryId }: { libraryId: string }) {
  const [rows, setRows] = useState<VideoRow[] | null>(null);
  const [folders, setFolders] = useState<{ id: string; name: string }[]>([]);
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const [error, setError] = useState('');

  const load = async () => {
    const [v, f] = await Promise.all([
      sb().from('videos').select(SELECT).eq('library_id', libraryId).order('created_at', { ascending: false }).limit(1000),
      sb().from('folders').select('id, name').eq('library_id', libraryId).order('name'),
    ]);
    if (v.error) return setError(v.error.message);
    setRows((v.data ?? []) as unknown as VideoRow[]);
    setFolders(f.data ?? []);
  };

  useEffect(() => {
    void load();
    // Refresh when anyone in the library saves or changes a video.
    const ch = sb().channel(`lib-${libraryId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'videos', filter: `library_id=eq.${libraryId}` }, () => void load())
      .subscribe();
    return () => { void sb().removeChannel(ch); };
  }, [libraryId]);

  const tags = useMemo(() => {
    const m = new Map<string, { kind: string; name: string }>();
    rows?.forEach((r) => r.video_tags.forEach((t) => t.tags && m.set(tagKey(t.tags), t.tags)));
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [rows]);

  const shown = useMemo(() => (rows ? applyFilters(rows, filters) : []), [rows, filters]);
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => setFilters({ ...filters, [k]: v });

  return (
    <main>
      <section className="filters" aria-label="Filters">
        <input type="search" placeholder="Search captions, creators, tags" value={filters.search} onChange={(e) => set('search', e.target.value)} aria-label="Search" />
        <select value={filters.platform} onChange={(e) => set('platform', e.target.value as Filters['platform'])} aria-label="Platform">
          <option value="">All platforms</option><option value="youtube">YouTube</option><option value="tiktok">TikTok</option><option value="instagram">Instagram</option>
        </select>
        <select value={filters.format} onChange={(e) => set('format', e.target.value as Filters['format'])} aria-label="Format">
          <option value="">Short and long</option><option value="short">Short</option><option value="long">Long</option>
        </select>
        <select value={filters.tag} onChange={(e) => set('tag', e.target.value)} aria-label="Tag">
          <option value="">All tags</option>
          {tags.map(([k, t]) => <option key={k} value={k}>{t.kind}: {t.name}</option>)}
        </select>
        {folders.length > 0 && (
          <select value={filters.folder} onChange={(e) => set('folder', e.target.value)} aria-label="Folder">
            <option value="">All folders</option>{folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        )}
        <select value={filters.sort} onChange={(e) => set('sort', e.target.value as Filters['sort'])} aria-label="Sort">
          <option value="newest">Newest saves</option><option value="views">Most views</option><option value="likes">Most likes</option>
        </select>
      </section>
      {error && <p role="alert" className="error">{error}</p>}
      {rows === null ? <p>Loading…</p> : shown.length === 0 ? (
        <p className="muted">{rows.length === 0 ? 'No saves yet. Use the extension\'s Save button on a video.' : 'Nothing matches these filters.'}</p>
      ) : (
        <>
          <p className="muted">{shown.length} of {rows.length} videos</p>
          <ul className="grid">{shown.map((v) => <VideoCard key={v.id} v={v} />)}</ul>
        </>
      )}
    </main>
  );
}

function VideoCard({ v }: { v: VideoRow }) {
  const s = bestStats(v);
  const who = v.accounts?.display_name ?? (v.accounts?.handle ? `@${v.accounts.handle}` : null);
  return (
    <li className="card">
      <a href={v.url} target="_blank" rel="noreferrer noopener" className="thumb" aria-label={`Open on ${v.platform}`}>
        {v.thumbnail_url ? <img src={v.thumbnail_url} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <span>{v.platform}</span>}
        <span className="badge">{v.platform}{v.format === 'short' ? ' · short' : ''}</span>
      </a>
      <div className="body">
        <p className="title">{v.title ?? v.caption ?? v.platform_id}</p>
        {who && <p className="muted">{who}</p>}
        <p className="stats">{formatCount(s.views)} views · {formatCount(s.likes)} likes</p>
        {v.video_tags.length > 0 && (
          <p className="tags">{v.video_tags.map((t) => t.tags && <span key={tagKey(t.tags)} className={t.added_by === 'ai' ? 'tag ai' : 'tag'}>{t.tags.name}</span>)}</p>
        )}
        {v.notes && <p className="notes">{v.notes}</p>}
        <p className="muted small">Saved {new Date(v.created_at).toLocaleDateString()}{v.profiles ? ` by ${v.profiles.display_name}` : ''}</p>
      </div>
    </li>
  );
}
