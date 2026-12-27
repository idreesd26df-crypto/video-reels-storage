import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { Bell, CalendarDays, Clapperboard, KanbanSquare, LogOut, Settings as SettingsIcon, ShoppingBag, Users, Radar, Plus, Inbox, Activity, Upload, PlusCircle, Menu } from 'lucide-react';
import { BUILT_IN, connectBuiltIn, forgetWebConfig, googleEnabled, loadWebConfig, rememberInvite, saveWebConfig, sb, setManualConnect, takeRememberedInvite, wantsManualConnect } from './lib/client';
import { fetchBuiltInConfig, isBuiltInProject } from '@vl/core';
import { go, useRoute } from './lib/router';
import { SessionProvider, useSession } from './lib/session';
import { Field, GoogleMark, Logo, Notice, Spinner, ToastProvider, useToast, Avatar } from './ui/kit';
import { LibraryPage } from './pages/Library';
import { AccountsPage } from './pages/Accounts';
import { AlertsPage } from './pages/Alerts';
import { PipelinePage } from './pages/Pipeline';
import { CalendarPage } from './pages/Calendar';
import { ProductsPage } from './pages/Products';
import { MembersPage } from './pages/Members';
import { SettingsPage } from './pages/Settings';
import { useUnreadAlerts } from './pages/Alerts';
import { SavePage } from './pages/Save';
import { InboxPage } from './pages/Inbox';
import { StudyPage } from './pages/Study';
import { ActivityPage } from './pages/Activity';
import { ImportPage } from './pages/Import';
import { PhoneSetupPage } from './pages/PhoneSetup';
import { flushQueue, queued } from './lib/phone';
import type { InviteJoin } from './lib/invite-link';

export function App({ join = null }: { join?: InviteJoin | null }) {
  return <ToastProvider><Root join={join} /></ToastProvider>;
}

function Root({ join }: { join: InviteJoin | null }) {
  const [connected, setConnected] = useState(!!loadWebConfig());
  const [offer, setOffer] = useState(join);
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  // The manual form is for dev builds (no built-in library) and for someone who chose "Use a different library"
  const [manual, setManual] = useState(() => !BUILT_IN || wantsManualConnect());
  const [autoFailed, setAutoFailed] = useState(false);
  // An invite to a library other than the built-in one still asks before connecting
  const inviteElsewhere = offer?.kind === 'join' && !isBuiltInProject(offer.config, BUILT_IN);

  useEffect(() => {
    if (!connected) return;
    sb().auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = sb().auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, [connected]);

  // First start on this device: connect to the built-in library by itself, then go straight to sign-in
  useEffect(() => {
    if (connected || manual || inviteElsewhere || autoFailed) return;
    let live = true;
    void connectBuiltIn().then((ok) => {
      if (!live) return;
      // Couldn't reach the config server, but an invite link carried this same library: use that
      if (!ok && offer?.kind === 'join' && saveWebConfig(offer.config) === null) ok = true;
      if (ok) { setOffer(null); setConnected(true); } else setAutoFailed(true);
    });
    return () => { live = false; };
  }, [connected, manual, inviteElsewhere, autoFailed]);

  // Later starts use the saved connection with no network; a changed public key is picked up quietly
  useEffect(() => {
    const saved = loadWebConfig();
    if (!BUILT_IN || !saved || !isBuiltInProject(saved, BUILT_IN)) return;
    void fetchBuiltInConfig(BUILT_IN).then((c) => { if (c && c.anonKey !== saved.anonKey && saveWebConfig(c) === null) location.reload(); });
  }, []);

  if (!connected) {
    if (offer?.kind === 'join' && inviteElsewhere) return <JoinConfirm join={offer} onDone={() => setConnected(true)} onOther={() => { setManualConnect(true); setManual(true); setOffer(null); }} />;
    if (!manual && !autoFailed) return <AuthCard title="Connecting…" sub="Getting your library ready."><Spinner label="Connecting to the library" /></AuthCard>;
    return <Connect onDone={() => setConnected(true)} unreachable={!manual && autoFailed}
      onRetry={() => setAutoFailed(false)}
      onBuiltIn={BUILT_IN && manual ? () => { setManualConnect(false); setManual(false); setAutoFailed(false); } : undefined} />;
  }
  const notice = offer?.kind === 'switch' && <SwitchNotice join={offer} onDismiss={() => setOffer(null)} />;
  if (session === undefined) return <div className="auth-wrap"><Spinner /></div>;
  if (!session) return <>{notice}<Auth /></>;
  return (
    <SessionProvider userId={session.user.id} email={session.user.email ?? ''}>
      {notice}
      <Shell />
    </SessionProvider>
  );
}

/** An invite link that carries a library's connection, opened on a browser with none saved yet. */
function JoinConfirm({ join, onDone, onOther }: { join: InviteJoin; onDone: () => void; onOther: () => void }) {
  const [error, setError] = useState('');
  return (
    <AuthCard title="Join a shared library" sub="A friend sent you an invite link.">
      <p>Join a Video Library hosted at <strong className="mono-host">{join.host}</strong>?</p>
      {error && <Notice>{error}</Notice>}
      <div className="stack-sm">
        <button className="btn btn-primary btn-lg" onClick={() => { const err = saveWebConfig(join.config); if (err) setError(err); else onDone(); }}>Connect</button>
        <button className="btn btn-secondary btn-lg" onClick={onOther}>Use a different library</button>
      </div>
    </AuthCard>
  );
}

/** An invite link for another library than the one this browser uses. Nothing changes unless they switch. */
function SwitchNotice({ join, onDismiss }: { join: InviteJoin; onDismiss: () => void }) {
  async function switchLibrary() {
    await sb().auth.signOut().catch(() => {});
    const err = saveWebConfig(join.config);
    if (err) { alert(err); return; }
    history.replaceState(null, '', `${location.pathname}${location.search}#/invite/${join.code}`);
    location.reload();
  }
  return (
    <div className="invite-switch alert alert-info" role="status">
      <div className="grow">This invite is for another library, hosted at <strong className="mono-host">{join.host}</strong>. You're still in your current one.</div>
      <button className="btn btn-primary btn-sm" onClick={switchLibrary}>Switch library</button>
      <button className="btn btn-ghost btn-sm" onClick={onDismiss}>Dismiss</button>
    </div>
  );
}

function AuthCard({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <div className="auth-wrap">
      <div className="auth-card card">
        <div className="row"><Logo /><strong>Video Library</strong></div>
        <div className="stack-sm"><h1>{title}</h1>{sub && <p className="muted">{sub}</p>}</div>
        {children}
      </div>
    </div>
  );
}

function Connect({ onDone, unreachable = false, onRetry, onBuiltIn }: { onDone: () => void; unreachable?: boolean; onRetry?: () => void; onBuiltIn?: () => void }) {
  const [url, setUrl] = useState(''); const [key, setKey] = useState(''); const [error, setError] = useState('');
  return (
    <AuthCard title={unreachable ? "Couldn't connect" : 'Connect your library'} sub="Paste the Project URL and anon public key from your Supabase project (Project Settings, API). They stay in this browser.">
      {unreachable && (
        <div className="stack-sm">
          <Notice>The library couldn't be reached. Check your internet connection and try again, or connect to a library by hand below.</Notice>
          <button type="button" className="btn btn-primary btn-lg" onClick={onRetry}>Try again</button>
        </div>
      )}
      <form className="stack" onSubmit={(e) => { e.preventDefault(); const err = saveWebConfig({ supabaseUrl: url, anonKey: key }); if (err) setError(err); else onDone(); }}>
        <Field label="Project URL"><input className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://abcd1234.supabase.co" required /></Field>
        <Field label="Public (anon) key"><input className="input" value={key} onChange={(e) => setKey(e.target.value)} required /></Field>
        {error && <Notice>{error}</Notice>}
        <button className={`btn ${unreachable ? 'btn-secondary' : 'btn-primary'} btn-lg`} type="submit">Connect</button>
      </form>
      {onBuiltIn && <button type="button" className="link-btn small" onClick={onBuiltIn}>Use the built-in library</button>}
    </AuthCard>
  );
}

function Auth() {
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [name, setName] = useState('');
  const [msg, setMsg] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const inviting = location.hash.startsWith('#/invite/');
  const [google, setGoogle] = useState(false);
  useEffect(() => { void googleEnabled().then(setGoogle); }, []);
  // A Google sign-in that failed comes back with ?error_description=...
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const problem = q.get('error_description') ?? q.get('error');
    if (problem) { setError(`Google sign-in failed: ${problem.slice(0, 200)}`); history.replaceState(null, '', location.pathname + location.hash); }
  }, []);
  async function withGoogle() {
    setError(''); setBusy(true);
    // Read the address now, not at first render: the invite link may have been opened after this page
    if (location.hash.startsWith('#/invite/')) rememberInvite(location.hash.split('/')[2] ?? null);
    const { error } = await sb().auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${location.origin}${location.pathname}` } });
    if (error) { setError(error.message); setBusy(false); }
  }
  return (
    <AuthCard title={mode === 'in' ? 'Welcome back' : 'Create your account'} sub={inviting ? 'Sign in or create an account to join the shared library.' : 'Save and share competitor videos with your team.'}>
      {google && (
        <div className="stack">
          <button type="button" className="btn btn-secondary btn-lg btn-google" onClick={withGoogle} disabled={busy}><GoogleMark /> Continue with Google</button>
          <div className="or"><span>or use email</span></div>
        </div>
      )}
      <form className="stack" onSubmit={async (e) => {
        e.preventDefault(); setError(''); setMsg(''); setBusy(true);
        if (mode === 'in') {
          const { error } = await sb().auth.signInWithPassword({ email: email.trim(), password });
          if (error) setError(error.message);
        } else {
          const { data, error } = await sb().auth.signUp({ email: email.trim(), password, options: { data: { display_name: name.trim() } } });
          if (error) setError(error.message); else if (!data.session) setMsg('Check your email to confirm your account, then sign in.');
        }
        setBusy(false);
      }}>
        {mode === 'up' && <Field label="Your name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} autoComplete="name" /></Field>}
        <Field label="Email"><input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" /></Field>
        <Field label="Password" hint={mode === 'up' ? 'At least 8 characters' : undefined}>
          <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} autoComplete={mode === 'in' ? 'current-password' : 'new-password'} />
        </Field>
        {error && <Notice>{error}</Notice>}
        {msg && <Notice kind="success">{msg}</Notice>}
        <button className="btn btn-primary btn-lg" type="submit" disabled={busy}>{busy ? <span className="spinner" /> : mode === 'in' ? 'Sign in' : 'Create account'}</button>
      </form>
      <div className="row-between small">
        <button className="link-btn" onClick={() => setMode(mode === 'in' ? 'up' : 'in')}>{mode === 'in' ? 'New here? Create an account' : 'Have an account? Sign in'}</button>
        <button className="link-btn faint" onClick={() => { forgetWebConfig(); setManualConnect(true); location.reload(); }}>Use a different library</button>
      </div>
    </AuthCard>
  );
}

const NAV = [
  { path: 'inbox', label: 'Inbox', icon: Inbox },
  { path: 'library', label: 'Library', icon: Clapperboard },
  { path: 'accounts', label: 'Competitors', icon: Radar },
  { path: 'alerts', label: 'Alerts', icon: Bell },
  { path: 'pipeline', label: 'Pipeline', icon: KanbanSquare },
  { path: 'calendar', label: 'Calendar', icon: CalendarDays },
  { path: 'products', label: 'Products', icon: ShoppingBag },
  { path: 'activity', label: 'Activity', icon: Activity },
  { path: 'import', label: 'Import', icon: Upload },
  { path: 'members', label: 'Members', icon: Users },
  { path: 'settings', label: 'Settings', icon: SettingsIcon },
];

function Shell() {
  const { libraries, library, setLibraryId, displayName, email, reloadLibraries, userId } = useSession();
  const route = useRoute();
  const toast = useToast();
  const page = route[0] ?? 'library';
  const unread = useUnreadAlerts(library?.id ?? null, userId);

  // A video shared to the app before sign-in, and saves made with no connection
  const [shared] = useState(() => { const t = sessionStorage.getItem('vl-shared'); sessionStorage.removeItem('vl-shared'); return t ?? undefined; });
  useEffect(() => { if (shared) go('save'); }, []);
  useEffect(() => {
    const flush = () => { if (queued().length) void flushQueue().then((r) => { if (r.sent) toast(`${r.sent} save${r.sent > 1 ? 's' : ''} made offline went to the library`); r.failed.forEach((f) => toast(f, 'error')); }); };
    flush();
    window.addEventListener('online', flush);
    const vis = () => { if (document.visibilityState === 'visible') flush(); };
    document.addEventListener('visibilitychange', vis);
    return () => { window.removeEventListener('online', flush); document.removeEventListener('visibilitychange', vis); };
  }, []);

  // An invite link opened before a Google sign-in
  useEffect(() => { const code = takeRememberedInvite(); if (code && route[0] !== 'invite') go(`invite/${code}`); }, []);

  // Accept an invite link
  useEffect(() => {
    if (route[0] !== 'invite' || !route[1]) return;
    (async () => {
      const { data, error } = await sb().rpc('accept_invite', { invite_code: route[1] });
      if (error) toast(error.message.includes('invite not valid') ? 'This invite link has expired or was already used.' : error.message, 'error');
      else { await reloadLibraries(); setLibraryId(data as string); toast('You joined the library.'); }
      go('library');
    })();
  }, [route[0], route[1]]);

  if (libraries === null) return <div className="auth-wrap"><Spinner /></div>;
  if (page === 'study' && library) return <StudyPage key={library.id} folderId={route[1]} />;
  if (libraries.length === 0 && page !== 'settings') return <FirstLibrary />;

  return (
    <div className="shell">
      <nav className="sidebar" aria-label="Main">
        <div className="row brand"><Logo /><strong>Video Library</strong></div>
        <label className="field">
          <span className="label">Library</span>
          <select className="select" value={library?.id ?? ''} onChange={(e) => { if (e.target.value === '__new') go('settings/new'); else setLibraryId(e.target.value); }}>
            {libraries.map((l) => <option key={l.id} value={l.id}>{l.name}{l.role === 'viewer' ? ' · view only' : ''}</option>)}
            <option value="__new">+ New library</option>
          </select>
        </label>
        <ul className="nav">
          {NAV.map(({ path, label, icon: Icon }) => (
            <li key={path}>
              <a href={`#/${path}`} className={page === path ? 'active' : ''} aria-current={page === path ? 'page' : undefined}>
                <Icon aria-hidden /> <span className="grow">{label}</span>
                {path === 'alerts' && unread > 0 && <span className="count" aria-label={`${unread} unread`}>{unread}</span>}
              </a>
            </li>
          ))}
        </ul>
        <div className="sidebar-foot">
          <Avatar name={displayName} />
          <div className="grow"><div className="ellipsis small" style={{ fontWeight: 600 }}>{displayName}</div><div className="ellipsis faint small">{email}</div></div>
          <button className="btn btn-ghost btn-icon" onClick={() => sb().auth.signOut()} aria-label="Sign out" title="Sign out"><LogOut /></button>
        </div>
      </nav>
      <main className="content" id="main">
        {page === 'settings' && route[1] === 'new' ? <SettingsPage creating /> : !library ? <Spinner /> : (
          page === 'save' ? <SavePage key={library.id} shared={shared} autoPaste={route[1] === 'paste'} /> :
          page === 'inbox' ? <InboxPage key={library.id} /> :
          page === 'activity' ? <ActivityPage key={library.id} /> :
          page === 'import' ? <ImportPage key={library.id} /> :
          page === 'phone-setup' ? <PhoneSetupPage /> :
          page === 'library' || page === 'video' ? <LibraryPage key={library.id} openVideo={page === 'video' ? route[1] : undefined} /> :
          page === 'accounts' ? <AccountsPage key={library.id} /> :
          page === 'alerts' ? <AlertsPage key={library.id} /> :
          page === 'pipeline' ? <PipelinePage key={library.id} /> :
          page === 'calendar' ? <CalendarPage key={library.id} /> :
          page === 'products' ? <ProductsPage key={library.id} /> :
          page === 'members' ? <MembersPage key={library.id} /> :
          page === 'settings' ? <SettingsPage key={library.id} creating={route[1] === 'new'} /> :
          page === 'more' ? <MorePage /> :
          <LibraryPage key={library.id} />
        )}
      </main>
      <nav className="tabbar" aria-label="Phone">
        <a href="#/inbox" className={page === 'inbox' ? 'active' : ''}><Inbox aria-hidden /><span>Inbox</span></a>
        <a href="#/library" className={page === 'library' || page === 'video' ? 'active' : ''}><Clapperboard aria-hidden /><span>Library</span></a>
        <a href="#/save" className={`tab-save ${page === 'save' ? 'active' : ''}`} aria-label="Save a video"><PlusCircle aria-hidden /><span>Save</span></a>
        <a href="#/alerts" className={page === 'alerts' ? 'active' : ''}><Bell aria-hidden /><span>Alerts</span>{unread > 0 && <span className="count">{unread}</span>}</a>
        <a href="#/more" className={page === 'more' || (!['inbox', 'library', 'video', 'save', 'alerts'].includes(page)) ? 'active' : ''}><Menu aria-hidden /><span>More</span></a>
      </nav>
    </div>
  );
}

function MorePage() {
  const { displayName, email } = useSession();
  return (
    <div className="page page-narrow">
      <header className="page-head"><div><h1>More</h1><p className="muted">{displayName} · {email}</p></div></header>
      <ul className="more-list card">
        {NAV.filter((n) => !['inbox', 'library', 'alerts'].includes(n.path)).map(({ path, label, icon: Icon }) => (
          <li key={path}><a href={`#/${path}`}><Icon aria-hidden /> {label}</a></li>
        ))}
        <li><a href="#/study"><Clapperboard aria-hidden /> Study mode</a></li>
        <li><a href="#/phone-setup"><PlusCircle aria-hidden /> Save from your phone</a></li>
        <li><button className="link-btn danger-text" onClick={() => sb().auth.signOut()}><LogOut aria-hidden /> Sign out</button></li>
      </ul>
    </div>
  );
}

function FirstLibrary() {
  const { userId, reloadLibraries, setLibraryId } = useSession();
  const [name, setName] = useState(''); const [error, setError] = useState('');
  return (
    <AuthCard title="Create your first library" sub="A library is a shared swipe file. You can invite friends to it next.">
      <form className="stack" onSubmit={async (e) => {
        e.preventDefault();
        const id = crypto.randomUUID();
        const { error } = await sb().from('libraries').insert({ id, name: name.trim(), owner_id: userId });
        if (error) return setError(error.message);
        await reloadLibraries(); setLibraryId(id); go('library');
      }}>
        <Field label="Library name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} placeholder="e.g. Kitchen gadgets swipe file" /></Field>
        {error && <Notice>{error}</Notice>}
        <button className="btn btn-primary btn-lg" type="submit"><Plus /> Create library</button>
      </form>
      <button className="link-btn small faint" onClick={() => sb().auth.signOut()}>Sign out</button>
    </AuthCard>
  );
}
