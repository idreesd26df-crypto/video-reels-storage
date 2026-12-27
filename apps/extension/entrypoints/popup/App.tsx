import { useCallback, useEffect, useState } from 'react';
import { Bookmark, Bell, Settings, Sparkles, ExternalLink, CheckCircle2, AlertCircle, Flame, LogOut, Check } from 'lucide-react';
import { providersFrom, runBreakdown, type AiSettings, type Breakdown, type ReadResult, type TagKind } from '@vl/core';
import type { AlertItem, Folder, Library, SaveOutcome, State, Tag } from '../../lib/messages';
import { ask, readActiveTab, readTranscript } from './api';
import { TagField } from './TagField';

const fmt = (n: number | undefined) => n == null ? '—' : n >= 1e6 ? `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1).replace(/\.0$/, '')}K` : String(n);
const platformLabel = (p: string, short?: boolean) => (p === 'youtube' ? (short ? 'Shorts' : 'YouTube') : p === 'tiktok' ? 'TikTok' : 'Reels');
const glyph = (p: string) => (p === 'youtube' ? '▶' : p === 'tiktok' ? '♪' : '◎');

/** Thumbnail with a branded fallback when there is none or it fails to load. */
function Thumb({ src, platform }: { src: string | null | undefined; platform: string }) {
  const [failed, setFailed] = useState(false);
  return <div className={`preview-thumb ${platform}`}>{src && !failed ? <img src={src} alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)} /> : glyph(platform)}</div>;
}

export function App() {
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState('');
  const refresh = useCallback(() => ask<State>({ type: 'state' }).then(setState).catch((e) => setError(e.message)), []);
  useEffect(() => { void refresh(); }, [refresh]);
  if (!state) return <div className="auth">{error ? <Notice kind="error">{error}</Notice> : <span className="row muted"><span className="spinner" /> Loading…</span>}</div>;
  if (!state.configured) return <Connect state={state} onDone={refresh} />;
  if (!state.signedIn) return <SignIn onDone={refresh} />;
  return <Main state={state} onChange={refresh} />;
}

function Notice({ kind, children }: { kind: 'error' | 'success' | 'info' | 'warning'; children: React.ReactNode }) {
  const Icon = kind === 'success' ? CheckCircle2 : AlertCircle;
  return <div className={`alert alert-${kind}`} role={kind === 'error' ? 'alert' : 'status'}><Icon /><div>{children}</div></div>;
}
function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/>
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/>
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/>
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/>
    </svg>
  );
}
function Brand() { return <div className="row"><span className="logo"><Bookmark /></span><strong>Video Library</strong></div>; }

function Connect({ state, onDone }: { state: State; onDone: () => unknown }) {
  const [url, setUrl] = useState(''); const [key, setKey] = useState(''); const [web, setWeb] = useState(''); const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const retry = async () => { setBusy(true); await onDone(); setBusy(false); };
  return (
    <div className="auth">
      <Brand />
      <div className="stack-sm"><h1>{state.autoFailed ? "Couldn't connect" : 'Connect your library'}</h1><p className="muted small">Paste the Project URL and public key from your Supabase project (Project Settings, API). Friends use the same two values.</p></div>
      {state.autoFailed && <>
        <Notice kind="warning">The library couldn't be reached. Check your internet connection and try again, or connect to a library by hand below.</Notice>
        <button type="button" className="btn btn-primary btn-lg" onClick={retry} disabled={busy}>{busy ? <span className="spinner" /> : 'Try again'}</button>
      </>}
      <form className="stack" onSubmit={async (e) => {
        e.preventDefault(); setError('');
        try { await ask({ type: 'configure', config: { supabaseUrl: url, anonKey: key, webAppUrl: web || undefined } }); onDone(); } catch (err) { setError((err as Error).message); }
      }}>
        <label className="field"><span className="label">Project URL</span><input className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://abcd1234.supabase.co" required /></label>
        <label className="field"><span className="label">Public (anon) key</span><input className="input" value={key} onChange={(e) => setKey(e.target.value)} required /></label>
        <label className="field"><span className="label">Web app address (optional)</span><input className="input" value={web} onChange={(e) => setWeb(e.target.value)} placeholder="https://your-library.pages.dev" /></label>
        {error && <Notice kind="error">{error}</Notice>}
        <button className={`btn ${state.autoFailed ? 'btn-secondary' : 'btn-primary'} btn-lg`} type="submit">Connect</button>
      </form>
      {state.builtIn && state.manual && <button type="button" className="link-btn small" onClick={async () => { await ask({ type: 'use-built-in' }); onDone(); }}>Use the built-in library</button>}
    </div>
  );
}

function SignIn({ onDone }: { onDone: () => void }) {
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [name, setName] = useState('');
  const [msg, setMsg] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const [google, setGoogle] = useState(false);
  useEffect(() => { void ask<boolean>({ type: 'google-available' }).then(setGoogle).catch(() => setGoogle(false)); }, []);
  return (
    <div className="auth">
      <Brand />
      <div className="stack-sm"><h1>{mode === 'in' ? 'Welcome back' : 'Create your account'}</h1><p className="muted small">Use the same account as the web app.</p></div>
      {google && (
        <>
          <button type="button" className="btn btn-secondary btn-lg btn-google" disabled={busy} onClick={async () => {
            setError(''); setBusy(true);
            try { await ask({ type: 'sign-in-google' }); onDone(); } catch (err) { setError((err as Error).message); }
            setBusy(false);
          }}><GoogleMark /> Continue with Google</button>
          <div className="or"><span>or use email</span></div>
        </>
      )}
      <form className="stack" onSubmit={async (e) => {
        e.preventDefault(); setError(''); setMsg(''); setBusy(true);
        try {
          if (mode === 'in') { await ask({ type: 'sign-in', email, password }); onDone(); }
          else { const r = await ask<{ needsConfirmation: boolean }>({ type: 'sign-up', email, password, displayName: name }); if (r.needsConfirmation) setMsg('Check your email to confirm, then sign in.'); else onDone(); }
        } catch (err) { setError((err as Error).message); }
        setBusy(false);
      }}>
        {mode === 'up' && <label className="field"><span className="label">Your name</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} /></label>}
        <label className="field"><span className="label">Email</span><input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" /></label>
        <label className="field"><span className="label">Password</span><input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} autoComplete={mode === 'in' ? 'current-password' : 'new-password'} /></label>
        {error && <Notice kind="error">{error}</Notice>}
        {msg && <Notice kind="success">{msg}</Notice>}
        <button className="btn btn-primary btn-lg" type="submit" disabled={busy}>{busy ? <span className="spinner" /> : mode === 'in' ? 'Sign in' : 'Create account'}</button>
      </form>
      <button type="button" className="link-btn small" onClick={() => setMode(mode === 'in' ? 'up' : 'in')}>{mode === 'in' ? 'New here? Create an account' : 'Have an account? Sign in'}</button>
      <button type="button" className="link-btn small faint" onClick={async () => { await ask({ type: 'use-other-library' }); onDone(); }}>Use a different library</button>
    </div>
  );
}

type TabId = 'save' | 'alerts' | 'settings';
function Main({ state, onChange }: { state: State; onChange: () => void }) {
  const [tab, setTab] = useState<TabId>('save');
  const [alerts, setAlerts] = useState<AlertItem[] | null>(null);
  const loadAlerts = useCallback(() => ask<AlertItem[]>({ type: 'alerts' }).then(setAlerts).catch(() => setAlerts([])), []);
  useEffect(() => { void loadAlerts(); }, [loadAlerts]);
  const tabs: { id: TabId; label: string; icon: typeof Bell }[] = [{ id: 'save', label: 'Save', icon: Bookmark }, { id: 'alerts', label: 'Alerts', icon: Bell }, { id: 'settings', label: 'Settings', icon: Settings }];
  return (
    <div className="pop">
      <header className="pop-head">
        <span className="logo"><Bookmark /></span>
        <nav className="tabs" role="tablist" aria-label="Sections">
          {tabs.map(({ id, label, icon: Icon }) => (
            <button key={id} role="tab" className="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
              <Icon aria-hidden /> {label}{id === 'alerts' && !!alerts?.length && <span className="count">{alerts.length}</span>}
            </button>
          ))}
        </nav>
      </header>
      <div className="pop-body">
        {tab === 'save' && <SaveTab state={state} />}
        {tab === 'alerts' && <AlertsTab state={state} alerts={alerts} reload={loadAlerts} />}
        {tab === 'settings' && <SettingsTab state={state} onChange={onChange} />}
      </div>
    </div>
  );
}

const KINDS: { kind: TagKind; label: string }[] = [{ kind: 'hook', label: 'Hook' }, { kind: 'format', label: 'Format' }, { kind: 'product', label: 'Product' }];

function SaveTab({ state }: { state: State }) {
  const [read, setRead] = useState<ReadResult | null | undefined>(undefined);
  const [libs, setLibs] = useState<Library[] | null>(null);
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
      if (!l.some((x) => x.id === libraryId) && l[0]) setLibraryId(l.find((x) => x.role !== 'viewer')?.id ?? l[0].id);
    }).catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    if (!libraryId) return;
    void ask({ type: 'set-default-library', library_id: libraryId });
    ask<{ folders: Folder[]; tags: Tag[] }>({ type: 'library-extras', library_id: libraryId }).then(setExtras).catch(() => undefined);
  }, [libraryId]);

  const lib = libs?.find((l) => l.id === libraryId);
  if (libs === null) return error ? <Notice kind="error">{error}</Notice> : <span className="row muted"><span className="spinner" /> Loading…</span>;
  if (libs.length === 0) return (
    <form className="stack" onSubmit={async (e) => {
      e.preventDefault();
      try { const l = await ask<Library>({ type: 'create-library', name: newLib }); setLibs([l]); setLibraryId(l.id); } catch (err) { setError((err as Error).message); }
    }}>
      <div className="stack-sm"><h2>Create your first library</h2><p className="muted small">A library is one shared swipe file. Invite friends to it from the web app.</p></div>
      <label className="field"><span className="label">Library name</span><input className="input" value={newLib} onChange={(e) => setNewLib(e.target.value)} required maxLength={80} placeholder="TikTok Shop swipe file" /></label>
      <button className="btn btn-primary" type="submit">Create library</button>
      {error && <Notice kind="error">{error}</Notice>}
    </form>
  );
  if (result?.ok && result.status === 'saved') return <Saved result={result} state={state} onAnother={() => setResult(null)} />;

  return (
    <>
      {state.queue.pending > 0 && <Notice kind="info">{state.queue.pending} saved offline, waiting to send.</Notice>}
      {read === undefined && <div className="preview"><div className="preview-thumb skeleton" /><div className="grow stack-sm"><div className="skeleton" style={{ height: 14 }} /><div className="skeleton" style={{ height: 12, width: '60%' }} /></div></div>}
      {read === null && (
        <div className="empty" style={{ padding: '24px 12px' }}>
          <div className="empty-icon"><Bookmark /></div>
          <h3>No video on this page</h3>
          <p className="small">Open a YouTube video, a Short, a TikTok or a Reel, then open this again or press Alt+Shift+S.</p>
        </div>
      )}
      {read && (
        <section className="preview" aria-label="Video on this page">
          <Thumb src={read.thumbnail_url} platform={read.platform} />
          <div className="grow stack-sm" style={{ minWidth: 0 }}>
            <div className="row"><span className={`badge badge-${read.platform}`}>{platformLabel(read.platform, read.format === 'short')}</span>{read.author_handle && <span className="faint small ellipsis">@{read.author_handle.replace(/^@/, '')}</span>}</div>
            <p className="preview-title">{read.title ?? read.caption?.slice(0, 120) ?? read.platform_id}</p>
            {read.stats && <div className="stat-row"><span><strong>{fmt(read.stats.views)}</strong> views</span><span><strong>{fmt(read.stats.likes)}</strong> likes</span>{read.stats.comments != null && <span><strong>{fmt(read.stats.comments)}</strong> comments</span>}</div>}
          </div>
        </section>
      )}
      {read && (
        <form className="stack" onSubmit={async (e) => {
          e.preventDefault(); setBusy(true); setResult(null);
          const tagList = (Object.keys(tags) as TagKind[]).flatMap((kind) => tags[kind].map((name) => ({ kind, name })));
          const transcript = read.platform === 'youtube' ? await readTranscript() : undefined;
          try { setResult(await ask<SaveOutcome>({ type: 'save', request: { read, library_id: libraryId, folder_id: folderId || undefined, notes, tags: tagList, transcript } })); }
          catch (err) { setResult({ ok: false, error: (err as Error).message }); }
          setBusy(false);
        }}>
          <div className={extras.folders.length ? 'sel-2' : ''}>
            <label className="field"><span className="label">Library</span>
              <select className="select" value={libraryId} onChange={(e) => setLibraryId(e.target.value)}>
                {libs.map((l) => <option key={l.id} value={l.id}>{l.name}{l.role === 'viewer' ? ' (view only)' : ''}</option>)}
              </select>
            </label>
            {extras.folders.length > 0 && (
              <label className="field"><span className="label">Folder</span>
                <select className="select" value={folderId} onChange={(e) => setFolderId(e.target.value)}>
                  <option value="">No folder</option>{extras.folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                </select>
              </label>
            )}
          </div>
          {KINDS.map(({ kind, label }) => (
            <TagField key={kind} kind={kind} label={label} value={tags[kind]} suggestions={extras.tags.filter((t) => t.kind === kind).map((t) => t.name)} onChange={(v) => setTags({ ...tags, [kind]: v })} />
          ))}
          <label className="field"><span className="label">Notes</span><textarea className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} maxLength={5000} placeholder="What to copy, which product fits" /></label>
          {lib?.role === 'viewer' && <Notice kind="warning">You can view {lib.name} but not save to it.</Notice>}
          <button className="btn btn-primary btn-lg" type="submit" disabled={busy || lib?.role === 'viewer'}>{busy ? <><span className="spinner" /> Saving…</> : <><Bookmark /> Save to {lib?.name ?? 'library'}</>}</button>
          {result && (result.ok ? <Notice kind="info">Saved offline. It will send when you are back online.</Notice> : <Notice kind="error">{result.error}</Notice>)}
        </form>
      )}
    </>
  );
}

function Saved({ result, state, onAnother }: { result: Extract<SaveOutcome, { status: 'saved' }>; state: State; onAnother: () => void }) {
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<{ breakdown: Breakdown; provider: string } | null>(null);
  const [error, setError] = useState('');
  const [kept, setKept] = useState(false);
  const webLink = state.webAppUrl ? `${state.webAppUrl.replace(/\/$/, '')}/#/video/${result.videoId}` : null;

  async function run() {
    setBusy(true); setError('');
    try {
      const [input, settings] = await Promise.all([ask<Parameters<typeof runBreakdown>[1]>({ type: 'video-for-ai', video_id: result.videoId }), ask<AiSettings>({ type: 'get-ai' })]);
      const allowNano = typeof (globalThis as { LanguageModel?: unknown }).LanguageModel !== 'undefined';
      setDraft(await runBreakdown(providersFrom(settings, { allowNano }), input));
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  async function keep() {
    if (!draft) return;
    try { await ask({ type: 'save-breakdown', video_id: result.videoId, library_id: result.libraryId, breakdown: draft.breakdown, provider: draft.provider }); setKept(true); }
    catch (e) { setError((e as Error).message); }
  }

  return (
    <div className="stack">
      <div className="result"><div className="row"><CheckCircle2 color="var(--success)" size={20} /><strong>Saved to {result.libraryName}</strong></div>
        <div className="row wrap">
          {webLink && <a className="btn btn-secondary btn-sm" href={webLink} target="_blank" rel="noreferrer"><ExternalLink /> Open in library</a>}
          <button className="btn btn-ghost btn-sm" onClick={onAnother}>Back</button>
        </div>
      </div>
      {result.canEdit && !draft && (
        <section className="card card-pad stack-sm">
          <div className="row-between"><strong className="row"><Sparkles size={16} /> AI breakdown</strong>
            <button className="btn btn-secondary btn-sm" onClick={run} disabled={busy}>{busy ? <><span className="spinner" /> Thinking…</> : 'Break it down'}</button></div>
          <p className="muted small">Finds the hook, the structure and why it worked, using free AI (set it up in Settings).</p>
          {error && <Notice kind="error">{error}</Notice>}
        </section>
      )}
      {draft && (
        <section className="card card-pad stack-sm">
          <strong className="row"><Sparkles size={16} /> AI breakdown</strong>
          <dl className="bd">
            <dt>Hook</dt><dd>{draft.breakdown.hook}</dd>
            <dt>Structure</dt><dd><ol>{draft.breakdown.structure.map((s, i) => <li key={i}>{s}</li>)}</ol></dd>
            {draft.breakdown.cta && <><dt>Call to action</dt><dd>{draft.breakdown.cta}</dd></>}
            <dt>Why it worked</dt><dd>{draft.breakdown.why_it_worked}</dd>
          </dl>
          {draft.breakdown.suggested_tags.length > 0 && <div className="row wrap">{draft.breakdown.suggested_tags.map((t) => <span key={t.kind + t.name} className="chip chip-ai">{t.name}</span>)}</div>}
          {kept ? <Notice kind="success">Saved for everyone in {result.libraryName}.</Notice> : (
            <div className="row"><button className="btn btn-primary btn-sm" onClick={keep}><Check /> Save breakdown</button><button className="btn btn-ghost btn-sm" onClick={() => setDraft(null)}>Discard</button>
              <span className="faint small">{draft.provider === 'nano' ? 'Chrome built-in AI' : draft.provider === 'gemini' ? 'Gemini' : 'Ollama'}</span></div>
          )}
          {error && <Notice kind="error">{error}</Notice>}
        </section>
      )}
    </div>
  );
}

function AlertsTab({ state, alerts, reload }: { state: State; alerts: AlertItem[] | null; reload: () => void }) {
  if (alerts === null) return <span className="row muted"><span className="spinner" /> Loading…</span>;
  if (alerts.length === 0) return (
    <div className="empty" style={{ padding: '32px 12px' }}><div className="empty-icon"><Bell /></div><h3>No new outliers</h3>
      <p className="small">Track competitors in the web app. Posts far above a creator’s usual views show up here.</p></div>
  );
  const open = async (a: AlertItem) => {
    await ask({ type: 'mark-alerts-read', ids: [a.id] }).catch(() => undefined);
    const url = state.webAppUrl && a.video ? `${state.webAppUrl.replace(/\/$/, '')}/#/video/${a.video.id}` : a.video?.url;
    if (url && /^https?:\/\//.test(url)) await chrome.tabs.create({ url });
    reload();
  };
  return (
    <div className="stack-sm">
      <div className="row-between"><h2>{alerts.length} new {alerts.length === 1 ? 'outlier' : 'outliers'}</h2>
        <button className="btn btn-ghost btn-sm" onClick={async () => { await ask({ type: 'mark-alerts-read', ids: alerts.map((a) => a.id) }); reload(); }}><Check /> Mark all read</button></div>
      <ul className="alist">
        {alerts.map((a) => (
          <li key={a.id}><button className="aitem" onClick={() => open(a)}>
            <Thumb src={a.video?.thumbnail_url} platform={a.video?.platform ?? ''} />
            <div className="grow stack-xs" style={{ minWidth: 0 }}>
              <div className="row"><span className="badge badge-outlier"><Flame /> {a.ratio}x</span><span className="faint small ellipsis">{a.video?.handle ? `@${a.video.handle}` : a.libraryName}</span></div>
              <p className="small ellipsis" style={{ fontWeight: 600 }}>{a.video?.title ?? a.video?.caption ?? 'New post'}</p>
            </div>
          </button></li>
        ))}
      </ul>
    </div>
  );
}

function SettingsTab({ state, onChange }: { state: State; onChange: () => void }) {
  const [ai, setAi] = useState<AiSettings | null>(null);
  const [web, setWeb] = useState(state.webAppUrl ?? '');
  const [msg, setMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  useEffect(() => { void ask<AiSettings>({ type: 'get-ai' }).then(setAi); }, []);
  const label = { nano: 'Chrome built-in AI', gemini: 'Gemini (free key)', ollama: 'Ollama on this computer' } as const;
  const move = (i: number, d: number) => { if (!ai) return; const o = [...ai.order]; const j = i + d; if (j < 0 || j >= o.length) return; [o[i], o[j]] = [o[j]!, o[i]!]; setAi({ ...ai, order: o }); };
  async function save(e: React.FormEvent) {
    e.preventDefault(); setMsg(null);
    try {
      if (ai?.ollamaUrl?.trim()) {
        const origin = new URL(ai.ollamaUrl.trim()).origin + '/*';
        const ok = await chrome.permissions.request({ origins: [origin] });
        if (!ok) throw new Error('Allow access to Ollama on this computer to use it.');
      }
      if (ai) await ask({ type: 'set-ai', settings: ai });
      if (web !== (state.webAppUrl ?? '')) await ask({ type: 'set-web-app', url: web });
      setMsg({ kind: 'success', text: 'Settings saved on this computer.' }); onChange();
    } catch (err) { setMsg({ kind: 'error', text: (err as Error).message }); }
  }
  return (
    <form className="stack" onSubmit={save}>
      <div className="row-between"><div className="stack-xs"><span className="label">Signed in as</span><span className="small ellipsis">{state.email}</span></div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={async () => { await ask({ type: 'sign-out' }); onChange(); }}><LogOut /> Sign out</button></div>
      <hr className="divider" />
      <label className="field"><span className="label">Web app address</span><input className="input" value={web} onChange={(e) => setWeb(e.target.value)} placeholder="https://your-library.pages.dev" /><span className="hint">Used for Open in library links.</span></label>
      <hr className="divider" />
      <div className="stack-sm"><span className="label">AI breakdowns, tried in this order</span>
        {ai && <ol className="order">{ai.order.map((id, i) => (
          <li key={id}><span>{i + 1}. {label[id]}</span><span className="row-xs"><button type="button" className="btn btn-ghost btn-sm" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up">↑</button><button type="button" className="btn btn-ghost btn-sm" onClick={() => move(i, 1)} disabled={i === ai.order.length - 1} aria-label="Move down">↓</button></span></li>
        ))}</ol>}
      </div>
      {ai && <>
        <label className="field"><span className="label">Gemini API key (optional)</span><input className="input" type="password" value={ai.geminiKey ?? ''} onChange={(e) => setAi({ ...ai, geminiKey: e.target.value })} autoComplete="off" /><span className="hint">Free from Google AI Studio. Stays on this computer.</span></label>
        <div className="sel-2">
          <label className="field"><span className="label">Ollama address</span><input className="input" value={ai.ollamaUrl ?? ''} onChange={(e) => setAi({ ...ai, ollamaUrl: e.target.value })} placeholder="http://localhost:11434" /></label>
          <label className="field"><span className="label">Ollama model</span><input className="input" value={ai.ollamaModel ?? ''} onChange={(e) => setAi({ ...ai, ollamaModel: e.target.value })} placeholder="llama3.2" /></label>
        </div>
      </>}
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <div className="foot">
        <button type="button" className="link-btn small" style={{ color: 'var(--danger)' }} onClick={async () => { if (confirm('Disconnect this extension from your Supabase project?')) { await ask({ type: 'disconnect' }); onChange(); } }}>Disconnect</button>
        <button className="btn btn-primary" type="submit">Save settings</button>
      </div>
    </form>
  );
}
