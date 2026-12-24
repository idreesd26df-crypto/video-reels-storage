import { describe, it, expect, vi } from 'vitest';
import { runTracking } from '../src/index';

const env = { FUNCTION_URL: 'https://abcd1234.supabase.co/functions/v1/track-accounts', ANON_KEY: 'anon', CRON_SECRET: 'secret-made-up-1234' };

describe('cron worker', () => {
  it('calls the tracking function with the secret header', async () => {
    const f = vi.fn(async () => new Response('{"channels":1}', { status: 200 }));
    const r = await runTracking(env, f as unknown as typeof fetch);
    expect(r).toEqual({ ok: true, status: 200, body: '{"channels":1}' });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(env.FUNCTION_URL);
    expect((init.headers as Record<string, string>)['x-cron-secret']).toBe('secret-made-up-1234');
  });
  it('refuses to send the secret anywhere but a Supabase function address', async () => {
    const f = vi.fn();
    const r = await runTracking({ ...env, FUNCTION_URL: 'https://evil.example.com/x' }, f as unknown as typeof fetch);
    expect(r.ok).toBe(false);
    expect(f).not.toHaveBeenCalled();
  });
});
