// Plain words for errors that would otherwise reach the person as a library's or browser's raw message
// ("Invalid login credentials", "TypeError: Failed to fetch", "new row violates row-level security policy").
// Shared by the extension and the web app.

export const UNREACHABLE = "Couldn't reach Video Library. Check your connection.";
export const SIGNED_OUT = 'Sign in first: click the Video Library icon';
export const SESSION_ENDED = 'Your sign-in ran out. Sign in again.';

const RULES: [RegExp, string][] = [
  [/invalid login credentials|invalid_grant.*password|wrong password/i, 'Wrong email or password.'],
  [/email not confirmed/i, 'Confirm your email first (open the link we emailed you), then sign in.'],
  [/user already registered|already been registered|email.*already.*(exists|in use)/i, 'There is already an account with this email. Sign in instead.'],
  [/(email|over_email_send)_?rate_?limit|too many requests|rate limit|\b429\b/i, 'Too many tries. Wait a minute and try again.'],
  [/receiving end does not exist|could not establish connection|message port closed/i, 'The extension is restarting. Close this popup and open it again.'],
  [/extension context invalidated/i, 'The extension was updated. Reload this page.'],
  [/failed to fetch|networkerror|network request failed|fetch failed|load failed|err_internet_disconnected|err_network/i, UNREACHABLE],
  [/jwt expired|invalid jwt|refresh token|auth session missing|session.*(expired|not found)|not authenticated|login required/i, SESSION_ENDED],
  [/^sign in first\.?$/i, SIGNED_OUT],
  [/row-level security|permission denied|\b42501\b|not a member|insufficient_privilege/i, "You don't have permission to do that in this library."],
  [/signups not allowed|signup.*disabled/i, 'New accounts are turned off for this library. Ask its owner to invite you.'],
  [/unsupported provider|provider is not enabled/i, 'Google sign-in is not turned on for this library yet.'],
];

/**
 * The same error in plain words. Messages already written for people pass through unchanged; only known raw ones are
 * replaced, and an unknown one is kept (cut to 200 characters) rather than hidden.
 */
export function friendlyError(e: unknown): string {
  const raw = (e instanceof Error ? e.message : typeof e === 'string' ? e : (e as { message?: unknown } | null)?.message ? String((e as { message: unknown }).message) : '').trim();
  if (!raw) return 'Something went wrong. Try again.';
  if (raw === SIGNED_OUT || raw === UNREACHABLE) return raw;
  if (AI_BUSY_RAW.test(raw)) return AI_BUSY_TEXT;
  for (const [re, words] of RULES) if (re.test(raw)) return words;
  return raw.length > 200 ? `${raw.slice(0, 199)}…` : raw;
}

/** The code the server functions send when the shared AI stayed busy after its retries (see supabase/functions/_shared/gemini.ts). */
export const AI_BUSY_CODE = 'ai_busy';
export const AI_BUSY_TEXT = 'The AI is busy right now. Try again in a minute.';
const AI_BUSY_RAW = /\bGemini answered (429|50[0-4])\b|\bmodel is overloaded\b|\bAI is busy\b|\bRESOURCE_EXHAUSTED\b/i;

/**
 * An AI error in plain words: the busy code, or a raw "Gemini answered 503" (also inside a longer message such as
 * "No AI is ready yet ... (Gemini: Gemini answered 503)"), becomes one plain sentence. Anything else is kept as it was,
 * so a daily-limit note or "add a key" hint still reads as written.
 */
export function aiErrorMessage(e: unknown, code?: unknown): string {
  if (code === AI_BUSY_CODE) return AI_BUSY_TEXT;
  const raw = (e instanceof Error ? e.message : typeof e === 'string' ? e : (e as { message?: unknown } | null)?.message ? String((e as { message: unknown }).message) : '').trim();
  if ((e as { code?: unknown } | null)?.code === AI_BUSY_CODE) return AI_BUSY_TEXT;
  if (AI_BUSY_RAW.test(raw)) return AI_BUSY_TEXT;
  return raw || 'Something went wrong. Try again.';
}
