// 0.8.2: sign out and switch account in the extension, and the bugs found with them (made-up accounts and data only).
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { Service, TIMEOUTS } from '../lib/service';
import { QueueDB, counts, enqueue } from '../lib/queue';
import { memoryKV, type KV } from '../lib/storage';
import { loadConfig, saveConfig } from '../lib/config';
import { ACCOUNT_KEY, LAST_ACCOUNT_KEY, allowedSender, displayName, maskEmail, memberFrom, PAGE_MESSAGES, sessionStorageKey, storedMember } from '../lib/account';
import { accountIdOf } from '../lib/page-account';
import { friendlyError, SIGNED_OUT, UNREACHABLE } from '../lib/errors';
import { signedOutNote, signOutNote } from '../lib/popup-text';
import type { ReadResult } from '@vl/core';

const LIB = '11111111-1111-4111-8111-111111111111';
const LIB2 = '22222222-2222-4222-8222-222222222222';
const URL_ = 'https://abcd1234.supabase.co';
const STORE = 'sb-abcd1234-auth-token';
const ALEX = { id: 'user-alex', email: 'alex.demo@example.com', user_metadata: { display_name: 'Alex Demo' } };
const SAM = { id: 'user-sam', email: 'sam.demo@example.com', user_metadata: { full_name: 'Sam Demo' } };
const read: ReadResult = { platform: 'tiktok', platform_id: '7300000000000000001', format: 'short', url: 'https://www.tiktok.com/@madeup/video/7300000000000000001', caption: 'made-up' };

type User = typeof ALEX | typeof SAM;
/** A made-up Supabase client whose login can change, like supabase-js: the session lives in the KV under STORE. */
function fakeClient(kv: KV, o: { signOut?: () => Promise<unknown>; rpc?: () => Promise<{ data: unknown; error: { code?: string; message: string } | null }> } = {}) {
  const listeners: ((event: string) => void)[] = [];
  const current = async (): Promise<User | null> => { try { return JSON.parse((await kv.get(STORE)) ?? 'null')?.user ?? null; } catch { return null; } };
  const query = (table: string) => {
    const result = async () => {
      if (table === 'library_members') return { data: [{ role: 'editor', libraries: { id: LIB, name: 'Made-up shared' } }, { role: 'editor', libraries: { id: LIB2, name: 'Made-up second' } }], error: null };
      if (table === 'videos') return { data: [{ id: 'video-old', library_id: LIB, created_at: new Date().toISOString(), saved_by: ALEX.id, title: 'Made-up title', profiles: { display_name: 'Alex Demo' }, libraries: { name: 'Made-up shared' } }], error: null };
      if (table === 'profiles') return { data: { display_name: null, default_library_id: null }, error: null };
      return { data: [], error: null };
    };
    const b: any = { then: (res: any, rej: any) => result().then(res, rej) };
    for (const m of ['select', 'eq', 'limit', 'order', 'is', 'in', 'not', 'or', 'ilike', 'maybeSingle', 'single']) b[m] = () => b;
    return b;
  };
  const signOut = vi.fn(o.signOut ?? (async () => { await kv.remove(STORE); listeners.forEach((l) => l('SIGNED_OUT')); return { error: null }; }));
  const rpc = vi.fn(o.rpc ?? (async () => ({ data: 'video-1', error: null })));
  const client: any = {
    auth: {
      getSession: async () => { const u = await current(); return { data: { session: u ? { access_token: 'made-up-token', user: u } : null }, error: null }; },
      getUser: async () => ({ data: { user: await current() } }),
      signInWithPassword: vi.fn(async () => ({ error: null })),
      signOut,
      onAuthStateChange: (cb: (event: string) => void) => { listeners.push(cb); return { data: { subscription: { unsubscribe() {} } } }; },
    },
    from: query, rpc, functions: { invoke: vi.fn().mockResolvedValue({ data: {}, error: null }) },
  };
  return { client, signOut, rpc, emit: (e: string) => listeners.forEach((l) => l(e)) };
}
const signInAs = (kv: KV, u: User) => kv.set(STORE, JSON.stringify({ access_token: 'made-up-token', expires_at: 9999999999, user: u }));

let db: QueueDB; let kv: KV; let session: KV;
beforeEach(async () => {
  db = new QueueDB(`v082-${Math.random()}`); await db.open();
  kv = memoryKV(); session = memoryKV();
  await saveConfig(kv, { supabaseUrl: URL_, anonKey: 'x'.repeat(40), defaultLibraryId: LIB });
  Object.assign(TIMEOUTS, { session: 4000, libraries: 4000, save: 12000, lookup: 4000, transcript: 8000, recent: 5000 });
});
const service = (f: ReturnType<typeof fakeClient>) => new Service(kv, db, () => f.client, undefined, undefined, undefined, null, session);

describe('who is signed in', () => {
  it('reads the stored login without the network, and names the member', async () => {
    expect(sessionStorageKey(URL_)).toBe(STORE);
    expect(sessionStorageKey('http://127.0.0.1:54321')).toBe('sb-127-auth-token');
    expect(await storedMember(kv, URL_)).toBeNull();
    await signInAs(kv, ALEX);
    expect(await storedMember(kv, URL_)).toEqual({ id: ALEX.id, email: ALEX.email, name: 'Alex Demo' });
    await kv.set(STORE, '{not json');
    expect(await storedMember(kv, URL_)).toBeNull();
    expect(memberFrom({ email: 'no-id@example.com' })).toBeNull();
    expect(displayName({ name: null, email: 'sam.demo@example.com' })).toBe('sam.demo');
    expect(maskEmail('alex.demo@example.com')).toBe('a•••@example.com');
    expect(accountIdOf(JSON.stringify({ id: 'x' }))).toBe('x');
    expect(accountIdOf(undefined)).toBeNull();
  });

  it('state shows name and email, and stays signed in offline when getSession is stuck', async () => {
    await signInAs(kv, SAM);
    const f = fakeClient(kv);
    expect(await service(f).state()).toMatchObject({ signedIn: true, email: SAM.email, displayName: 'Sam Demo', userId: SAM.id });
    f.client.auth.getSession = () => new Promise(() => {}); // a login being renewed with no connection
    TIMEOUTS.session = 30;
    const t0 = Date.now();
    expect(await service(f).state()).toMatchObject({ signedIn: true, email: SAM.email });
    expect(Date.now() - t0).toBeLessThan(1500);
  });
});

describe('sign out', () => {
  it('signs out only this browser, and forgets the account: picked library, default library, "Saved" answers', async () => {
    await signInAs(kv, ALEX);
    const f = fakeClient(kv);
    const s = service(f);
    await s.state();
    await s.pickLibrary(LIB2);
    expect(await s.lookup('tiktok', '7300000000000000001')).toMatchObject({ videoId: 'video-old' });
    await kv.set('vl-notified', '["a1"]');
    await s.signOut();
    expect(f.signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(await kv.get(STORE)).toBeNull();
    expect(await session.get('vl-picked-library')).toBeNull();
    expect((await loadConfig(kv))?.defaultLibraryId).toBeUndefined();
    expect(await kv.get(ACCOUNT_KEY)).toBeNull();
    expect(await kv.get('vl-notified')).toBeNull();
    expect(JSON.parse((await kv.get(LAST_ACCOUNT_KEY))!)).toEqual({ email: ALEX.email, reason: 'signed-out' });
    // The cached "already saved" answer is gone: a signed-out page button shows plain Save
    expect(await s.lookup('tiktok', '7300000000000000001')).toBeNull();
    expect(await s.state()).toMatchObject({ signedIn: false, lastAccount: { email: ALEX.email, reason: 'signed-out' } });
  });

  it('signs out even offline or when the library never answers (the stored login goes anyway)', async () => {
    await signInAs(kv, ALEX);
    TIMEOUTS.session = 30;
    const offline = fakeClient(kv, { signOut: async () => ({ error: { message: 'TypeError: Failed to fetch' } }) });
    await service(offline).signOut(true);
    expect(await kv.get(STORE)).toBeNull();
    expect(JSON.parse((await kv.get(LAST_ACCOUNT_KEY))!)).toMatchObject({ reason: 'switching' });
    await signInAs(kv, ALEX);
    const stuck = fakeClient(kv, { signOut: () => new Promise(() => {}) });
    await service(stuck).signOut();
    expect(await kv.get(STORE)).toBeNull();
  });

  it('a save while signed out says to sign in and keeps nothing for the next account', async () => {
    const f = fakeClient(kv);
    const r = await service(f).save({ read });
    expect(r).toEqual({ ok: false, error: SIGNED_OUT });
    expect(await db.queue.count()).toBe(0);
    expect(await service(f).saveUrls('https://youtu.be/abcdefghijk')).toEqual([{ url: 'https://youtu.be/abcdefghijk', outcome: { ok: false, error: SIGNED_OUT } }]);
  });

  it('a login that ran out (SIGNED_OUT from supabase-js) drops the cached account and says why on the sign-in screen', async () => {
    await signInAs(kv, SAM);
    const f = fakeClient(kv);
    const s = service(f);
    await s.state(); // creates the client and remembers Sam
    await kv.remove(STORE);
    f.emit('SIGNED_OUT');
    await new Promise((r) => setTimeout(r, 10));
    expect(await kv.get(ACCOUNT_KEY)).toBeNull();
    expect(await s.state()).toMatchObject({ signedIn: false, lastAccount: { email: SAM.email, reason: 'expired' } });
  });
});

describe('switch account: saves are only ever sent as the member who made them', () => {
  it("keeps Alex's offline save while Sam is signed in, and sends it when Alex is back", async () => {
    await signInAs(kv, ALEX);
    const offline = fakeClient(kv, { rpc: async () => ({ data: null, error: { message: 'TypeError: Failed to fetch' } }) });
    const a = service(offline);
    await a.state();
    expect(await a.save({ read })).toMatchObject({ ok: true, status: 'queued' });
    await a.signOut(true);

    await signInAs(kv, SAM);
    const online = fakeClient(kv);
    const s = service(online);
    expect(await s.state()).toMatchObject({ signedIn: true, queue: { pending: 0, failed: 0, held: 1 } });
    const r = await s.flush();
    expect(r.sent).toHaveLength(0);
    expect(online.rpc).not.toHaveBeenCalledWith('save_video', expect.anything());
    expect(await s.recent()).toEqual(expect.not.arrayContaining([expect.objectContaining({ status: 'waiting' })]));

    await s.signOut();
    await signInAs(kv, ALEX);
    const back = service(fakeClient(kv));
    const sent = await back.flush();
    expect(sent.sent).toHaveLength(1);
    expect(await counts(db, ALEX.id)).toEqual({ pending: 0, failed: 0, held: 0 });
  });

  it('saves from before 0.8.2 (no owner) go to whoever is signed in, once; another account can remove held saves', async () => {
    await enqueue(db, { client_id: '00000000-0000-4000-8000-000000000009', library_id: LIB, platform: 'tiktok', platform_id: '9000000000000000009', format: 'short', url: 'https://www.tiktok.com/@a/video/9000000000000000009' });
    await enqueue(db, { client_id: '00000000-0000-4000-8000-000000000010', library_id: LIB, platform: 'tiktok', platform_id: '9000000000000000010', format: 'short', url: 'https://www.tiktok.com/@a/video/9000000000000000010' }, { id: ALEX.id, email: ALEX.email });
    await signInAs(kv, SAM);
    const f = fakeClient(kv);
    const s = service(f);
    expect((await s.flush()).sent.map((x) => x.client_id)).toEqual(['00000000-0000-4000-8000-000000000009']);
    expect(await counts(db, SAM.id)).toMatchObject({ held: 1 });
    expect(await s.discardHeld()).toBe(1);
    expect(await db.queue.count()).toBe(0);
  });

  it('another account signing in drops the last one\u2019s cached answers even without a sign-out', async () => {
    await signInAs(kv, ALEX);
    const f = fakeClient(kv);
    const s = service(f);
    await s.state();
    await s.pickLibrary(LIB2);
    await signInAs(kv, SAM); // e.g. the web app's sign-in page in the same browser profile
    await s.state();
    expect(await session.get('vl-picked-library')).toBeNull();
    expect(JSON.parse((await kv.get(ACCOUNT_KEY))!)).toMatchObject({ id: SAM.id, name: 'Sam Demo' });
  });
});

describe('right after signing in', () => {
  it('the toolbar count and search use the account\u2019s library even before the popup was opened', async () => {
    await signInAs(kv, SAM);
    const s = service(fakeClient(kv));
    await s.signOut(true);
    expect(await s.inboxCount()).toBeNull(); // signed out
    await signInAs(kv, SAM);
    expect((await loadConfig(kv))?.defaultLibraryId).toBeUndefined();
    expect(await s.inboxCount()).toBe(0);
    expect((await loadConfig(kv))?.defaultLibraryId).toBe(LIB2); // the first one Sam can save to, by name
  });
});

describe('messages: who may send what', () => {
  const ID = 'aimilfijkimeccbcamhalplfhclaeehb';
  it('the popup and the options page (in a tab) may send anything; page scripts only save, look up and track', () => {
    expect(allowedSender('sign-out', { id: ID, url: `chrome-extension://${ID}/popup.html` }, ID)).toBe(true);
    expect(allowedSender('get-ai', { id: ID, tab: { id: 3 }, url: `chrome-extension://${ID}/options.html` }, ID)).toBe(true);
    expect(allowedSender('save', { id: ID, tab: { id: 4 }, url: 'https://www.youtube.com/watch?v=madeupid001' }, ID)).toBe(true);
    for (const t of ['get-ai', 'sign-out', 'set-web-app', 'set-ai', 'search', 'discard-held', 'sign-in']) {
      expect(allowedSender(t, { id: ID, tab: { id: 4 }, url: 'https://www.tiktok.com/@made.up' }, ID)).toBe(false);
    }
    expect(allowedSender('save', { id: 'someotherextensionidaaaaaaaaaaaa', url: 'chrome-extension://someotherextensionidaaaaaaaaaaaa/x.html' }, ID)).toBe(false);
    expect(allowedSender(undefined, { id: ID }, ID)).toBe(false);
    expect(PAGE_MESSAGES.has('save-product')).toBe(true);
  });
});

describe('plain words', () => {
  it('turns raw library and browser errors into words, and keeps the extension\u2019s own', () => {
    expect(friendlyError(new Error('Invalid login credentials'))).toBe('Wrong email or password.');
    expect(friendlyError('Email not confirmed')).toMatch(/Confirm your email/);
    expect(friendlyError('TypeError: Failed to fetch')).toBe(UNREACHABLE);
    expect(friendlyError('new row violates row-level security policy for table "videos"')).toMatch(/permission/);
    expect(friendlyError('JWT expired')).toMatch(/sign-in ran out/);
    expect(friendlyError('Could not establish connection. Receiving end does not exist.')).toMatch(/restarting/);
    expect(friendlyError('Sign in first')).toBe(SIGNED_OUT);
    expect(friendlyError('You can view this library but not save to it')).toBe('You can view this library but not save to it');
    expect(friendlyError('')).toMatch(/went wrong/);
    expect(friendlyError('x'.repeat(300))).toHaveLength(200);
  });

  it('says who was signed out and what happens to saves that wait', () => {
    expect(signedOutNote(null)).toBeNull();
    expect(signedOutNote({ email: 'alex.demo@example.com', reason: 'switching' })).toMatch(/Signed out of alex\.demo@example\.com\. Pick another Google account/);
    expect(signedOutNote({ email: 'alex.demo@example.com', reason: 'expired' }, 2)).toMatch(/sign-in ran out.*2 saves made with a•••@example\.com will send/);
    expect(signOutNote(0, 'a@example.com')).toBeNull();
    expect(signOutNote(1, 'a@example.com')).toBe("1 save hasn't sent yet. It stays on this computer and sends when a@example.com signs in again.");
  });
});
