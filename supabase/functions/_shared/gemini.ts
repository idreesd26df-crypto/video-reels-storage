// One call to Gemini with the server's free key. No imports, so it runs in Deno and in Node tests.

export interface GeminiOptions {
  key: string; model?: string; base?: string; timeoutMs?: number; temperature?: number; fetcher?: typeof fetch;
  /** Retries after a busy answer (429, 500, 502, 503, 504 or no answer at all). Default 3. */
  retries?: number;
  /** Most time spent waiting between tries, in ms. Default 10000, so a function stays under its time limit. */
  maxWaitMs?: number;
  /** For tests: how to wait, and the random source for jitter. */
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
}

/** The error code the web app recognises when the shared AI is busy (Gemini answered 429/5xx after every retry). */
export const AI_BUSY = 'ai_busy';
export const AI_BUSY_MESSAGE = 'The AI is busy right now. Try again in a minute.';

/** Answers that are worth trying again a moment later. */
export const RETRYABLE = new Set([429, 500, 502, 503, 504]);
const BACKOFF_MS = [800, 2000, 4000];

/** How long to wait before try number `attempt` (1-based retry). Honours Retry-After (seconds or a date), adds up to 25% jitter. */
export function backoffMs(attempt: number, retryAfter: string | null | undefined, random: () => number = Math.random, now = Date.now()): number {
  if (retryAfter) {
    const secs = Number(retryAfter);
    if (Number.isFinite(secs) && secs >= 0) return Math.round(secs * 1000);
    const at = Date.parse(retryAfter);
    if (Number.isFinite(at)) return Math.max(0, at - now);
  }
  const base = BACKOFF_MS[Math.min(Math.max(attempt, 1) - 1, BACKOFF_MS.length - 1)] ?? 4000;
  return Math.round(base * (1 + random() * 0.25));
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Asks for a JSON answer. Gives the answer's text, or a short note (and a code) saying why there is none. Never throws. */
export async function askGemini(prompt: string, o: GeminiOptions): Promise<{ text?: string; note?: string; code?: string }> {
  const model = o.model || 'gemini-3.5-flash-lite';
  const base = o.base || 'https://generativelanguage.googleapis.com/v1beta';
  const retries = Math.max(0, o.retries ?? 3);
  const maxWait = o.maxWaitMs ?? 10000;
  const sleep = o.sleep ?? wait;
  const random = o.random ?? Math.random;
  let waited = 0;
  let last: number | string = 'nothing';
  for (let attempt = 0; ; attempt++) {
    const res = await (o.fetcher ?? fetch)(`${base}/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': o.key },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', temperature: o.temperature ?? 0.7 } }),
      signal: AbortSignal.timeout(o.timeoutMs ?? 25000),
    }).catch((e: unknown) => ({ ok: false, status: e instanceof Error && e.name === 'TimeoutError' ? 'timeout' : 'nothing', headers: null } as const));
    if (res.ok) {
      const body = await (res as Response).json().catch(() => ({}));
      const text = body?.candidates?.[0]?.content?.parts?.[0]?.text;
      return typeof text === 'string' && text.trim() ? { text } : { note: 'The AI gave an empty answer; try again', code: 'ai_empty' };
    }
    last = (res as { status: number | string }).status;
    // A timeout already used most of the time limit: don't try again
    if (last === 'timeout') return { note: 'The AI took too long; try again', code: 'ai_timeout' };
    const retryable = last === 'nothing' || (typeof last === 'number' && RETRYABLE.has(last));
    // Not a busy answer (a wrong key or model name): keep the status so the owner can see what to fix
    if (!retryable) return { note: `Gemini answered ${last}`, code: 'ai_error' };
    if (attempt >= retries) break;
    const headers = (res as { headers?: Headers | null }).headers;
    const ms = backoffMs(attempt + 1, headers?.get?.('retry-after'), random);
    // Asked to wait longer than the time left: give the plain busy answer now rather than run out of time
    if (waited + ms > maxWait) break;
    waited += ms;
    await sleep(ms);
  }
  return { note: AI_BUSY_MESSAGE, code: AI_BUSY };
}
