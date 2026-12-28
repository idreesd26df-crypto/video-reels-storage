// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

// Made-up values only
const URL_OK = 'https://abcdefghijklmnop.supabase.co';
const CONFIG = 'https://config.example.workers.dev/config';
const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.fake';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
let host: HTMLDivElement;

async function start(configAnswer: () => Promise<Response>) {
  vi.resetModules();
  vi.stubEnv('VITE_SUPABASE_URL', URL_OK);
  vi.stubEnv('VITE_CONFIG_URL', CONFIG);
  vi.stubGlobal('fetch', vi.fn(async (u: string) => {
    if (String(u) === CONFIG) return configAnswer();
    return new Response('{"external":{"google":true}}', { status: 200, headers: { 'Content-Type': 'application/json' } }); // Supabase auth settings: Google on
  }));
  const { App } = await import('../src/App');
  host = document.createElement('div'); document.body.appendChild(host);
  await act(async () => { root = createRoot(host); root.render(<App />); });
}
const settle = async () => { for (let i = 0; i < 20; i++) await act(async () => { await new Promise((r) => setTimeout(r, 10)); }); };
const noManualForm = () => {
  for (const t of ['Connect your library', 'Use a different library', 'Use the built-in library', 'Project URL', 'anon', 'Disconnect', 'Join a shared library'])
    expect(host.textContent, t).not.toContain(t);
  expect(host.querySelectorAll('input').length === 0 || host.textContent!.includes('Email')).toBe(true);
};

// The first load of the app compiles every module, which can take long on a busy computer: not on a test's clock
beforeAll(async () => { await import('../src/App'); }, 180_000);
beforeEach(() => { localStorage.clear(); location.hash = ''; });
afterEach(async () => { await act(async () => root?.unmount()); root = null; host?.remove(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('first start', () => {
  it('connects by itself and goes straight to sign-in (Google + email and password)', async () => {
    await start(async () => new Response(JSON.stringify({ supabaseUrl: URL_OK, anonKey: JWT })));
    await settle();
    expect(JSON.parse(localStorage.getItem('vl-web-config')!)).toEqual({ supabaseUrl: URL_OK, anonKey: JWT });
    expect(host.textContent).toContain('Welcome back');
    expect(host.querySelector('input[type="email"]')).not.toBeNull();
    expect(host.querySelector('input[type="password"]')).not.toBeNull();
    expect(host.textContent).toContain('New here? Create an account');
    expect(host.textContent).toContain('Continue with Google');
    noManualForm();
  });
  it('shows only "Couldn\'t reach Video Library" with Try again when the config server fails, then recovers', async () => {
    let up = false;
    await start(async () => (up ? new Response(JSON.stringify({ supabaseUrl: URL_OK, anonKey: JWT })) : new Response('{"error":"not configured"}', { status: 503 })));
    await settle();
    expect(localStorage.getItem('vl-web-config')).toBeNull();
    expect(host.textContent).toContain("Couldn't reach Video Library");
    expect(host.textContent).toContain('Check your connection.');
    expect(host.querySelectorAll('input').length).toBe(0);
    expect(host.querySelectorAll('button').length).toBe(1);
    noManualForm();
    up = true;
    await act(async () => { host.querySelector('button')!.click(); });
    await settle();
    expect(host.textContent).toContain('Welcome back');
  });
  it('refuses an answer for another project', async () => {
    await start(async () => new Response(JSON.stringify({ supabaseUrl: 'https://otherproject1234.supabase.co', anonKey: JWT })));
    await settle();
    expect(localStorage.getItem('vl-web-config')).toBeNull();
    expect(host.textContent).toContain("Couldn't reach Video Library");
  });
  it('treats a network failure the same way', async () => {
    await start(async () => { throw new TypeError('offline'); });
    await settle();
    expect(host.textContent).toContain("Couldn't reach Video Library");
    noManualForm();
  });
});

describe('later starts', () => {
  it('uses the cached key with no wait, even offline', async () => {
    localStorage.setItem('vl-web-config', JSON.stringify({ supabaseUrl: URL_OK, anonKey: JWT }));
    await start(async () => { throw new TypeError('offline'); });
    await settle();
    expect(host.textContent).toContain('Welcome back');
  });
  it('ignores a library saved by hand in an older version and connects to the built-in one', async () => {
    localStorage.setItem('vl-web-config', JSON.stringify({ supabaseUrl: 'https://otherproject1234.supabase.co', anonKey: JWT }));
    await start(async () => new Response(JSON.stringify({ supabaseUrl: URL_OK, anonKey: JWT })));
    await settle();
    expect(JSON.parse(localStorage.getItem('vl-web-config')!)).toEqual({ supabaseUrl: URL_OK, anonKey: JWT });
    expect(host.textContent).toContain('Welcome back');
  });
  it('an invite link goes straight to sign-in to join', async () => {
    location.hash = '#/invite/abc123';
    await start(async () => new Response(JSON.stringify({ supabaseUrl: URL_OK, anonKey: JWT })));
    await settle();
    expect(host.textContent).toContain('Sign in or create an account to join');
    noManualForm();
  });
});
