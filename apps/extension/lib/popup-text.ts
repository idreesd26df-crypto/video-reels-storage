// Words the popup shows, kept apart from React so they can be tested.
import type { LinkOutcome } from './messages';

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
