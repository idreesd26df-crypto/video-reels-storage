// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

// Made-up values only
const URL_OK = 'https://abcdefghijklmnop.supabase.co';
const CONFIG = 'https://config.example.workers.dev/config';
const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.fake';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
let host: HTMLDivElement;

async function start(configAnswer: () => Promise<Response>, join: any = null) {
  vi.resetModules();
  vi.stubEnv('VITE_SUPABASE_URL', URL_OK);
  vi.stubEnv('VITE_CONFIG_URL', CONFIG);
  vi.stubGlobal('fetch', vi.fn(async (u: string) => {
    if (String(u) === CONFIG) return configAnswer();
    return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } }); // Supabase auth settings
  }));
  const { App } = await import('../src/App');
  host = document.createElement('div'); document.body.appendChild(host);
  await act(async () => { root = createRoot(host); root.render(<App join={join} />); });
}
const settle = async () => { for (let i = 0; i < 20; i++) await act(async () => { await new Promise((r) => setTimeout(r, 10)); }); };

beforeEach(() => { localStorage.clear(); location.hash = ''; });
afterEach(async () => { await act(async () => root?.unmount()); root = null; host?.remove(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('first start with a built-in library', () => {
  it('connects by itself and goes straight to sign-in', async () => {
    await start(async () => new Response(JSON.stringify({ supabaseUrl: URL_OK, anonKey: JWT })));
    await settle();
    expect(JSON.parse(localStorage.getItem('vl-web-config')!)).toEqual({ supabaseUrl: URL_OK, anonKey: JWT });
    expect(host.textContent).toContain('Welcome back');
    expect(host.textContent).toContain('Use a different library');
    expect(host.textContent).not.toContain('Public (anon) key');
  });
  it('falls back to the manual form when the config server fails', async () => {
    await start(async () => new Response('{"error":"not configured"}', { status: 503 }));
    await settle();
    expect(localStorage.getItem('vl-web-config')).toBeNull();
    expect(host.textContent).toContain("Couldn't connect");
    expect(host.textContent).toContain('Try again');
    expect(host.textContent).toContain('Public (anon) key');
  });
  it('refuses an answer for another project', async () => {
    await start(async () => new Response(JSON.stringify({ supabaseUrl: 'https://otherproject1234.supabase.co', anonKey: JWT })));
    await settle();
    expect(localStorage.getItem('vl-web-config')).toBeNull();
    expect(host.textContent).toContain('Public (anon) key');
  });
  it('shows the manual form after "Use a different library", with a way back', async () => {
    localStorage.setItem('vl-manual-connect', '1');
    await start(async () => new Response(JSON.stringify({ supabaseUrl: URL_OK, anonKey: JWT })));
    await settle();
    expect(host.textContent).toContain('Connect your library');
    expect(host.textContent).toContain('Use the built-in library');
    expect(fetch).not.toHaveBeenCalledWith(CONFIG, expect.anything());
  });
  it('an invite carrying the built-in library just proceeds (even offline)', async () => {
    location.hash = '#/invite/abc123';
    await start(async () => { throw new TypeError('offline'); }, { code: 'abc123', config: { supabaseUrl: URL_OK, anonKey: JWT }, host: 'abcdefghijklmnop.supabase.co', kind: 'join' });
    await settle();
    expect(JSON.parse(localStorage.getItem('vl-web-config')!)).toEqual({ supabaseUrl: URL_OK, anonKey: JWT });
    expect(host.textContent).not.toContain('Join a shared library');
    expect(host.textContent).toContain('Sign in or create an account to join');
  });
  it('an invite for another library still asks first', async () => {
    await start(async () => new Response(JSON.stringify({ supabaseUrl: URL_OK, anonKey: JWT })),
      { code: 'abc123', config: { supabaseUrl: 'https://otherproject1234.supabase.co', anonKey: JWT }, host: 'otherproject1234.supabase.co', kind: 'join' });
    await settle();
    expect(host.textContent).toContain('Join a shared library');
    expect(localStorage.getItem('vl-web-config')).toBeNull();
  });
});
