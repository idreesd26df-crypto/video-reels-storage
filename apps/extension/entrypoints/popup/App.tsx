import { useCallback, useEffect, useState } from 'react';
import type { ReadResult, TagKind } from '@vl/core';
import type { Folder, Library, SaveOutcome, State, Tag } from '../../lib/messages';
import { ask, readActiveTab } from './api';
import { TagField } from './TagField';

export function App() {
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState('');
  const refresh = useCallback(() => ask<State>({ type: 'state' }).then(setState).catch((e) => setError(e.message)), []);
  useEffect(() => { void refresh(); }, [refresh]);

  if (!state) return <main>{error ? <p role="alert">{error}</p> : <p>Loading…</p>}</main>;
  if (!state.configured) return <Connect onDone={refresh} />;
  if (!state.signedIn) return <SignIn onDone={refresh} />;
  return <SaveScreen state={state} onChange={refresh} />;
}

function Connect({ onDone }: { onDone: () => void }) {
  const [url, setUrl] = useState(''); const [key, setKey] = useState(''); const [web, setWeb] = useState('');
  const [error, setError] = useState('');
  return (
    <main>
      <h1>Connect your library</h1>
      <p className="muted">Paste the project address and public key from your Supabase project (Settings, API). Friends use the same two values.</p>
      <form onSubmit={async (e) => {
        e.preventDefault(); setError('');
        try { await ask({ type: 'configure', config: { supabaseUrl: url, anonKey: key, webAppUrl: web || undefined } }); onDone(); }
        catch (err) { setError((err as Error).message); }
      }}>
        <label>Project URL<input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://abcd1234.supabase.co" required /></label>
        <label>Public (anon) key<input value={key} onChange={(e) => setKey(e.target.value)} required /></label>
        <label>Web app address (optional)<input value={web} onChange={(e) => setWeb(e.target.value)} placeholder="https://your-library.pages.dev" /></label>
        {error && <p role="alert" className="error">{error}</p>}
        <button type="submit">Connect</button>
      </form>
    </main>
  );
}

function SignIn({ onDone }: { onDone: () => void }) {
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [name, setName] = useState('');
  const [msg, setMsg] = useState(''); const [error, setError] = useState('');
  return (
    <main>
      <h1>{mode === 'in' ? 'Sign in' : 'Create account'}</h1>
      <form onSubmit={async (e) => {
        e.preventDefault(); setError(''); setMsg('');
        try {
          if (mode === 'in') { await ask({ type: 'sign-in', email, password }); onDone(); }
          else {
            const r = await ask<{ needsConfirmation: boolean }>({ type: 'sign-up', email, password, displayName: name });
            if (r.needsConfirmation) setMsg('Check your email to confirm, then sign in.'); else onDone();
          }
        } catch (err) { setError((err as Error).message); }
      }}>
        {mode === 'up' && <label>Your name<input value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} /></label>}
        <label>Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" /></label>
        <label>Password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8}
          autoComplete={mode === 'in' ? 'current-password' : 'new-password'} /></label>
        {error && <p role="alert" className="error">{error}</p>}
        {msg && <p role="status">{msg}</p>}
        <button type="submit">{mode === 'in' ? 'Sign in' : 'Create account'}</button>
      </form>
      <button type="button" className="link" onClick={() => setMode(mode === 'in' ? 'up' : 'in')}>
        {mode === 'in' ? 'New here? Create an account' : 'Have an account? Sign in'}
      </button>
    </main>
  );
}

const KINDS: { kind: TagKind; label: string }[] = [
  { kind: 'hook', label: 'Hook' }, { kind: 'format', label: 'Format' }, { kind: 'product', label: 'Product' },
];

function SaveScreen({ state, onChange }: { state: State; onChange: () => void }) {
  const [read, setRead] = useState<ReadResult | null | undefined>(undefined);
  const [libs, setLibs] = useState<Library[]>([]);
  const [libraryId, setLibraryId] = useState(state.defaultLibraryId ?? '');
  const [extras, setExtras] = useState<{ folders: Folder[]; tags: Tag[] }>({ folders: [], tags: [] });
  const [folderId, setFolderId] = useState('');
  const [tags, setTags] = useState<Record<TagKind, string[]>>({ hook: [], format: [], product: [], custom: [] });
  const [notes, setNotes] = useState('');
  const [newLib, setNewLib] = useState('');
  const [result, setResult] = useState<SaveOutcome | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void readActiveTab().then(setRead);
    ask<Library[]>({ type: 'libraries' }).then((l) => {
      setLibs(l);
      if (!libraryId && l[0]) setLibraryId(l.find((x) => x.role !== 'viewer')?.id ?? l[0].id);
    }).catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    if (!libraryId) return;
    void ask({ type: 'set-default-library', library_id: libraryId });
    ask<{ folders: Folder[]; tags: Tag[] }>({ type: 'library-extras', library_id: libraryId }).then(setExtras).catch(() => undefined);
  }, [libraryId]);

  const lib = libs.find((l) => l.id === libraryId);

  return (
    <main>
      <header className="row">
        <h1>Save video</h1>
        <button type="button" className="link" onClick={async () => { await ask({ type: 'sign-out' }); onChange(); }}>Sign out</button>
      </header>
      {state.queue.pending > 0 && <p className="muted">{state.queue.pending} saved offline, waiting to send.</p>}

      {libs.length === 0 ? (
        <form onSubmit={async (e) => {
          e.preventDefault();
          try { const l = await ask<Library>({ type: 'create-library', name: newLib }); setLibs([l]); setLibraryId(l.id); }
          catch (err) { setError((err as Error).message); }
        }}>
          <p>You don't have a library yet.</p>
          <label>Library name<input value={newLib} onChange={(e) => setNewLib(e.target.value)} required maxLength={80} /></label>
          <button type="submit">Create library</button>
        </form>
      ) : (
        <>
          {read === undefined && <p>Reading this page…</p>}
          {read === null && <p className="muted">Open a YouTube, Shorts, TikTok or Reels video to save it.</p>}
          {read && (
            <section className="card" aria-label="Video on this page">
              {read.thumbnail_url && <img src={read.thumbnail_url} alt="" />}
              <div>
                <strong>{read.title ?? read.caption?.slice(0, 80) ?? read.platform_id}</strong>
                <p className="muted">{read.platform} · {read.author_handle ?? 'creator not read'}</p>
                {read.stats && <p className="muted">{Object.entries(read.stats).map(([k, v]) => `${v.toLocaleString()} ${k}`).join(' · ')}</p>}
              </div>
            </section>
          )}
          <form onSubmit={async (e) => {
            e.preventDefault(); if (!read) return;
            setBusy(true); setResult(null);
            const tagList = (Object.keys(tags) as TagKind[]).flatMap((kind) => tags[kind].map((name) => ({ kind, name })));
            try { setResult(await ask<SaveOutcome>({ type: 'save', request: { read, library_id: libraryId, folder_id: folderId || undefined, notes, tags: tagList } })); }
            catch (err) { setResult({ ok: false, error: (err as Error).message }); }
            setBusy(false);
          }}>
            <label>Library
              <select value={libraryId} onChange={(e) => setLibraryId(e.target.value)}>
                {libs.map((l) => <option key={l.id} value={l.id}>{l.name}{l.role === 'viewer' ? ' (view only)' : ''}</option>)}
              </select>
            </label>
            {extras.folders.length > 0 && (
              <label>Folder
                <select value={folderId} onChange={(e) => setFolderId(e.target.value)}>
                  <option value="">No folder</option>
                  {extras.folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                </select>
              </label>
            )}
            {KINDS.map(({ kind, label }) => (
              <TagField key={kind} kind={kind} label={label} value={tags[kind]}
                suggestions={extras.tags.filter((t) => t.kind === kind).map((t) => t.name)}
                onChange={(v) => setTags({ ...tags, [kind]: v })} />
            ))}
            <label>Notes<textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={5000} /></label>
            <button type="submit" disabled={!read || busy || lib?.role === 'viewer'}>{busy ? 'Saving…' : 'Save'}</button>
          </form>
          {result && (result.ok
            ? <p role="status" className="ok">{result.status === 'saved' ? `Saved to ${result.libraryName}.` : 'Saved offline. It will send when you are back online.'}</p>
            : <p role="alert" className="error">{result.error}</p>)}
          {state.webAppUrl && <a href={state.webAppUrl} target="_blank" rel="noreferrer">Open library</a>}
        </>
      )}
      {error && <p role="alert" className="error">{error}</p>}
    </main>
  );
}
