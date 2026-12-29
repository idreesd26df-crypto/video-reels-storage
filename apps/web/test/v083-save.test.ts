// @vitest-environment node
// 0.8.3: a full video link is saved straight into the database (rpc save_link, one round trip), share links still go
// through quick-save, details are asked for afterwards without anyone waiting, and the outbox keeps working offline.
import { describe, it, expect, vi, beforeEach } from 'vitest';

const store = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
vi.stubGlobal('navigator', { onLine: true, userAgent: 'test' });
const getSession = vi.fn(async () => ({ data: { session: { access_token: 'made-up-session-token' } }, error: null }));
vi.mock('../src/lib/client', () => ({
  loadWebConfig: () => ({ supabaseUrl: 'https://madeupproject01.supabase.co', anonKey: 'anon-made-up-key-000000' }),
  sb: () => ({ auth: { getSession } }),
}));

const { saveLink, routeSave, savePayload, enrichSoon, rpcFailure, OfflineError, TransientError, RefusedError, AuthError } = await import('../src/lib/phone');
const { createOutbox } = await import('../src/lib/outbox');
const { outboxLine, saveState } = await import('../src/pages/Save');
const { linkLabel } = await import('../src/lib/links');
const { buildSavePayload, saveMessage } = await import('../../../supabase/functions/_shared/save-payload');
const { parseVideoLink } = await import('../../../supabase/functions/_shared/links');
const { freshStoredSession, PER_ACCOUNT_KEYS } = await import('../src/lib/account');
const { cachedLibraries, LIBRARIES_CACHE } = await import('../src/lib/session');

const SB = 'https://madeupproject01.supabase.co';
const LIB = '00000000-0000-4000-8000-0000000000aa';
const FOLDER = '00000000-0000-4000-8000-0000000000f1';
const CID = '00000000-0000-4000-8000-0000000000c1';
const VID = '00000000-0000-4000-8000-000000000101';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const saved = { status: 'saved', video_id: VID, library_id: LIB, library_name: 'viral', saved_by_name: null, saved_at: null };
type Call = [string, RequestInit];
/** A fake network: the save answer for save_link, quick-save and enrich-video, recording every call. */
function net(answers: { rpc?: () => Response | Promise<Response>; quick?: () => Response | Promise<Response>; enrich?: () => Response | Promise<Response> }) {
  const calls: Call[] = [];
  const f = vi.fn(async (u: string, init: RequestInit) => {
    calls.push([u, init]);
    if (u.endsWith('/rest/v1/rpc/save_link')) return (answers.rpc ?? (() => json(saved)))();
    if (u.endsWith('/functions/v1/quick-save')) return (answers.quick ?? (() => json({ ...saved, message: 'Saved to the Inbox in viral' })))();
    if (u.endsWith('/functions/v1/enrich-video')) return (answers.enrich ?? (() => json({ filled: ['title'] })))();
    throw new TypeError('Failed to fetch');
  });
  return { f: f as unknown as typeof fetch, calls, to: (end: string) => calls.filter(([u]) => u.endsWith(end)) };
}
const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  store.clear();
  vi.stubGlobal('navigator', { onLine: true, userAgent: 'test' });
  // A good stored login: saves use it without asking supabase-js (no lock, no network)
  store.set('sb-madeupproject01-auth-token', JSON.stringify({ access_token: 'made-up-stored-token', expires_at: Date.now() / 1000 + 3600 }));
  getSession.mockClear();
});

describe('which way a save goes', () => {
  it('reads full video links here and saves them straight into the database', () => {
    for (const [link, platform, id] of [
      ['https://www.youtube.com/watch?v=abcdefghijk&si=madeup', 'youtube', 'abcdefghijk'],
      ['https://youtube.com/shorts/abcdefghijk', 'youtube', 'abcdefghijk'],
      ['https://youtu.be/abcdefghijk?si=madeup', 'youtube', 'abcdefghijk'],
      ['https://www.youtube.com/live/abcdefghijk', 'youtube', 'abcdefghijk'],
      ['https://www.tiktok.com/@made.up/video/7400000000000000077?_t=x', 'tiktok', '7400000000000000077'],
      ['https://www.instagram.com/reel/Cmadeup123/?igsh=x', 'instagram', 'Cmadeup123'],
      ['https://www.instagram.com/p/Cmadeup123/', 'instagram', 'Cmadeup123'],
      ['Watch this! youtu.be/abcdefghijk', 'youtube', 'abcdefghijk'],
    ] as const) {
      const r = routeSave({ text: link });
      expect(r.kind, link).toBe('rpc');
      expect(r.kind === 'rpc' && [r.link.platform, r.link.platform_id]).toEqual([platform, id]);
    }
  });
  it('sends share links to quick-save, which opens them on the server', () => {
    for (const link of ['https://vm.tiktok.com/ZMmadeup1/', 'https://vt.tiktok.com/ZSmadeup1/', 'https://www.tiktok.com/t/ZTmadeup1/', 'https://www.instagram.com/share/reel/BAmadeup1/']) {
      expect(routeSave({ text: link }).kind, link).toBe('quick-save');
    }
  });
  it('refuses what is not a video here, with the server\'s words, without a round trip', async () => {
    expect(routeSave({ text: 'hello there' })).toEqual({ kind: 'refused', message: 'No video link found in what was shared. Share or copy the link of one video first' });
    expect(routeSave({ text: 'https://www.youtube.com/@madeupchannel' }).kind).toBe('refused');
    const { f, calls } = net({});
    await expect(saveLink({ text: 'https://example.com/page', client_id: CID }, f)).rejects.toBeInstanceOf(RefusedError);
    expect(calls).toHaveLength(0);
  });
});

describe('saving straight into the database', () => {
  it('posts the same payload quick-save builds to save_link, with the stored login', async () => {
    const { f, to } = net({});
    const req = { text: 'https://youtu.be/abcdefghijk', client_id: CID, library_id: LIB, folder_id: FOLDER, notes: 'Hook in 1 s', saved_via: 'web',
      tags: [{ kind: 'hook', name: 'POV' }, { kind: 'format', name: 'Talking head' }, { bad: true } as never] };
    const r = await saveLink(req, f);
    expect(r).toMatchObject({ status: 'saved', video_id: VID, library_id: LIB, library_name: 'viral', message: 'Saved to the Inbox in viral', route: 'rpc' });
    const [url, init] = to('/rest/v1/rpc/save_link')[0]!;
    expect(url).toBe(`${SB}/rest/v1/rpc/save_link`);
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({ Authorization: 'Bearer made-up-stored-token', apikey: 'anon-made-up-key-000000', 'Content-Type': 'application/json' });
    const { p } = JSON.parse(String(init.body));
    expect(p).toEqual({
      platform: 'youtube', platform_id: 'abcdefghijk', format: 'long', url: 'https://www.youtube.com/watch?v=abcdefghijk',
      library_id: LIB, folder_id: FOLDER, client_id: CID, notes: 'Hook in 1 s', saved_via: 'web', inbox: true,
      tags: [{ kind: 'hook', name: 'POV' }, { kind: 'format', name: 'Talking head' }],
    });
    expect(p).toEqual(buildSavePayload(parseVideoLink('https://youtu.be/abcdefghijk')!, req as never, 'web'));
    expect(getSession).not.toHaveBeenCalled();
  });
  it('drops anything malformed and defaults to the current library on the server (library_id null)', () => {
    const p = savePayload(parseVideoLink('https://www.tiktok.com/@made.up/video/7400000000000000077')!,
      { text: 'x', client_id: 'not-a-uuid', library_id: '', folder_id: 'nope', saved_via: 'telegram', notes: 'n'.repeat(6000), tags: Array.from({ length: 30 }, (_, i) => ({ kind: 'hook', name: `t${i}` })) });
    expect(p).toMatchObject({ platform: 'tiktok', platform_id: '7400000000000000077', format: 'short', library_id: null, folder_id: null, client_id: null, saved_via: 'web', inbox: true });
    expect(p.notes).toHaveLength(5000);
    expect(p.tags).toHaveLength(20);
    expect(savePayload(parseVideoLink('https://youtu.be/abcdefghijk')!, { client_id: CID, saved_via: 'share', inbox: false }).saved_via).toBe('share');
    expect(savePayload(parseVideoLink('https://youtu.be/abcdefghijk')!, { client_id: CID, inbox: false }).inbox).toBe(false);
  });
  it('words an "already saved" answer the way quick-save does', async () => {
    const { f, to } = net({ rpc: () => json({ ...saved, status: 'exists', saved_by_name: 'Sam Demo', saved_at: '2026-12-25T10:00:00Z' }) });
    const r = await saveLink({ text: 'https://youtu.be/abcdefghijk', client_id: CID }, f);
    expect(r).toMatchObject({ status: 'exists', message: 'Already in viral, saved by Sam Demo on Fri, Dec 25', saved_by_name: 'Sam Demo' });
    await flush();
    expect(to('/functions/v1/enrich-video')).toHaveLength(0); // nothing new to fill in
    expect(saveMessage({ status: 'saved', library_name: null })).toBe('Saved to the Inbox in your library');
  });
  it('asks for the details after a new save without waiting on them', async () => {
    let answer!: (r: Response) => void;
    const { f, to } = net({ enrich: () => new Promise<Response>((r) => { answer = r; }) });
    const r = await saveLink({ text: 'https://youtu.be/abcdefghijk', client_id: CID }, f);
    expect(r.status).toBe('saved'); // answered while enrich-video is still running
    await flush();
    const calls = to('/functions/v1/enrich-video');
    expect(calls).toHaveLength(1);
    expect(JSON.parse(String(calls[0]![1].body))).toEqual({ videoId: VID });
    expect(calls[0]![1].keepalive).toBe(true);
    answer(json({ filled: [] }));
  });
  it('tries the details once more later when the first ask fails, and not when it is refused', async () => {
    const answers = [() => { throw new TypeError('Failed to fetch'); }, () => json({ filled: ['title'] })];
    const { f, to } = net({ enrich: () => answers.shift()!() });
    expect(await enrichSoon(VID, f, 10)).toBe(true);
    expect(to('/functions/v1/enrich-video')).toHaveLength(2);
    const busy = net({ enrich: () => json({ error: 'busy' }, 503) });
    expect(await enrichSoon(VID, busy.f, 10)).toBe(false);
    expect(busy.to('/functions/v1/enrich-video')).toHaveLength(2); // once, then one retry, then it stops
    const viewer = net({ enrich: () => json({ error: 'view only' }, 403) });
    expect(await enrichSoon(VID, viewer.f, 10)).toBe(true);
    expect(viewer.to('/functions/v1/enrich-video')).toHaveLength(1);
  });
});

describe('when the database says no, or nothing answers', () => {
  it('maps the database\'s answers to retry-later, sign-in and refused-for-good', async () => {
    const save = (rpc: () => Response) => saveLink({ text: 'https://youtu.be/abcdefghijk', client_id: CID }, net({ rpc }).f);
    await expect(save(() => json({ code: 'VL403', message: 'You can only view this library' }, 400))).rejects.toThrow('You can only view this library');
    await expect(save(() => json({ code: 'VL403', message: 'You can only view this library' }, 400))).rejects.toBeInstanceOf(RefusedError);
    await expect(save(() => json({ code: 'VL400', message: 'not a video link' }, 400))).rejects.toThrow(/No video link found/);
    await expect(save(() => json({ code: 'VL401', message: 'login required' }, 400))).rejects.toBeInstanceOf(AuthError);
    await expect(save(() => json({ code: 'PGRST301', message: 'JWT expired' }, 401))).rejects.toBeInstanceOf(AuthError);
    await expect(save(() => json({ code: '57014', message: 'canceling statement due to statement timeout' }, 500))).rejects.toBeInstanceOf(TransientError);
    await expect(save(() => json({ message: 'rate limited' }, 429))).rejects.toBeInstanceOf(TransientError);
    await expect(save(() => json({}, 503))).rejects.toBeInstanceOf(TransientError);
    // A 200 with a cut-off body is not a save yet
    await expect(save(() => json(null))).rejects.toBeInstanceOf(TransientError);
    await expect(save(() => new Response('<html>', { status: 200 }))).rejects.toBeInstanceOf(TransientError);
    expect(rpcFailure(400, { code: '22P02', message: 'invalid input' })).toBeInstanceOf(RefusedError);
  });
  it('falls back to quick-save when the database has no save_link yet', async () => {
    const { f, to } = net({ rpc: () => json({ code: 'PGRST202', message: 'Could not find the function public.save_link(p)' }, 404) });
    const r = await saveLink({ text: 'https://youtu.be/abcdefghijk', client_id: CID }, f);
    expect(r).toMatchObject({ status: 'saved', route: 'quick-save' });
    expect(to('/rest/v1/rpc/save_link')).toHaveLength(1);
    expect(to('/functions/v1/quick-save')).toHaveLength(1);
  });
  it('a network failure is offline, a hang gives up in time, no signal sends nothing', async () => {
    await expect(saveLink({ text: 'https://youtu.be/abcdefghijk', client_id: CID }, net({ rpc: () => { throw new TypeError('Failed to fetch'); } }).f)).rejects.toBeInstanceOf(OfflineError);
    const hang = vi.fn((_u: string, init: RequestInit) => new Promise<Response>((_, reject) => init.signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))));
    const t0 = Date.now();
    await expect(saveLink({ text: 'https://youtu.be/abcdefghijk', client_id: CID }, hang as unknown as typeof fetch, 50)).rejects.toThrow(/too long/);
    expect(Date.now() - t0).toBeLessThan(2000);
    vi.stubGlobal('navigator', { onLine: false, userAgent: 'test' });
    const { f, calls } = net({});
    await expect(saveLink({ text: 'https://youtu.be/abcdefghijk', client_id: CID }, f)).rejects.toBeInstanceOf(OfflineError);
    expect(calls).toHaveLength(0);
  });
  it('asks supabase-js only when the stored login is about to run out', async () => {
    store.set('sb-madeupproject01-auth-token', JSON.stringify({ access_token: 'made-up-old-token', expires_at: Date.now() / 1000 + 10 }));
    const { f, to } = net({});
    await saveLink({ text: 'https://youtu.be/abcdefghijk', client_id: CID }, f);
    expect(getSession).toHaveBeenCalled(); // (the details ask after the save uses it too)
    expect(to('/rest/v1/rpc/save_link')[0]![1].headers).toMatchObject({ Authorization: 'Bearer made-up-session-token' });
  });
});

describe('the outbox with the direct save', () => {
  function memory() { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }; }
  it('keeps a save made offline and sends it straight to the database when the connection is back; says how long it took', async () => {
    let t = 1_000_000; let n = 0;
    const timing = vi.fn();
    let online = false;
    const { f, to } = net({ rpc: () => (online ? json(saved) : Promise.reject(new TypeError('Failed to fetch'))) });
    const box = createOutbox({ send: (r) => saveLink(r, f), storage: memory(), now: () => t, uuid: () => `${CID.slice(0, -2)}${String(++n).padStart(2, '0')}`, setTimer: () => 0, clearTimer: () => undefined, timing });
    const [id] = box.add([{ link: 'https://youtu.be/abcdefghijk', req: { text: 'https://youtu.be/abcdefghijk', library_id: LIB } }]);
    expect(box.items()[0]).toMatchObject({ status: 'sending' });
    expect(outboxLine(box.items()[0]!)).toEqual({ tone: 'busy', text: 'Saving…' });
    await box.idle();
    expect(box.items()[0]).toMatchObject({ status: 'waiting' });
    expect(saveState(box.items(), [id!]).label).toBe('Will send by itself');
    online = true; t += 400;
    box.retryAllNow(); await box.idle();
    expect(box.items()[0]).toMatchObject({ status: 'saved', tookMs: 400, result: { video_id: VID, message: 'Saved to the Inbox in viral' } });
    expect(timing).toHaveBeenCalledWith({ ms: 400, route: 'rpc', link: 'https://youtu.be/abcdefghijk', status: 'saved' });
    expect(saveState(box.items(), [id!])).toEqual({ state: 'done', label: 'Saved' });
    // The same client_id both times, so a save that got through but whose answer was lost isn't saved twice
    const ids = to('/rest/v1/rpc/save_link').map(([, init]) => JSON.parse(String(init.body)).p.client_id);
    expect(new Set(ids)).toEqual(new Set([id]));
  });
  it('a refused save shows as failed with the reason', async () => {
    const { f } = net({ rpc: () => json({ code: 'VL403', message: 'You can only view this library' }, 400) });
    const box = createOutbox({ send: (r) => saveLink(r, f), storage: memory(), setTimer: () => 0, clearTimer: () => undefined, uuid: () => CID });
    const ids = box.add([{ link: 'https://youtu.be/abcdefghijk', req: { text: 'https://youtu.be/abcdefghijk' } }]);
    await box.idle();
    expect(outboxLine(box.items()[0]!)).toEqual({ tone: 'err', text: 'You can only view this library' });
    expect(saveState(box.items(), ids).state).toBe('failed');
  });
});

describe('the Save page shows the save at once', () => {
  it('names the platform and the video\'s ID on the row', () => {
    expect(linkLabel('https://youtu.be/abcdefghijk?si=madeup')).toBe('YouTube video · abcdefghijk');
    expect(linkLabel('https://youtube.com/shorts/abcdefghijk')).toBe('YouTube Short · abcdefghijk');
    expect(linkLabel('https://www.tiktok.com/@made.up/video/7400000000000000077')).toBe('TikTok video · 7400000000000000077');
    expect(linkLabel('https://vm.tiktok.com/ZMmadeup1/')).toBe('TikTok share link · vm.tiktok.com/ZMmadeup1/');
  });
  it('the button says Saving… until the answer, then Saved (several: "3 saved")', () => {
    const item = (id: string, status: string) => ({ id, status } as never);
    expect(saveState([item('a', 'sending')], ['a']).label).toBe('Saving…');
    expect(saveState([item('a', 'sending'), item('b', 'saved'), item('c', 'exists')], ['a', 'b', 'c']).label).toBe('Saving 3…');
    expect(saveState([item('a', 'saved'), item('b', 'saved'), item('c', 'exists')], ['a', 'b', 'c']).label).toBe('3 saved');
    expect(saveState([item('a', 'saved')], []).state).toBe('none');
  });
});

describe('the app opens without waiting on the network', () => {
  it('uses a stored login that is good for another minute; not right after a Google sign-in', () => {
    const now = Date.parse('2026-12-28T10:00:00Z');
    const key = 'sb-madeupproject01-auth-token';
    const s = (exp: number) => ({ getItem: (k: string) => (k === key ? JSON.stringify({ access_token: 'made-up', expires_at: exp, user: { id: 'u-made-up', email: 'alex.demo@example.com' } }) : null) });
    expect(freshStoredSession(s(now / 1000 + 3600), '', now)?.user.id).toBe('u-made-up');
    expect(freshStoredSession(s(now / 1000 + 30), '', now)).toBeNull();
    expect(freshStoredSession(s(now / 1000 + 3600), '?code=madeup', now)).toBeNull();
    expect(freshStoredSession({ getItem: () => null }, '', now)).toBeNull();
  });
  it('keeps the last library list per account, and clears it on sign-out', () => {
    const list = [{ id: LIB, name: 'viral', role: 'owner', outlier_threshold: 3 }];
    const st = (v: unknown) => ({ getItem: (k: string) => (k === LIBRARIES_CACHE ? JSON.stringify(v) : null) });
    expect(cachedLibraries('u1', st({ userId: 'u1', list }))).toEqual(list);
    expect(cachedLibraries('u2', st({ userId: 'u1', list }))).toBeNull(); // never another account's
    expect(cachedLibraries('u1', st({ userId: 'u1', list: [] }))).toBeNull();
    expect(cachedLibraries('u1', st({ userId: 'u1', list: [{ id: 1 }] }))).toBeNull();
    expect(PER_ACCOUNT_KEYS).toContain(LIBRARIES_CACHE);
  });
});
