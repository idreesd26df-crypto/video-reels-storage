import { useEffect, useRef, useState } from 'react';
import { Bookmark, LogOut, Repeat, ChevronDown } from 'lucide-react';
import type { State } from '../../lib/messages';
import { displayName } from '../../lib/account';
import { providerLabel } from '@vl/core';
import { signedOutNote, signOutNote } from '../../lib/popup-text';
import { ask } from './api';
import { Notice } from './ui';

export function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/>
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/>
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/>
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/>
    </svg>
  );
}
export function Brand() { return <div className="row"><span className="logo"><Bookmark /></span><strong>Video Library</strong></div>; }

/**
 * Sign in or create an account: Google (with Google's account list, so another Google account can be picked) or email
 * and password. After a sign-out it says who was signed in and why, and fills in that email when it was a sign-out.
 */
export function SignIn({ onDone, state }: { onDone: () => void; state?: State }) {
  const last = state?.lastAccount ?? null;
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState(last?.reason === 'expired' && last.email ? last.email : '');
  const [password, setPassword] = useState(''); const [name, setName] = useState('');
  const [msg, setMsg] = useState(''); const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  const [google, setGoogle] = useState(false);
  useEffect(() => { void ask<boolean>({ type: 'google-available' }).then(setGoogle).catch(() => setGoogle(false)); }, []);
  const note = signedOutNote(last, state?.queue.held ?? 0);
  return (
    <div className="auth">
      <Brand />
      <div className="stack-sm"><h1>{mode === 'in' ? (last?.reason === 'switching' ? 'Sign in with another account' : 'Welcome back') : 'Create your account'}</h1><p className="muted small">Use the same account as the web app.</p></div>
      {note && mode === 'in' && <Notice kind={last?.reason === 'expired' ? 'warning' : 'info'}>{note}</Notice>}
      {google && (
        <>
          <button type="button" className="btn btn-secondary btn-lg btn-google" disabled={busy} onClick={async () => {
            setError(''); setBusy(true);
            try { await ask({ type: 'sign-in-google' }); onDone(); } catch (err) { setError((err as Error).message); }
            setBusy(false);
          }}><GoogleMark /> Continue with Google</button>
          <p className="hint small">Made your account with Google? Use this button. Made it with an email and password? Use the form below. They are different accounts, each with its own libraries.</p>
          <div className="or"><span>or sign in with email and password</span></div>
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
        <label className="field"><span className="label">Password</span><input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={mode === 'up' ? 8 : 1} autoComplete={mode === 'in' ? 'current-password' : 'new-password'} /></label>
        {error && <Notice kind="error">{error}</Notice>}
        {msg && <Notice kind="success">{msg}</Notice>}
        <button className="btn btn-primary btn-lg" type="submit" disabled={busy}>{busy ? <span className="spinner" /> : mode === 'in' ? 'Sign in' : 'Create account'}</button>
      </form>
      <button type="button" className="link-btn small" onClick={() => { setMode(mode === 'in' ? 'up' : 'in'); setError(''); setMsg(''); }}>{mode === 'in' ? 'New here? Create an account' : 'Have an account? Sign in'}</button>
    </div>
  );
}

/** Signs out (or switches account): the popup then shows the sign-in screen. Errors come back as plain words. */
export function useSignOut(onChange: () => void) {
  const [busy, setBusy] = useState<'' | 'out' | 'switch'>('');
  const [error, setError] = useState('');
  const run = async (switching: boolean) => {
    setBusy(switching ? 'switch' : 'out'); setError('');
    try { await ask({ type: 'sign-out', switching }); onChange(); } catch (e) { setError((e as Error).message); }
    setBusy('');
  };
  return { busy, error, signOut: () => run(false), switchAccount: () => run(true) };
}

/** First letter for the round account button. */
const initial = (s: State) => displayName({ name: s.displayName ?? null, email: s.email ?? null }).slice(0, 1).toUpperCase();

/** Who is signed in, with Switch account and Sign out (the Settings tab and the options page). */
export function AccountCard({ state, onChange }: { state: State; onChange: () => void }) {
  const { busy, error, signOut, switchAccount } = useSignOut(onChange);
  const waiting = signOutNote(state.queue.pending, state.email ?? null);
  return (
    <section className="stack-sm account-card" aria-label="Your account">
      <div className="row">
        <span className="avatar" aria-hidden>{initial(state)}</span>
        <div className="grow stack-xs" style={{ minWidth: 0 }}>
          <span className="label">Signed in as</span>
          <strong className="small ellipsis" title={state.displayName}>{displayName({ name: state.displayName ?? null, email: state.email ?? null })}</strong>
          {state.email && <span className="faint small ellipsis" title={state.email}>{state.email}</span>}
          {providerLabel(state.provider) && <span className="faint small">Signs in with {providerLabel(state.provider)}</span>}
        </div>
      </div>
      <div className="row wrap">
        <button type="button" className="btn btn-secondary btn-sm" disabled={!!busy} onClick={switchAccount}>{busy === 'switch' ? <span className="spinner" /> : <Repeat />} Switch account</button>
        <button type="button" className="btn btn-ghost btn-sm" disabled={!!busy} onClick={signOut}>{busy === 'out' ? <span className="spinner" /> : <LogOut />} Sign out</button>
      </div>
      {waiting && <p className="hint">{waiting}</p>}
      {error && <Notice kind="error">{error}</Notice>}
    </section>
  );
}

/** The round button at the top right of the popup: opens who is signed in, Switch account and Sign out. */
export function AccountMenu({ state, onChange }: { state: State; onChange: () => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const { busy, error, signOut, switchAccount } = useSignOut(onChange);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  const name = displayName({ name: state.displayName ?? null, email: state.email ?? null });
  const waiting = signOutNote(state.queue.pending, state.email ?? null);
  return (
    <div className="acct" ref={box}>
      <button type="button" className="acct-btn" aria-haspopup="menu" aria-expanded={open} aria-label={`Account: ${name}`} title={state.email ?? name} onClick={() => setOpen(!open)}>
        <span className="avatar avatar-sm" aria-hidden>{initial(state)}</span><ChevronDown aria-hidden />
      </button>
      {open && (
        <div className="acct-menu" role="menu" aria-label="Account">
          <div className="acct-who">
            <strong className="ellipsis">{name}</strong>
            {state.email && <span className="faint small ellipsis">{state.email}</span>}
            {providerLabel(state.provider) && <span className="faint small">Signs in with {providerLabel(state.provider)}</span>}
          </div>
          <button type="button" role="menuitem" className="acct-item" disabled={!!busy} onClick={switchAccount}>{busy === 'switch' ? <span className="spinner" /> : <Repeat />} Switch account</button>
          <button type="button" role="menuitem" className="acct-item" disabled={!!busy} onClick={signOut}>{busy === 'out' ? <span className="spinner" /> : <LogOut />} Sign out</button>
          {waiting && <p className="hint acct-hint">{waiting}</p>}
          {error && <Notice kind="error">{error}</Notice>}
        </div>
      )}
    </div>
  );
}
