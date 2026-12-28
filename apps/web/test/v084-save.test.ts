// @vitest-environment node
// 0.8.4: a first save says "Saved" (never "Already in" because the same save went out twice), details are asked for
// when the video still has no title, and hook titles drop hashtags whole. Made-up links, ids and names only.
import { describe, it, expect, vi, beforeEach } from 'vitest';

const store = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
vi.stubGlobal('navigator', { onLine: true, userAgent: 'test' });
vi.mock('../src/lib/client', () => ({
  loadWebConfig: () => ({ supabaseUrl: 'https://madeupproject01.supabase.co', anonKey: 'anon-made-up-key-000000' }),
  sb: () => ({ auth: { getSession: async () => ({ data: { session: { access_token: 'made-up-session-token' } }, error: null }) } }),
}));

const { saveLink, enrichSoon } = await import('../src/lib/phone');
const { createOutbox } = await import('../src/lib/outbox');
const { cleanTitle, firstLine } = await import('../src/lib/hooks');
type SaveRequest = import('../src/lib/phone').SaveRequest;
type SaveResult = import('../src/lib/phone').SaveResult;

const LIB = '00000000-0000-4000-8000-0000000000aa';
const VID = '00000000-0000-4000-8000-000000000101';
const CID = '00000000-0000-4000-8000-0000000000c1';
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const flush = () => new Promise((r) => setTimeout(r, 0));
const TIKTOK = 'https://www.tiktok.com/@made.up.shop/video/7400000000000000841';

beforeEach(() => {
  store.clear();
  store.set('sb-madeupproject01-auth-token', JSON.stringify({ access_token: 'made-up-stored-token', expires_at: Date.now() / 1000 + 3600 }));
});

/** Two open tabs of the web app: their own outbox each, one shared localStorage, one fake clock. */
function twoTabs(send: (tab: string, r: SaveRequest) => Promise<SaveResult>) {
  const mem = new Map<string, string>();
  const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
  let t = 1_000_000; let n = 0;
  const timers: { at: number; fn: () => void }[] = [];
  const make = (tab: string) => createOutbox({
    send: (r) => send(tab, r), storage, now: () => t, uuid: () => `00000000-0000-4000-8000-00000000c${String(++n).padStart(3, '0')}`,
    setTimer: (fn, ms) => { const x = { at: t + ms, fn }; timers.push(x); return x; }, clearTimer: (x) => { const i = timers.indexOf(x as never); if (i >= 0) timers.splice(i, 1); },
    owner: () => 'user-made-up-1',
  });
  const a = make('A'); const b = make('B');
  /** Moves the clock and runs due timers; does not wait for sends that are still out. */
  const advance = async (ms: number) => { t += ms; for (const x of timers.filter((y) => y.at <= t)) { timers.splice(timers.indexOf(x), 1); x.fn(); } await flush(); await flush(); };
  return { a, b, advance };
}
const result = (r: SaveRequest, status: 'saved' | 'exists'): SaveResult => ({ status, video_id: VID, library_id: LIB, library_name: 'viral', saved_by_name: status === 'exists' ? 'Made Up Owner' : null,
  message: status === 'saved' ? 'Saved to the Inbox in viral' : 'Already in viral, saved by Made Up Owner on Mon, Dec 28', route: 'rpc' });

describe('a first save says Saved', () => {
  it('a save added in one tab is never sent by another open tab as well', async () => {
    const sent: string[] = [];
    let release!: () => void;
    const { a, b, advance } = twoTabs((tab, r) => { sent.push(tab); return new Promise((res) => { release = () => res(result(r, 'saved')); }); });
    a.add([{ link: TIKTOK, req: { text: TIKTOK, library_id: LIB } }]);
    // The other tab hears about the new item (the storage event) and looks for work at once
    b.changed(); b.pump(); await advance(0);
    expect(sent).toEqual(['A']);
    release(); await a.idle();
    expect(a.items()[0]).toMatchObject({ status: 'saved', result: { message: 'Saved to the Inbox in viral' } });
  });

  it('a late "exists" for the same save never turns "Saved" into "Already in"', async () => {
    const answers: Record<string, () => void> = {};
    const { a, b, advance } = twoTabs((tab, r) => new Promise((res) => { answers[tab] = () => res(result(r, tab === 'A' ? 'exists' : 'saved')); }));
    a.add([{ link: TIKTOK, req: { text: TIKTOK, library_id: LIB } }]);
    // Tab A's send hangs past its lease (a closed laptop lid); tab B takes it over and its answer comes first
    await advance(26_000); b.pump(); await flush();
    expect(Object.keys(answers).sort()).toEqual(['A', 'B']);
    answers.B!(); await b.idle();
    answers.A!(); await a.idle();
    expect(b.items()[0]).toMatchObject({ status: 'saved', result: { message: 'Saved to the Inbox in viral' } });
  });

  it('a real duplicate still says Already in', async () => {
    const { a, advance } = twoTabs(async (_tab, r) => result(r, 'exists'));
    a.add([{ link: TIKTOK, req: { text: TIKTOK, library_id: LIB } }]);
    await a.idle();
    expect(a.items()[0]).toMatchObject({ status: 'exists', result: { message: 'Already in viral, saved by Made Up Owner on Mon, Dec 28' } });
  });
});

describe('details are asked for when the video has no title yet', () => {
  const net = (rpc: unknown) => {
    const calls: string[] = [];
    const f = vi.fn(async (u: string) => { calls.push(u); return u.endsWith('/rpc/save_link') ? json(rpc) : json({ filled: ['title'] }); }) as unknown as typeof fetch;
    return { f, enrich: () => calls.filter((u) => u.endsWith('/functions/v1/enrich-video')).length };
  };
  it('a new save asks for details', async () => {
    const { f, enrich } = net({ status: 'saved', video_id: VID, library_id: LIB, library_name: 'viral', needs_details: true });
    const r = await saveLink({ text: TIKTOK, client_id: CID }, f); await flush();
    expect(r.status).toBe('saved');
    expect(enrich()).toBe(1);
  });
  it('a video already there without a title asks again (it never got its details)', async () => {
    const { f, enrich } = net({ status: 'exists', video_id: VID, library_id: LIB, library_name: 'viral', saved_by_name: 'Made Up Owner', needs_details: true });
    const r = await saveLink({ text: TIKTOK, client_id: CID }, f); await flush();
    expect(r).toMatchObject({ status: 'exists', needs_details: true });
    expect(enrich()).toBe(1);
  });
  it('a video already there with its title does not', async () => {
    const { f, enrich } = net({ status: 'exists', video_id: VID, library_id: LIB, library_name: 'viral', needs_details: false });
    await saveLink({ text: TIKTOK, client_id: CID }, f); await flush();
    expect(enrich()).toBe(0);
  });
  it('an older database (no needs_details) behaves as before', async () => {
    const { f, enrich } = net({ status: 'exists', video_id: VID, library_id: LIB, library_name: 'viral' });
    await saveLink({ text: TIKTOK, client_id: CID }, f); await flush();
    expect(enrich()).toBe(0);
  });
  it('when the browser refuses a keepalive ask, it is sent again as a plain one at once', async () => {
    const inits: RequestInit[] = [];
    const f = vi.fn(async (_u: string, init: RequestInit) => { inits.push(init); if (init.keepalive) throw new TypeError('Preflight request for request with keepalive specified is currently not supported'); return json({ filled: ['title'] }); }) as unknown as typeof fetch;
    expect(await enrichSoon(VID, f, 5)).toBe(true);
    expect(inits.map((i) => !!i.keepalive)).toEqual([true, false]);
    expect(JSON.parse(String(inits[1]!.body))).toEqual({ videoId: VID });
  });
});

describe('hook titles drop hashtags whole', () => {
  it('a garbled hashtag run at the end goes entirely', () => {
    expect(cleanTitle('I bought the first 3 made-up shop products I saw… #m#madeupcreatortech #')).toBe('I bought the first 3 made-up shop products I saw…');
    expect(cleanTitle('Made-up gadget test #madeupcreatortech #shorts')).toBe('Made-up gadget test');
    expect(firstLine('Made-up caption that opens strong #a#ab #\nsecond line')).toBe('Made-up caption that opens strong');
  });
  it('a long caption line is cut on a whole word, never inside a hashtag', () => {
    const long = 'Why every made-up kitchen gadget I tested this year broke within a week and what I bought instead to replace all of them for good this time, plus the one made-up blender that survived #madeupcreatortech';
    const h = firstLine(long)!;
    expect(h.length).toBeLessThanOrEqual(160);
    expect(h.endsWith('…')).toBe(true);
    expect(long.split(' ')).toContain(h.slice(0, -1).split(' ').pop());
  });
});
