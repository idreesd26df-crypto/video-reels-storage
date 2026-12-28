// Words the popup shows, kept apart from React so they can be tested.
import type { LinkOutcome } from './messages';
import { maskEmail, type LastAccount } from './account';

/** "just now", "5m", "3h", "2d" */
export function ago(iso: string, now = Date.now()): string {
  const s = Math.max(0, (now - Date.parse(iso)) / 1000);
  if (!Number.isFinite(s) || s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}

/** Words for what a paste did: "3 saved to X · 1 saved offline". */
export function pasteSummary(results: LinkOutcome[]): { saved: number; queued: number; failed: LinkOutcome[]; already: number; libraryName?: string } {
  let saved = 0; let queued = 0; let already = 0; let libraryName: string | undefined;
  const failed: LinkOutcome[] = [];
  for (const r of results) {
    if (!r.outcome.ok) { failed.push(r); continue; }
    libraryName ??= r.outcome.libraryName;
    if (r.outcome.status === 'queued') queued++;
    else if (r.outcome.existed) already++;
    else saved++;
  }
  return { saved, queued, failed, already, libraryName };
}

/**
 * What the sign-in screen says after a sign-out: who was signed in, why they no longer are, and how many saves wait
 * for that account (they are sent only when it signs in again). Null when there is nothing to say.
 */
export function signedOutNote(last: LastAccount | null | undefined, held = 0): string | null {
  const who = last?.email ?? null;
  const waits = held > 0 ? ` ${held} save${held === 1 ? '' : 's'} made with ${who ? maskEmail(who) : 'another account'} will send when that account signs in again.` : '';
  if (!last) return held > 0 ? `${held} save${held === 1 ? '' : 's'} on this computer will send when ${held === 1 ? 'its' : 'their'} account signs in again.` : null;
  if (last.reason === 'expired') return `You were signed out${who ? ` of ${who}` : ''}: your sign-in ran out or was ended on another device. Sign in again.${waits}`;
  if (last.reason === 'switching') return `Signed out${who ? ` of ${who}` : ''}. Pick another Google account or use another email.${waits}`;
  return `Signed out${who ? ` of ${who}` : ''}.${waits}`;
}

/** Under Sign out: saves that haven't gone yet stay on this computer for this account. Null when there are none. */
export function signOutNote(unsent: number, email: string | null): string | null {
  if (unsent <= 0) return null;
  return `${unsent} save${unsent === 1 ? " hasn't" : "s haven't"} sent yet. ${unsent === 1 ? 'It stays' : 'They stay'} on this computer and ${unsent === 1 ? 'sends' : 'send'} when ${email ?? 'this account'} signs in again.`;
}
