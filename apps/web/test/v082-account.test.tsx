// @vitest-environment jsdom
// 0.8.2: Sign out and Switch account in the web app (made-up accounts and data only).
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

vi.mock('../src/lib/client', () => ({
  loadWebConfig: () => ({ supabaseUrl: 'https://madeupproject01.supabase.co', anonKey: 'made-up-anon' }),
  sb: () => { throw new Error('no client in tests'); },
}));

import { createOutbox, visibleTo, type OutboxDeps } from '../src/lib/outbox';
import { authStorageKey, storedUser, type SaveRequest, type SaveResult } from '../src/lib/phone';
import { PER_ACCOUNT_KEYS, SIGNED_OUT_KEY, signedOutText, signOutHere, storedSession, takeSignedOut, unsentWarning, type SignOutDeps } from '../src/lib/account';
import { friendlyError } from '@vl/core';

const ALEX = { id: 'user-alex', email: 'alex.demo@example.com' };
const SAM = { id: 'user-sam', email: 'sam.demo@example.com' };
function memory() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
}
const ok = (r: SaveRequest): SaveResult => ({ status: 'saved', video_id: `v-${r.client_id}`, library_id: 'lib-1', library_name: 'Made Up Library', message: 'Saved' });

describe('outbox: a save goes out only with the login of the account that made it', () => {
  it("keeps Alex's waiting save while Sam is signed in, and sends it when Alex is back", async () => {
    let who: string | null = ALEX.id;
    let online = false;
    const send = vi.fn(async (r: SaveRequest) => { if (!online) { const { OfflineError } = await import('../src/lib/phone'); throw new OfflineError('No connection'); } return ok(r); });
    const storage = memory();
    let t = 1_000_000;
    const deps: OutboxDeps = { send, storage, now: () => t, uuid: () => `id-${Math.random()}`, setTimer: () => 0, clearTimer: () => undefined, owner: () => who };
    const box = createOutbox(deps);
    box.add([{ link: 'https://youtu.be/abcdefghijk', req: { text: 'https://youtu.be/abcdefghijk' } }]);
    await box.idle();
    expect(box.items()[0]).toMatchObject({ owner: ALEX.id, status: 'waiting' });
    expect(box.signOut(ALEX.id)).toBe(1);

    who = SAM.id; online = true; t += 10 * 60_000; send.mockClear();
    box.retryAllNow(); await box.idle();
    expect(send).not.toHaveBeenCalled();
    expect(visibleTo(box.items(), SAM.id)).toHaveLength(0);

    who = null; box.retryAllNow(); await box.idle();
    expect(send).not.toHaveBeenCalled(); // signed out: nothing goes

    who = ALEX.id; box.retryAllNow(); await box.idle();
    expect(send).toHaveBeenCalledTimes(1);
    expect(box.items()[0]).toMatchObject({ status: 'saved' });
    expect(box.signOut(ALEX.id)).toBe(0); // finished saves are cleared at sign-out
    expect(box.items()).toHaveLength(0);
  });

  it('a save from before 0.8.2 (no owner) is sent by the first account signed in, then is theirs', async () => {
    const storage = memory();
    storage.setItem('vl-outbox', JSON.stringify([{ id: 'old-1', link: 'https://youtu.be/abcdefghijk', req: { client_id: 'old-1', text: 'https://youtu.be/abcdefghijk' }, status: 'waiting', attempts: 1, createdAt: 1, updatedAt: 1, nextAt: 0 }]));
    const send = vi.fn(async (r: SaveRequest) => ok(r));
    const box = createOutbox({ send, storage, setTimer: () => 0, clearTimer: () => undefined, owner: () => SAM.id });
    expect(visibleTo(box.items(), SAM.id)).toHaveLength(1);
    box.pump(); await box.idle();
    expect(send).toHaveBeenCalledTimes(1);
    expect(box.items()[0]).toMatchObject({ owner: SAM.id, status: 'saved' });
  });
});

describe('signing out of this browser', () => {
  const deps = (o: Partial<SignOutDeps> = {}) => {
    const storage = memory(); const session = memory();
    storage.setItem('sb-madeupproject01-auth-token', JSON.stringify({ access_token: 'made-up', user: ALEX }));
    for (const k of PER_ACCOUNT_KEYS) storage.setItem(k, 'x');
    storage.setItem('vl-theme', 'dark');
    const d: SignOutDeps = {
      storage, session, stopPush: vi.fn(async () => undefined), signOut: vi.fn(async () => ({ error: null })),
      keepUnsent: vi.fn(() => 2), user: () => storedUser(storage), authKey: authStorageKey, reload: vi.fn(), timeoutMs: 30, ...o,
    };
    return { d, storage, session };
  };

  it('turns push off, keeps unsent saves for the account, clears its choices, signs out and reloads', async () => {
    const { d, storage, session } = deps();
    expect(authStorageKey()).toBe('sb-madeupproject01-auth-token');
    expect(storedUser(storage)).toEqual(ALEX);
    const note = await signOutHere(true, d);
    expect(d.stopPush).toHaveBeenCalled();
    expect(d.keepUnsent).toHaveBeenCalledWith(ALEX.id);
    for (const k of PER_ACCOUNT_KEYS) expect(storage.getItem(k)).toBeNull();
    expect(storage.getItem('vl-theme')).toBe('dark'); // this device's look stays
    expect(storage.getItem('sb-madeupproject01-auth-token')).toBeNull();
    expect(d.reload).toHaveBeenCalled();
    expect(note).toEqual({ email: ALEX.email, switching: true, waiting: 2 });
    expect(JSON.parse(session.getItem(SIGNED_OUT_KEY)!)).toEqual(note);
  });

  it('signs out even offline, or when push or the library never answer', async () => {
    const never = () => new Promise<never>(() => {});
    const { d, storage } = deps({ stopPush: never, signOut: never });
    const t0 = Date.now();
    await signOutHere(false, d);
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(storage.getItem('sb-madeupproject01-auth-token')).toBeNull();
    const offline = deps({ signOut: vi.fn(async () => ({ error: new Error('TypeError: Failed to fetch') })) });
    await signOutHere(false, offline.d);
    expect(offline.storage.getItem('sb-madeupproject01-auth-token')).toBeNull();
  });

  it('the sign-in screen says who was signed out, once', () => {
    const s = memory();
    s.setItem(SIGNED_OUT_KEY, JSON.stringify({ email: ALEX.email, switching: true, waiting: 1 }));
    const n = takeSignedOut(s)!;
    expect(signedOutText(n)).toBe('Signed out of alex.demo@example.com. Sign in with another account. 1 unsent save will send when that account signs in again.');
    expect(takeSignedOut(s)).toBeNull();
    expect(unsentWarning(0)).toBeNull();
    expect(unsentWarning(3)).toMatch(/^3 saves haven't sent yet/);
  });

  it('opening the app offline uses the stored login instead of a spinner (made-up values)', () => {
    const s = memory();
    expect(storedSession(s)).toBeNull();
    s.setItem('sb-madeupproject01-auth-token', JSON.stringify({ access_token: 'made-up', user: ALEX }));
    expect(storedSession(s)).toMatchObject({ access_token: 'made-up', user: { id: ALEX.id } });
    s.setItem('sb-madeupproject01-auth-token', '{broken');
    expect(storedSession(s)).toBeNull();
  });

  it('raw errors read as plain words in error toasts and the sign-in form', () => {
    expect(friendlyError('Invalid login credentials')).toBe('Wrong email or password.');
    expect(friendlyError({ message: 'TypeError: Failed to fetch' })).toMatch(/Couldn't reach/);
  });
});

// The buttons themselves, on desktop (sidebar icons) and on phones (Settings and More)
const signOutHereMock = vi.fn(async () => ({ email: null, switching: false, waiting: 0 }));
let pending = 0;
vi.mock('../src/lib/use-outbox', () => ({ useOutbox: () => ({ items: Array.from({ length: pending }, (_, i) => ({ id: `p${i}`, status: 'waiting' })) }), outbox: () => ({ signOut: () => 0 }) }));
vi.doMock('../src/lib/account', async (orig) => ({ ...(await orig() as object), signOutHere: (...a: unknown[]) => signOutHereMock(...(a as [])) }));

describe('Switch account and Sign out buttons', () => {
  beforeEach(() => { signOutHereMock.mockClear(); pending = 0; vi.resetModules(); });
  async function mount(el: (m: typeof import('../src/ui/account')) => React.ReactElement) {
    const m = await import('../src/ui/account');
    const box = document.createElement('div'); document.body.appendChild(box);
    const root = createRoot(box);
    await act(async () => { root.render(el(m)); });
    return box;
  }
  const click = async (box: HTMLElement, text: RegExp) => {
    const b = [...box.querySelectorAll('button')].find((x) => text.test(x.textContent ?? '') || text.test(x.getAttribute('aria-label') ?? ''));
    if (!b) throw new Error(`no button ${text}`);
    await act(async () => { b.click(); });
  };

  it('shows who is signed in and switches account at once when nothing waits', async () => {
    const box = await mount((m) => <m.AccountCard name="Alex Demo" email="alex.demo@example.com" />);
    expect(box.textContent).toContain('Signed in as');
    expect(box.textContent).toContain('alex.demo@example.com');
    await click(box, /Switch account/);
    expect(signOutHereMock).toHaveBeenCalledWith(true);
  });

  it('with unsent saves, says they stay and asks once more', async () => {
    pending = 2;
    const box = await mount((m) => <m.AccountActions compact />);
    await click(box, /^Sign out$/);
    expect(signOutHereMock).not.toHaveBeenCalled();
    expect(box.textContent).toMatch(/2 saves haven't sent yet/);
    await click(box, /Sign out anyway/);
    expect(signOutHereMock).toHaveBeenCalledWith(false);
  });
});
