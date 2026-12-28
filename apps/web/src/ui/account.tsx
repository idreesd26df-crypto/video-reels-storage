import { useState } from 'react';
import { LogOut, Repeat } from 'lucide-react';
import { signOutHere, unsentWarning } from '../lib/account';
import { outboxCounts } from '../lib/outbox';
import { useOutbox } from '../lib/use-outbox';
import { Avatar } from './kit';

/**
 * Switch account and Sign out. With saves still waiting to send, the first press says they stay for this account and
 * asks once more. Both reload the app to the sign-in screen; Switch account then shows Google's account list.
 */
export function AccountActions({ compact }: { compact?: boolean }) {
  const { pending } = outboxCounts(useOutbox().items);
  const [asking, setAsking] = useState<null | boolean>(null);
  const [busy, setBusy] = useState(false);
  const go = async (switching: boolean) => {
    if (pending > 0 && asking !== switching) { setAsking(switching); return; }
    setBusy(true);
    await signOutHere(switching);
  };
  const warn = asking !== null ? unsentWarning(pending) : null;
  return (
    <div className={compact ? 'account-actions compact' : 'account-actions'}>
      <div className="row wrap">
        <button type="button" className={compact ? 'btn btn-ghost btn-icon' : 'btn btn-secondary'} disabled={busy} onClick={() => go(true)}
          aria-label="Switch account" title="Switch account"><Repeat aria-hidden />{!compact && ' Switch account'}</button>
        <button type="button" className={compact ? 'btn btn-ghost btn-icon' : 'btn btn-ghost danger-text'} disabled={busy} onClick={() => go(false)}
          aria-label="Sign out" title="Sign out"><LogOut aria-hidden />{!compact && ' Sign out'}</button>
      </div>
      {warn && (
        <p className="small muted account-warn" role="status">
          {warn} <button type="button" className="link-btn small" onClick={() => go(asking!)}>{asking ? 'Switch anyway' : 'Sign out anyway'}</button>
          {' · '}<button type="button" className="link-btn small" onClick={() => setAsking(null)}>Cancel</button>
        </p>
      )}
    </div>
  );
}

/** "Signed in as" with the account buttons: Settings, the More page on phones, and the first-library screen. */
export function AccountCard({ name, email }: { name: string; email: string }) {
  return (
    <section className="card stack account-card" aria-label="Your account">
      <div className="row">
        <Avatar name={name} />
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="small faint">Signed in as</div>
          <div className="ellipsis" style={{ fontWeight: 600 }}>{name}</div>
          <div className="ellipsis small muted">{email}</div>
        </div>
      </div>
      <AccountActions />
    </section>
  );
}
