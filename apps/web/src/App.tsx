import { lazy, Suspense, useEffect, useState, type ComponentType } from 'react';
import type { Session } from '@supabase/supabase-js';
import { savingLine } from '@vl/core';
import { Bell, CalendarDays, Clapperboard, KanbanSquare, Settings as SettingsIcon, ShoppingBag, Users, Radar, Plus, Inbox, Activity, Upload, PlusCircle, Menu, Trophy, AlertCircle, Quote, CalendarRange, ClipboardCheck, LockKeyhole } from 'lucide-react';
import { connectBuiltIn, googleEnabled, loadWebConfig, refreshBuiltIn, rememberInvite, sb, takeRememberedInvite } from './lib/client';
import { go, parseHash, useRoute } from './lib/router';
import { rememberConnect, takeRememberedConnect } from './lib/connect-phone';
import { libraryForVideo } from './lib/current-library';
import { SessionProvider, useSession } from './lib/session';
import { DialogProvider, Empty, Field, GoogleMark, Logo, Notice, OfflineBanner, PageBoundary, Spinner, ToastProvider, useToast, Avatar } from './ui/kit';
import { isShareToken } from './lib/share-token';
import { useUnreadAlerts } from './lib/alerts';
import { useWorkCount } from './lib/work-count';
import { canAdd, canSee, type Area } from './lib/team';
import type { Library } from './lib/model';
import { startOutbox, useOutbox } from './lib/use-outbox';
import { outboxCounts } from './lib/outbox';
import { AccountActions, AccountCard } from './ui/account';
import { freshStoredSession, signedOutText, storedSession, takeSignedOut } from './lib/account';
import { friendlyError, withTimeout } from '@vl/core';

/**
 * Each page is its own download, fetched the first time it opens (the app used to load every page up front).
 * `preload` warms the likely next pages once the shell is idle, so switching still feels instant.
 */
function page<K extends string>(load: () => Promise<Record<K, ComponentType<any>>>, name: K) {
  const C = lazy(() => load().then((m) => ({ default: m[name] })));
  return Object.assign(C, { preload: () => void load().catch(() => undefined) });
}
const HooksPage = page(() => import('./pages/Hooks'), 'HooksPage');
const SharedFolderPage = page(() => import('./pages/Share'), 'SharedFolderPage');
const LibraryPage = page(() => import('./pages/Library'), 'LibraryPage');
const AccountsPage = page(() => import('./pages/Accounts'), 'AccountsPage');
const CreatorPage = page(() => import('./pages/Accounts'), 'CreatorPage');
const AlertsPage = page(() => import('./pages/Alerts'), 'AlertsPage');
const PipelinePage = page(() => import('./pages/Pipeline'), 'PipelinePage');
const CalendarPage = page(() => import('./pages/Calendar'), 'CalendarPage');
const ProductsPage = page(() => import('./pages/Products'), 'ProductsPage');
const MembersPage = page(() => import('./pages/Members'), 'MembersPage');
const SettingsPage = page(() => import('./pages/Settings'), 'SettingsPage');
const SavePage = page(() => import('./pages/Save'), 'SavePage');
const InboxPage = page(() => import('./pages/Inbox'), 'InboxPage');
const StudyPage = page(() => import('./pages/Study'), 'StudyPage');
const ActivityPage = page(() => import('./pages/Activity'), 'ActivityPage');
const ImportPage = page(() => import('./pages/Import'), 'ImportPage');
const PhoneSetupPage = page(() => import('./pages/PhoneSetup'), 'PhoneSetupPage');
const ConnectPhonePage = page(() => import('./pages/ConnectPhone'), 'ConnectPhonePage');
const DigestPage = page(() => import('./pages/Digest'), 'DigestPage');
const WorkPage = page(() => import('./pages/Work'), 'WorkPage');
const WeekPage = page(() => import('./pages/Week'), 'WeekPage');

/** Shown for the moment a page's code is downloading. */
const PageLoading = () => <div className="page" aria-busy="true"><Spinner label="Loading" /></div>;

export function App() {
  return <ToastProvider><DialogProvider><OfflineBanner /><Root /></DialogProvider></ToastProvider>;
}

function Root() {
  const [connected, setConnected] = useState(() => !!loadWebConfig());
  const [failed, setFailed] = useState(false);
  // A stored login that is still good opens the app at once; getSession() below confirms it (or replaces it) right after
  const [session, setSession] = useState<Session | null | undefined>(() => (connected ? freshStoredSession() ?? undefined : undefined));
  const route = useRoute();
  const shareToken = route[0] === 'share' && isShareToken(route[1]) ? route[1] : null;

  useEffect(() => {
    if (!connected) return;
    // Offline with a login that needs renewing, getSession() tries the network for up to 30 s: after 4 s the stored
    // login is used (saves wait in the outbox), instead of a spinner. A failure shows the sign-in screen, not a spinner.
    let live = true;
    withTimeout(sb().auth.getSession(), 4000)
      .then(({ data }) => { if (live) setSession(data.session ?? storedSession()); })
      .catch(() => { if (live) setSession(storedSession()); });
    const { data } = sb().auth.onAuthStateChange((_e, s) => setSession(s));
    return () => { live = false; data.subscription.unsubscribe(); };
  }, [connected]);

  // First start on this device: get the library's public key by itself, then go straight to sign-in
  useEffect(() => {
    if (connected || failed) return;
    let live = true;
    void connectBuiltIn().then((ok) => { if (live) { if (ok) setConnected(true); else setFailed(true); } });
    return () => { live = false; };
  }, [connected, failed]);

  // Later starts use the cached key with no network; a changed public key is picked up quietly
  useEffect(() => { if (connected) void refreshBuiltIn().then((changed) => { if (changed) location.reload(); }); }, []);

  if (!connected) {
    if (!failed) return <AuthCard title="Connecting…" sub="Getting Video Library ready."><Spinner label="Connecting" /></AuthCard>;
    return (
      <AuthCard title="Couldn't reach Video Library" sub="Check your connection.">
        <button type="button" className="btn btn-primary btn-lg" onClick={() => setFailed(false)}>Try again</button>
      </AuthCard>
    );
  }
  // A read-only share link works for anyone, signed in or not
  if (shareToken) return <PageBoundary><Suspense fallback={<PageLoading />}><SharedFolderPage token={shareToken} /></Suspense></PageBoundary>;
  if (session === undefined) return <div className="auth-wrap"><Spinner /></div>;
  if (!session) return <Auth />;
  return (
    <SessionProvider userId={session.user.id} email={session.user.email ?? ''} provider={typeof session.user.app_metadata?.provider === 'string' ? session.user.app_metadata.provider : undefined}>
      <Shell />
    </SessionProvider>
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

function Auth() {
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [name, setName] = useState('');
  const [msg, setMsg] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const inviting = location.hash.startsWith('#/invite/');
  const [google, setGoogle] = useState(false);
  // After Sign out or Switch account: who was signed out, and whether saves wait for that account
  const [signedOut] = useState(() => takeSignedOut());
  useEffect(() => { void googleEnabled().then(setGoogle); }, []);
  // A Google sign-in that failed comes back with ?error_description=...
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const problem = q.get('error_description') ?? q.get('error');
    if (problem) { setError(`Google sign-in failed: ${friendlyError(problem.slice(0, 200))}`); history.replaceState(null, '', location.pathname + location.hash); }
  }, []);
  async function withGoogle() {
    setError(''); setBusy(true);
    // Read the address now, not at first render: the invite link may have been opened after this page
    if (location.hash.startsWith('#/invite/')) rememberInvite(location.hash.split('/')[2] ?? null);
    if (location.hash.startsWith('#/connect-phone/')) rememberConnect(location.hash.split('/')[2]);
    // select_account: Google shows its account list every time, so another Google account can be picked (it used to
    // sign the last one straight back in, which made switching accounts impossible)
    const { error } = await sb().auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${location.origin}${location.pathname}`, queryParams: { prompt: 'select_account' } } });
    if (error) { setError(friendlyError(error.message)); setBusy(false); }
  }
  return (
    <AuthCard title={mode === 'in' ? (signedOut?.switching ? 'Sign in with another account' : 'Welcome back') : 'Create your account'} sub={inviting ? 'Sign in or create an account to join the shared library.' : 'Save and share competitor videos with your team.'}>
      {signedOut && mode === 'in' && <Notice kind="info">{signedOutText(signedOut)}</Notice>}
      {google && (
        <div className="stack">
          <button type="button" className="btn btn-secondary btn-lg btn-google" onClick={withGoogle} disabled={busy}><GoogleMark /> Continue with Google</button>
          <p className="small faint">Made your account with Google? Use this button. Made it with an email and password? Use the form below. They are different accounts, each with its own libraries.</p>
          <div className="or"><span>or sign in with email and password</span></div>
        </div>
      )}
      <form className="stack" onSubmit={async (e) => {
        e.preventDefault(); setError(''); setMsg(''); setBusy(true);
        if (mode === 'in') {
          const { error } = await sb().auth.signInWithPassword({ email: email.trim(), password });
          if (error) setError(friendlyError(error.message));
        } else {
          const { data, error } = await sb().auth.signUp({ email: email.trim(), password, options: { data: { display_name: name.trim() } } });
          if (error) setError(friendlyError(error.message)); else if (!data.session) setMsg('Check your email to confirm your account, then sign in.');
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
      <div className="small">
        <button className="link-btn" onClick={() => setMode(mode === 'in' ? 'up' : 'in')}>{mode === 'in' ? 'New here? Create an account' : 'Have an account? Sign in'}</button>
      </div>
    </AuthCard>
  );
}

// `group` starts a new group: collect, browse, plan, manage
const NAV: { path: string; label: string; icon: typeof Bell; group?: boolean }[] = [
  { path: 'save', label: 'Save a video', icon: PlusCircle },
  { path: 'inbox', label: 'Inbox', icon: Inbox },
  { path: 'import', label: 'Import', icon: Upload },
  { path: 'library', label: 'Library', icon: Clapperboard, group: true },
  { path: 'digest', label: 'This week', icon: Trophy },
  { path: 'hooks', label: 'Hooks', icon: Quote },
  { path: 'accounts', label: 'Competitors', icon: Radar },
  { path: 'alerts', label: 'Alerts', icon: Bell },
  { path: 'work', label: 'Work', icon: ClipboardCheck, group: true },
  { path: 'week', label: 'Week plan', icon: CalendarRange },
  { path: 'pipeline', label: 'Pipeline', icon: KanbanSquare },
  { path: 'calendar', label: 'Calendar', icon: CalendarDays },
  { path: 'products', label: 'Products', icon: ShoppingBag },
  { path: 'activity', label: 'Activity', icon: Activity, group: true },
  { path: 'members', label: 'Members', icon: Users },
  { path: 'settings', label: 'Settings', icon: SettingsIcon },
];

/** The part of the library each page belongs to (0.13); the others are open to everyone in it. */
const PART: Record<string, Area> = { save: 'library', import: 'library', inbox: 'library', library: 'library', video: 'library', study: 'library', digest: 'library', hooks: 'library', activity: 'library',
  accounts: 'competitors', alerts: 'competitors', week: 'pipeline', pipeline: 'pipeline', calendar: 'pipeline', products: 'products' };
/** May this person open the page? Someone with limited access only opens what the owner switched on. */
const opens = (l: Library | null, page: string) => { const a = PART[page]; return !l?.areas || !a || (page === 'save' || page === 'import' ? canAdd(l, a) : canSee(l, a)); };

function Shell() {
  const { libraries, librariesError, library, setLibraryId, displayName, email, reloadLibraries, userId, provider, paused } = useSession();
  const route = useRoute();
  const toast = useToast();
  const page = route[0] ?? (canSee(library, 'library') || !library ? 'library' : 'work');
  const allowed = opens(library, page);
  // The start page and a fresh invite open the library; without it, that is Work
  useEffect(() => { if (library && page === 'library' && !allowed) go('work'); }, [library, page, allowed]);
  // Once the shell is up, fetch the pages people open most so the first switch doesn't wait
  useEffect(() => {
    const warm = () => { LibraryPage.preload(); InboxPage.preload(); SavePage.preload(); AlertsPage.preload(); };
    const idle = (window as { requestIdleCallback?: (cb: () => void) => number }).requestIdleCallback;
    if (idle) idle(warm); else { const t = window.setTimeout(warm, 1500); return () => clearTimeout(t); }
  }, []);
  const unread = useUnreadAlerts(library?.id ?? null, userId);
  const todo = useWorkCount(library, userId);

  // A video shared to the app before sign-in, and saves made with no connection
  const [shared] = useState(() => { const t = sessionStorage.getItem('vl-shared'); sessionStorage.removeItem('vl-shared'); return t ?? undefined; });
  useEffect(() => { if (shared) go('save'); }, []);
  // The outbox sends saves in the background: now, when the connection is back and when the app comes to the front
  useEffect(() => startOutbox(), []);

  // A video link (from the extension, a phone or an alert) opens the library the video is in: the one the link names
  // (#/video/<id>?lib=<library>), else the one the library says it's in. It used to open in whatever library was
  // showing and say "This video is gone".
  const linkLib = page === 'video' ? parseHash(location.hash).query.lib : undefined;
  useEffect(() => {
    const id = route[1];
    if (page !== 'video' || !id || !libraries?.length) return;
    const current = library?.id ?? null;
    const named = libraryForVideo({ named: linkLib, libraries, current });
    if (named) { setLibraryId(named); return; }
    if (linkLib && libraries.some((l) => l.id === linkLib)) return; // already showing it
    if (!/^[0-9a-f-]{36}$/i.test(id)) return;
    let live = true;
    void Promise.resolve(sb().from('videos').select('library_id').eq('id', id).maybeSingle()).then(({ data }) => {
      const to = live ? libraryForVideo({ found: (data as { library_id?: string } | null)?.library_id, libraries, current }) : null;
      if (to) { setLibraryId(to); toast(`Opened in ${libraries.find((l) => l.id === to)?.name ?? 'its library'}`, 'info'); }
    }, () => undefined);
    return () => { live = false; };
  }, [page, route[1], linkLib, libraries]);

  // An invite link opened before a Google sign-in
  useEffect(() => { const code = takeRememberedInvite(); if (code && route[0] !== 'invite') go(`invite/${code}`); }, []);

  // "Connect this phone", opened before a Google sign-in
  useEffect(() => { const code = takeRememberedConnect(); if (code) go(`connect-phone/${code}`); }, []);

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

  if (libraries === null && librariesError) return (
    <AuthCard title="Couldn't open your libraries" sub={librariesError}>
      <button type="button" className="btn btn-primary btn-lg" onClick={() => void reloadLibraries().catch(() => undefined)}>Try again</button>
      <div className="small faint">Signed in as {email}</div>
      <AccountActions />
    </AuthCard>
  );
  if (libraries === null) return <div className="auth-wrap"><Spinner /></div>;
  if (page === 'study' && library && allowed) return <PageBoundary><Suspense fallback={<PageLoading />}><StudyPage key={library.id} folderId={route[1]} /></Suspense></PageBoundary>;
  if (libraries.length === 0 && page !== 'settings') return <FirstLibrary paused={paused > 0} />;

  return (
    <div className="shell">
      <nav className="sidebar" aria-label="Main">
        <div className="row brand"><Logo /><strong>Video Library</strong></div>
        <LibraryPicker />
        <ul className="nav">
          {NAV.filter((n) => opens(library, n.path)).map(({ path, label, icon: Icon, group }) => (
            <li key={path} className={group ? 'nav-group' : undefined}>
              <a href={`#/${path}`} className={page === path ? 'active' : ''} aria-current={page === path ? 'page' : undefined}>
                <Icon aria-hidden /> <span className="grow">{label}</span>
                {path === 'alerts' && unread > 0 && <span className="count" aria-label={`${unread} unread`}>{unread}</span>}
                {path === 'work' && todo > 0 && <span className="count" aria-label={`${todo} waiting for you`}>{todo}</span>}
                {path === 'save' && <OutboxBadge />}
              </a>
            </li>
          ))}
        </ul>
        <div className="sidebar-foot">
          <Avatar name={displayName} />
          <div className="grow"><div className="ellipsis small" style={{ fontWeight: 600 }}>{displayName}</div><div className="ellipsis faint small">{email}</div></div>
          <AccountActions compact />
        </div>
        {/* Which library saves go to and which account is signed in, together (0.8.4) */}
        <p className="saving-to small" title={email}>{savingLine({ libraryName: library?.name, name: displayName, email, provider })}</p>
      </nav>
      <main className="content" id="main">
        {libraries.length > 1 && page !== 'more' && (
          <div className="phone-top show-phone-flex">
            <Logo />
            <LibraryPicker compact />
          </div>
        )}
        {/* A video opens over the library: the same page, so its search and filters stay */}
        <PageBoundary key={page === 'video' ? 'library' : page}><Suspense fallback={<PageLoading />}>
        {page === 'settings' && route[1] === 'new' ? <SettingsPage creating /> : !library ? <Spinner /> : !allowed ? (
          <Empty icon={<LockKeyhole />} title="This part isn’t open to you" action={<a className="btn btn-secondary" href="#/work">Go to your tasks</a>}>The owner of {library.name} decides who opens what.</Empty>
        ) : (
          page === 'save' ? <SavePage key={library.id} shared={shared} autoPaste={route[1] === 'paste'} /> :
          page === 'inbox' ? <InboxPage key={library.id} /> :
          page === 'digest' ? <DigestPage key={library.id} /> :
          page === 'hooks' ? <HooksPage key={library.id} /> :
          page === 'activity' ? <ActivityPage key={library.id} /> :
          page === 'import' ? <ImportPage key={library.id} /> :
          page === 'phone-setup' ? <PhoneSetupPage /> :
          page === 'connect-phone' ? <ConnectPhonePage key={route[1]} code={route[1]} /> :
          page === 'library' || page === 'video' ? <LibraryPage key={library.id} openVideo={page === 'video' ? route[1] : undefined} /> :
          page === 'accounts' ? (route[1] ? <CreatorPage key={`${library.id}-${route[1]}`} id={route[1]} /> : <AccountsPage key={library.id} />) :
          page === 'alerts' ? <AlertsPage key={library.id} /> :
          page === 'work' ? <WorkPage key={library.id} /> :
          page === 'week' ? <WeekPage key={library.id} /> :
          page === 'pipeline' ? <PipelinePage key={library.id} /> :
          page === 'calendar' ? <CalendarPage key={library.id} /> :
          page === 'products' ? <ProductsPage key={library.id} /> :
          page === 'members' ? <MembersPage key={library.id} /> :
          page === 'settings' ? <SettingsPage key={library.id} creating={route[1] === 'new'} /> :
          page === 'more' ? <MorePage /> :
          <Empty icon={<Clapperboard />} title="This page does not exist"><a href="#/library">Open the library</a></Empty>
        )}
        </Suspense></PageBoundary>
      </main>
      <nav className="tabbar" aria-label="Phone">
        {library?.areas ? <a href="#/work" className={page === 'work' ? 'active' : ''}><ClipboardCheck aria-hidden /><span>Work</span>{todo > 0 && <span className="count">{todo}</span>}</a>
          : <a href="#/inbox" className={page === 'inbox' ? 'active' : ''}><Inbox aria-hidden /><span>Inbox</span></a>}
        {opens(library, 'library') && <a href="#/library" className={page === 'library' || page === 'video' ? 'active' : ''}><Clapperboard aria-hidden /><span>Library</span></a>}
        {opens(library, 'save') && <a href="#/save" className={`tab-save ${page === 'save' ? 'active' : ''}`} aria-label="Save a video"><PlusCircle aria-hidden /><span>Save</span><OutboxBadge /></a>}
        {opens(library, 'alerts') && <a href="#/alerts" className={page === 'alerts' ? 'active' : ''}><Bell aria-hidden /><span>Alerts</span>{unread > 0 && <span className="count">{unread}</span>}</a>}
        <a href="#/more" className={page === 'more' || (!['inbox', 'library', 'video', 'save', 'alerts', ...(library?.areas ? ['work'] : [])].includes(page)) ? 'active' : ''}><Menu aria-hidden /><span>More</span></a>
      </nav>
    </div>
  );
}

/** Which library the app shows; in the sidebar, at the top on phones (when there is more than one) and on More. */
function LibraryPicker({ compact }: { compact?: boolean }) {
  const { libraries, library, setLibraryId } = useSession();
  const select = (
    <select className={`select ${compact ? 'select-compact' : ''}`} value={library?.id ?? ''} aria-label="Library"
      onChange={(e) => { if (e.target.value === '__new') go('settings/new'); else setLibraryId(e.target.value); }}>
      {(libraries ?? []).map((l) => <option key={l.id} value={l.id}>{l.name}{l.role === 'viewer' ? ' · view only' : ''}</option>)}
      <option value="__new">+ New library</option>
    </select>
  );
  if (compact) return select;
  return <label className="field"><span className="label">Library</span>{select}</label>;
}

/** Saves still going out (spinner and count) or failed (red), next to Save. */
function OutboxBadge() {
  const { pending, failed } = outboxCounts(useOutbox().items);
  if (failed) return <span className="count count-danger" title={`${failed} save${failed > 1 ? 's' : ''} failed; open Save to retry`} aria-label={`${failed} failed`}><AlertCircle aria-hidden /> {failed}</span>;
  if (pending) return <span className="count count-busy" title={`${pending} sending`} aria-label={`${pending} sending`}>{pending}</span>;
  return null;
}

function MorePage() {
  const { displayName, email, library, userId } = useSession();
  const todo = useWorkCount(library, userId);
  return (
    <div className="page page-narrow">
      <header className="page-head"><div><h1>More</h1></div></header>
      <AccountCard name={displayName} email={email} />
      <div className="card stack more-library"><LibraryPicker /></div>
      <ul className="more-list card">
        {NAV.filter((n) => !['save', 'inbox', 'library', 'alerts'].includes(n.path) && opens(library, n.path)).map(({ path, label, icon: Icon }) => (
          <li key={path}><a href={`#/${path}`}><Icon aria-hidden /> {label}{path === 'work' && todo > 0 && <span className="count">{todo}</span>}</a></li>
        ))}
        {opens(library, 'study') && <li><a href="#/study"><Clapperboard aria-hidden /> Study mode</a></li>}
        <li><a href="#/phone-setup"><PlusCircle aria-hidden /> Save from your phone</a></li>
      </ul>
    </div>
  );
}

function FirstLibrary({ paused }: { paused?: boolean }) {
  const { userId, reloadLibraries, setLibraryId, email } = useSession();
  const [name, setName] = useState(''); const [error, setError] = useState('');
  return (
    <AuthCard title="Create your first library" sub="A library is a shared swipe file. You can invite friends to it next.">
      {paused && <Notice kind="info">Your access to a shared library is paused. Its owner can switch it back on.</Notice>}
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
      <div className="small faint">Signed in as {email}</div>
      <AccountActions />
    </AuthCard>
  );
}
