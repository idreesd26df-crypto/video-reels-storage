// One call to Gemini with the server's free key. No imports, so it runs in Deno and in Node tests.

export interface GeminiOptions { key: string; model?: string; base?: string; timeoutMs?: number; temperature?: number; fetcher?: typeof fetch }

/** Asks for a JSON answer. Gives the answer's text, or a short note saying why there is none. Never throws. */
export async function askGemini(prompt: string, o: GeminiOptions): Promise<{ text?: string; note?: string }> {
  const model = o.model || 'gemini-3.5-flash-lite';
  const base = o.base || 'https://generativelanguage.googleapis.com/v1beta';
  const res = await (o.fetcher ?? fetch)(`${base}/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': o.key },
    body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', temperature: o.temperature ?? 0.7 } }),
    signal: AbortSignal.timeout(o.timeoutMs ?? 25000),
  }).catch((e: unknown) => ({ ok: false, status: e instanceof Error && e.name === 'TimeoutError' ? 'timeout' : 'nothing' } as const));
  if (!res.ok) {
    const status = (res as { status: number | string }).status;
    return { note: status === 429 ? 'The free AI is busy right now; try again in a minute' : status === 'timeout' ? 'The AI took too long; try again' : `Gemini answered ${status}` };
  }
  const body = await (res as Response).json().catch(() => ({}));
  const text = body?.candidates?.[0]?.content?.parts?.[0]?.text;
  return typeof text === 'string' && text.trim() ? { text } : { note: 'The AI gave an empty answer; try again' };
}
