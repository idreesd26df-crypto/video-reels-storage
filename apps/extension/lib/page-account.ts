// What a page script needs to follow sign-in changes, without pulling the background's code into every page.
export const ACCOUNT_KEY = 'vl-account';

/** The member id in a stored vl-account value (a JSON string), or null when signed out or unreadable. */
export function accountIdOf(v: unknown): string | null {
  if (v == null) return null;
  try { const j = JSON.parse(String(v)) as { id?: unknown } | null; return typeof j?.id === 'string' ? j.id : null; } catch { return null; }
}
