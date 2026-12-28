// @vitest-environment node
// A stuck sign-in check (another tab holds supabase-js's lock) must not hold a save: it falls back to the stored login.
import { describe, it, expect, vi, beforeEach } from 'vitest';

const store = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
vi.stubGlobal('navigator', { onLine: true, userAgent: 'test' });
vi.mock('../src/lib/client', () => ({
  loadWebConfig: () => ({ supabaseUrl: 'https://madeupproject01.supabase.co', anonKey: 'anon-made-up-key-000000' }),
  sb: () => ({ auth: { getSession: () => new Promise(() => {}) } }),
}));
const { saveLink, TIMEOUTS, TransientError } = await import('../src/lib/phone');

beforeEach(() => { store.clear(); TIMEOUTS.session = 30; });

describe('a stuck sign-in check', () => {
  it('uses the login stored in this browser and saves anyway', async () => {
    store.set('sb-madeupproject01-auth-token', JSON.stringify({ access_token: 'made-up-stored-token', expires_at: Date.now() / 1000 + 3600 }));
    const f = vi.fn(async () => new Response(JSON.stringify({ status: 'saved', video_id: 'v', library_id: 'l', library_name: 'Made Up', message: 'Saved' }), { status: 200 }));
    const r = await saveLink({ text: 'https://youtu.be/abcdefghijk', client_id: 'c' }, f as unknown as typeof fetch);
    expect(r.status).toBe('saved');
    const init = (f.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer made-up-stored-token');
  });
  it('without a usable stored login, it is a retry-later error, not a hang', async () => {
    const f = vi.fn();
    await expect(saveLink({ text: 'https://youtu.be/abcdefghijk', client_id: 'c' }, f as unknown as typeof fetch)).rejects.toBeInstanceOf(TransientError);
    expect(f).not.toHaveBeenCalled();
  });
});
