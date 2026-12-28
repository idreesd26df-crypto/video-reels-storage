import { Component, createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertCircle, CheckCircle2, Info, X, Bookmark, WifiOff } from 'lucide-react';
import { friendlyError, type Platform } from '@vl/core';
import { initials } from '../lib/model';
export function Logo() { return <span className="logo" aria-hidden><Bookmark /></span>; }

export function PlatformBadge({ platform, short }: { platform: Platform; short?: boolean }) {
  const label = platform === 'youtube' ? (short ? 'Shorts' : 'YouTube') : platform === 'tiktok' ? 'TikTok' : 'Reels';
  return <span className={`badge badge-${platform}`}>{label}</span>;
}

export function Avatar({ name, title }: { name: string | null | undefined; title?: string }) {
  return <span className="avatar" title={title ?? name ?? undefined} aria-hidden>{initials(name)}</span>;
}

export function Empty({ icon, title, children, action }: { icon: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="empty-icon" aria-hidden>{icon}</div>
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function Notice({ kind = 'error', children }: { kind?: 'error' | 'info' | 'success' | 'warning'; children: ReactNode }) {
  const Icon = kind === 'success' ? CheckCircle2 : kind === 'info' ? Info : AlertCircle;
  return <div className={`alert alert-${kind}`} role={kind === 'error' ? 'alert' : 'status'}><Icon aria-hidden /><div>{children}</div></div>;
}

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return <span className="row muted"><span className="spinner" aria-hidden /> <span>{label}…</span></span>;
}

export function Field({ label, hint, children, htmlFor }: { label: string; hint?: ReactNode; children: ReactNode; htmlFor?: string }) {
  return (
    <label className="field" htmlFor={htmlFor}>
      <span className="label">{label}</span>
      {children}
      {hint && <span className="hint">{hint}</span>}
    </label>
  );
}

/* Toasts (an optional action button, e.g. Undo, keeps the toast up a little longer) */
export interface ToastAction { label: string; run: () => void }
type Toast = { id: number; text: string; kind: 'info' | 'error'; action?: ToastAction };
type PushToast = (text: string, kind?: Toast['kind'], action?: ToastAction) => void;
const ToastCtx = createContext<PushToast>(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<Toast[]>([]);
  const n = useRef(0);
  const drop = useCallback((id: number) => setList((l) => l.filter((t) => t.id !== id)), []);
  const push = useCallback<PushToast>((text, kind = 'info', action) => {
    const id = ++n.current;
    // At most three at once, newest last
    // Error toasts get plain words for raw library and network messages ("Failed to fetch", row-level security…)
    setList((l) => [...l.slice(-2), { id, text: kind === 'error' ? friendlyError(text) : text, kind, action }]);
    setTimeout(() => drop(id), action ? 7000 : kind === 'error' ? 6000 : 4000);
  }, [drop]);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" aria-live="polite">
        {list.map((t) => (
          <div key={t.id} className={`toast ${t.kind === 'error' ? 'toast-error' : ''}`} role={t.kind === 'error' ? 'alert' : 'status'}>
            <span className="grow">{t.text}</span>
            {t.action && <button className="toast-action" onClick={() => { t.action!.run(); drop(t.id); }}>{t.action.label}</button>}
            <button className="toast-x" onClick={() => drop(t.id)} aria-label="Dismiss"><X /></button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/** A thin bar while the device is offline: saves still queue, live updates pause. */
export function OfflineBanner() {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  if (online) return null;
  return <div className="offline-bar" role="status"><WifiOff aria-hidden /> You're offline. Saves wait and send when you're back; lists may be out of date.</div>;
}

/** Grey placeholder rows while a list loads (instead of a spinner). */
export function SkeletonRows({ rows = 4, height = 44 }: { rows?: number; height?: number }) {
  return <div className="stack-sm" aria-busy="true" aria-label="Loading">{Array.from({ length: rows }, (_, i) => <div key={i} className="skeleton" style={{ height }} />)}</div>;
}

/* Side panel */
export function Drawer({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  // Runs once per opening: a parent re-render (live updates) must not pull focus out of a field being typed in
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    // Escape closes the top-most layer only: a dialog opened from this panel closes first
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !ref.current?.querySelector('.modal')) close.current(); };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); prev?.focus?.(); };
  }, []);
  return (
    <div className="overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <aside className={`drawer ${wide ? 'drawer-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref}>
        <header className="drawer-head">
          <h2>{title}</h2>
          <button className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close"><X /></button>
        </header>
        <div className="drawer-body">{children}</div>
      </aside>
    </div>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    // Focus moves into the dialog (unless a field inside already took it) and back when it closes
    if (!ref.current?.contains(document.activeElement)) ref.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current(); };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); prev?.focus?.(); };
  }, []);
  return (
    <div className="overlay overlay-center" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal card" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref}>
        <header className="row-between"><h2>{title}</h2><button className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close"><X /></button></header>
        {children}
      </div>
    </div>
  );
}

export function Thumb({ src, platform, alt = '' }: { src: string | null; platform: Platform; alt?: string }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return <div className={`thumb-fallback thumb-${platform}`} aria-hidden><PlatformGlyph platform={platform} /></div>;
  return <img src={src} alt={alt} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />;
}

export function PlatformGlyph({ platform }: { platform: Platform }) {
  return <span className="glyph">{platform === 'youtube' ? '▶' : platform === 'tiktok' ? '♪' : '◎'}</span>;
}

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

/**
 * Catches a page that failed to load or crashed, instead of a blank screen. A page's code is downloaded the first time it
 * opens, so with no connection (or after an update replaced the files) it says so and offers to try again.
 */
export class PageBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  render() {
    const e = this.state.error;
    if (!e) return this.props.children;
    const loading = /dynamically imported module|Failed to fetch|Importing a module script failed|Loading chunk/i.test(e.message);
    return (
      <div className="page page-narrow">
        <Notice>{loading ? (navigator.onLine === false ? 'This page needs a connection the first time it opens. Connect and try again.' : 'The app was updated. Reload to get the new version.') : `Something went wrong on this page: ${e.message.slice(0, 200)}`}</Notice>
        <div className="row"><button className="btn btn-primary" onClick={() => (loading ? location.reload() : this.setState({ error: null }))}>{loading ? 'Reload' : 'Try again'}</button></div>
      </div>
    );
  }
}
