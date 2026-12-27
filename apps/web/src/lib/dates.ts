/** Today's date where the person is, as YYYY-MM-DD (not UTC: in Australia the UTC date is still yesterday each morning). */
export function localDate(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** A YYYY-MM-DD date moved by n days (calendar days, no time zone shifts). */
export function addDays(ymd: string, n: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const t = new Date(Date.UTC(y!, m! - 1, d! + n));
  return t.toISOString().slice(0, 10);
}

/** True when a due date has passed and the item isn't posted yet. */
export function isOverdue(due: string | null, stage: string, today = localDate()): boolean {
  return !!due && stage !== 'posted' && due < today;
}

/** The person's time zone name (e.g. Australia/Sydney), or UTC when the browser won't say. */
export function timeZone(): string {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; }
}
