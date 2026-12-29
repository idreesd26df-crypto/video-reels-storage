// Who is signed in to the extension, read without the network, and which messages each part of the extension may send.
import type { KV } from './storage';

/** The signed-in member as the popup shows it ("Signed in as"). */
export interface Member { id: string; email: string | null; name: string | null; /** How the account signs in: "google" or "email" (0.8.4). */ provider?: string }

/** Kept in chrome.storage.local: the member the cached data belongs to. Page scripts watch it to drop "Saved" labels. */
export { ACCOUNT_KEY } from './page-account';
/** Who was signed in last and why they no longer are (shown on the sign-in screen). */
export const LAST_ACCOUNT_KEY = 'vl-last-account';
export type SignedOutReason = 'signed-out' | 'switching' | 'expired';
export interface LastAccount { email: string | null; reason: SignedOutReason }

/** supabase-js keeps the login under this key (its default for a project address). */
export function sessionStorageKey(supabaseUrl: string): string | null {
  try { return `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`; } catch { return null; }
}

/**
 * The member in the login supabase-js stored, read directly: used when getSession() can't answer in time (offline with
 * a login that needs renewing tries the network for up to 30 seconds). Null when nobody is signed in.
 */
export async function storedMember(kv: KV, supabaseUrl: string): Promise<Member | null> {
  const key = sessionStorageKey(supabaseUrl);
  if (!key) return null;
  try {
    const j = JSON.parse((await kv.get(key)) ?? 'null');
    const s = j?.user ? j : j?.currentSession;
    return memberFrom(s?.user);
  } catch { return null; }
}

/** A member from a Supabase user object; null without a usable id. */
export function memberFrom(u: unknown): Member | null {
  const user = u as { id?: unknown; email?: unknown; name?: unknown; provider?: unknown; user_metadata?: Record<string, unknown>; app_metadata?: Record<string, unknown> } | null | undefined;
  if (!user || typeof user.id !== 'string' || !user.id) return null;
  const meta = user.user_metadata ?? {};
  const name = [meta.display_name, meta.full_name, meta.name, user.name].find((v): v is string => typeof v === 'string' && v.trim().length > 0);
  // Supabase names how the account signs in; a member kept by the extension carries it as provider
  const provider = [user.app_metadata?.provider, user.provider].find((v): v is string => typeof v === 'string' && /^[a-z_]{2,30}$/.test(v));
  return { id: user.id, email: typeof user.email === 'string' ? user.email : null, name: name?.trim().slice(0, 80) ?? null, ...(provider ? { provider } : {}) };
}

/** "Alex Demo" or the part of the email before the @, for the account button. */
export function displayName(m: Pick<Member, 'email' | 'name'> | null | undefined): string {
  return m?.name?.trim() || m?.email?.split('@')[0] || 'Your account';
}

/** "a•••@example.com": another account's address shown on a shared computer, without spelling it out. */
export function maskEmail(email: string | null | undefined): string {
  if (!email || !email.includes('@')) return 'another account';
  const [user, domain] = email.split('@');
  return `${user!.slice(0, 1)}•••@${domain}`;
}

/**
 * Messages a page script (running inside YouTube, TikTok or Instagram) may send. Everything else (sign-in, sign-out,
 * settings, AI keys, searching) comes only from the extension's own pages: the popup and the options page.
 */
export const PAGE_MESSAGES: ReadonlySet<string> = new Set([
  'save', 'lookup', 'library-extras', 'patch-video', 'open-video', 'open-web', 'save-transcript', 'save-cover', 'account-status',
  'track-account', 'profile-snapshot', 'get-prefs', 'save-product', 'save-products', 'creator-info', 'creator-send', 'creator-check', 'load-joiner', 'save-file', 'save-link', 'job-here', 'job-progress', 'job-done',
]);

export interface SenderInfo { id?: string; tab?: unknown; url?: string; origin?: string }

/** True when this sender may send this message: our own pages may send any, our page scripts only PAGE_MESSAGES. */
export function allowedSender(type: unknown, sender: SenderInfo, extensionId: string): boolean {
  if (typeof type !== 'string' || !sender || sender.id !== extensionId) return false;
  // The options page opens in a tab, so a tab alone doesn't mean a web page: the address says whose page it is
  const own = `chrome-extension://${extensionId}`;
  const url = sender.url ?? sender.origin;
  const fromOwnPage = url ? url === own || url.startsWith(`${own}/`) : !sender.tab;
  return fromOwnPage || PAGE_MESSAGES.has(type);
}
