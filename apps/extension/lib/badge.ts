// What the toolbar icon's count shows (kept free of chrome.* so it can be tested).

/** both: unread alerts in red, else the Inbox count in purple. */
export type BadgeMode = 'both' | 'alerts' | 'inbox' | 'off';
export const BADGE_MODES: { id: BadgeMode; label: string }[] = [
  { id: 'both', label: 'Alerts, else Inbox count' }, { id: 'alerts', label: 'Unread alerts only' },
  { id: 'inbox', label: 'Inbox count only' }, { id: 'off', label: 'Nothing' },
];
export const BADGE_COLORS = { alerts: '#e5484d', inbox: '#6e56cf' } as const;

const short = (n: number) => (n > 99 ? '99+' : String(n));

export function badgeFor(s: { alerts: number | null; inbox: number | null; mode?: BadgeMode }): { text: string; color: string; title: string } {
  const mode = s.mode ?? 'both';
  const alerts = Math.max(0, s.alerts ?? 0), inbox = Math.max(0, s.inbox ?? 0);
  const title = ['Video Library', alerts ? `${alerts} new outlier${alerts === 1 ? '' : 's'}` : '', inbox ? `${inbox} in the Inbox` : ''].filter(Boolean).join(' · ');
  if (mode !== 'off' && mode !== 'inbox' && alerts) return { text: short(alerts), color: BADGE_COLORS.alerts, title };
  if ((mode === 'both' || mode === 'inbox') && inbox) return { text: short(inbox), color: BADGE_COLORS.inbox, title };
  return { text: '', color: BADGE_COLORS.inbox, title };
}

export function isBadgeMode(v: unknown): v is BadgeMode { return v === 'both' || v === 'alerts' || v === 'inbox' || v === 'off'; }
