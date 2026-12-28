// v0.9.1: the shared Gemini caller retries a busy AI, and the tracker never floods alerts. All data is made up (TEST).
import { describe, expect, it, vi } from 'vitest';
import { AI_BUSY, AI_BUSY_MESSAGE, askGemini, backoffMs } from './gemini';

const good = () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }] }));
const status = (n: number, headers?: Record<string, string>) => new Response('{"error":{"message":"TEST overloaded"}}', { status: n, headers });

describe('askGemini retries', () => {
  it('tries again after a 503 and gives the answer when the AI frees up', async () => {
    const answers = [status(503), status(503), good()];
    const f = vi.fn(async () => answers.shift()!) as unknown as typeof fetch;
    const waits: number[] = [];
    const r = await askGemini('TEST prompt', { key: 'TEST-key', fetcher: f, sleep: async (ms) => { waits.push(ms); }, random: () => 0 });
    expect(r).toEqual({ text: '{"ok":true}' });
    expect(f).toHaveBeenCalledTimes(3);
    expect(waits).toEqual([800, 2000]);
  });

  it('stops after 3 retries (4 tries) with the plain busy message and code', async () => {
    for (const n of [429, 500, 502, 503, 504]) {
      const f = vi.fn(async () => status(n)) as unknown as typeof fetch;
      const waits: number[] = [];
      const r = await askGemini('TEST', { key: 'TEST-key', fetcher: f, sleep: async (ms) => { waits.push(ms); }, random: () => 0.5 });
      expect(r).toEqual({ note: AI_BUSY_MESSAGE, code: AI_BUSY });
      expect(f).toHaveBeenCalledTimes(4);
      expect(waits).toEqual([900, 2250, 4500]);
      expect(waits.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(10000);
    }
  });

  it('never retries a wrong key or model, and keeps the status for the owner', async () => {
    const f = vi.fn(async () => status(404)) as unknown as typeof fetch;
    const r = await askGemini('TEST', { key: 'TEST-key', fetcher: f, sleep: async () => {} });
    expect(f).toHaveBeenCalledTimes(1);
    expect(r).toEqual({ note: 'Gemini answered 404', code: 'ai_error' });
  });

  it('honours Retry-After, and gives up rather than wait past the time limit', async () => {
    const short = [status(429, { 'Retry-After': '3' }), good()];
    const waits: number[] = [];
    const f = vi.fn(async () => short.shift()!) as unknown as typeof fetch;
    expect((await askGemini('TEST', { key: 'k', fetcher: f, sleep: async (ms) => { waits.push(ms); } })).text).toBe('{"ok":true}');
    expect(waits).toEqual([3000]);

    const long = vi.fn(async () => status(503, { 'Retry-After': '60' })) as unknown as typeof fetch;
    const sleep = vi.fn(async () => {});
    expect(await askGemini('TEST', { key: 'k', fetcher: long, sleep })).toEqual({ note: AI_BUSY_MESSAGE, code: AI_BUSY });
    expect(long).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('caps the total wait (a small budget allows fewer retries)', async () => {
    const f = vi.fn(async () => status(503)) as unknown as typeof fetch;
    const waits: number[] = [];
    await askGemini('TEST', { key: 'k', fetcher: f, maxWaitMs: 3000, sleep: async (ms) => { waits.push(ms); }, random: () => 0 });
    expect(waits).toEqual([800, 2000]);
    expect(f).toHaveBeenCalledTimes(3);
  });

  it('a timeout is not retried (it already used most of the time)', async () => {
    const f = vi.fn(async () => { const e = new Error('slow'); e.name = 'TimeoutError'; throw e; }) as unknown as typeof fetch;
    const r = await askGemini('TEST', { key: 'k', fetcher: f, sleep: async () => {} });
    expect(f).toHaveBeenCalledTimes(1);
    expect(r.code).toBe('ai_timeout');
  });

  it('backoff grows, has jitter of at most 25%, and reads Retry-After as seconds or a date', () => {
    expect(backoffMs(1, null, () => 0)).toBe(800);
    expect(backoffMs(2, null, () => 0)).toBe(2000);
    expect(backoffMs(3, null, () => 0)).toBe(4000);
    expect(backoffMs(3, null, () => 0.999)).toBeLessThanOrEqual(5000);
    expect(backoffMs(1, '2', () => 0)).toBe(2000);
    const now = Date.parse('2027-01-01T00:00:00Z');
    expect(backoffMs(1, 'Fri, 01 Jan 2027 00:00:05 GMT', () => 0, now)).toBe(5000);
  });
});
