import 'fake-indexeddb/auto';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { Service } from '../lib/service';
import { QueueDB } from '../lib/queue';
import { memoryKV } from '../lib/storage';
import { loadConfig, saveConfig } from '../lib/config';
import { playerPlacement, videoPageLink } from '../lib/placement';

// v0.8.1: one current library across the apps, enrichment that survives the worker stopping, titles after saving.
// Made-up ids and names only.
const VIRAL = '11111111-1111-4111-8111-111111111111';
const YT = '33333333-3333-4333-8333-333333333333';
const VIEW = '55555555-5555-4555-8555-555555555555';
const VID = '22222222-2222-4222-8222-222222222222';

interface FakeOpts { profileDefault?: string | null; invoke?: () => Promise<{ data: unknown; error: unknown }>; lookupRows?: any[]; brief?: any }
function fake(o: FakeOpts = {}) {
  const libs = [
    { role: 'owner', libraries: { id: VIRAL, name: 'viral' } },
    { role: 'owner', libraries: { id: YT, name: 'yt viral' } },
    { role: 'viewer', libraries: { id: VIEW, name: 'friend lib' } },
  ];
  const profileReads = vi.fn();
  const lookupLibs: (string | undefined)[] = [];
  const rpc = vi.fn(async (_name: string, _args: any) => ({ data: VID, error: null }));
  const invoke = vi.fn(o.invoke ?? (async () => ({ data: { filled: ['title'] }, error: null })));
  const client: any = {
    auth: { getUser: async () => ({ data: { user: { id: 'user-1' } } }), getSession: async () => ({ data: { session: { user: { id: 'user-1' }, access_token: 't' } } }) },
    from: (t: string) => {
      if (t === 'library_members') return { select: () => ({ eq: async () => ({ data: libs, error: null }) }) };
      if (t === 'profiles') return { select: () => ({ eq: () => ({ maybeSingle: async () => { profileReads(); return { data: { default_library_id: o.profileDefault ?? null }, error: null }; } }) }) };
      if (t === 'videos') {
        const q: any = { filters: {} as Record<string, string> };
        q.select = () => q;
        q.eq = (k: string, v: string) => { q.filters[k] = v; return q; };
        q.is = (k: string, v: null) => { q.filters[k] = String(v); return q; };
        q.limit = async () => { lookupLibs.push(q.filters.library_id); return { data: o.lookupRows ?? [], error: null }; };
        q.maybeSingle = async () => ({ data: o.brief ?? null, error: null });
        return q;
      }
      return null;
    },
    rpc,
    functions: { invoke },
  };
  return { client, rpc, invoke, profileReads, lookupLibs };
}

let db: QueueDB; let kv: ReturnType<typeof memoryKV>; let session: ReturnType<typeof memoryKV>;
beforeEach(async () => {
  db = new QueueDB(`v081-${Math.random()}`); await db.open();
  kv = memoryKV(); session = memoryKV();
  // The extension last saved into "yt viral" (as in the report) while the web app showed "viral"
  await saveConfig(kv, { supabaseUrl: 'https://abcd1234.supabase.co', anonKey: 'x'.repeat(40), defaultLibraryId: YT, webAppUrl: 'https://made-up-app.example' });
});
const make = (f: ReturnType<typeof fake>) => new Service(kv, db, () => f.client, () => crypto.randomUUID(), undefined, undefined, null, session);
const read = { platform: 'youtube' as const, platform_id: 'nowVIDEO222', format: 'long' as const, url: 'https://www.youtube.com/watch?v=nowVIDEO222', title: 'Made-up Part 3' };

describe('one current library: the extension follows the library picked in the web app', () => {
  it('uses the account default (set by the web app) when nothing was picked in the extension this session', async () => {
    const f = fake({ profileDefault: VIRAL });
    const s = make(f);
    expect(await s.currentLibrary(true)).toEqual({ libraryId: VIRAL, source: 'account' });
    expect((await loadConfig(kv))?.defaultLibraryId).toBe(VIRAL); // remembered for offline use and the page button
  });

  it('a page-button save (no library named) goes to the account default', async () => {
    const f = fake({ profileDefault: VIRAL });
    const out = await make(f).save({ read });
    expect(out).toMatchObject({ ok: true, status: 'saved', libraryId: VIRAL, libraryName: 'viral', videoId: VID });
    expect(f.rpc.mock.calls[0]![1].p.library_id).toBe(VIRAL);
  });

  it('a library picked in the extension wins for the rest of the browser session only', async () => {
    const f = fake({ profileDefault: VIRAL });
    const s = make(f);
    await s.handle({ type: 'set-default-library', library_id: YT });
    expect(await s.currentLibrary(true)).toEqual({ libraryId: YT, source: 'picked' });
    expect((await s.save({ read })) as any).toMatchObject({ libraryId: YT });
    // Browser restarted: the session's pick is gone, so it follows the account again
    session = memoryKV();
    expect(await make(f).currentLibrary(true)).toEqual({ libraryId: VIRAL, source: 'account' });
  });

  it('ignores an account default it cannot save to, and keeps the last one used', async () => {
    expect(await make(fake({ profileDefault: VIEW })).currentLibrary(true)).toEqual({ libraryId: YT, source: 'saved' });
    expect(await make(fake({ profileDefault: '99999999-9999-4999-8999-999999999999' })).currentLibrary(true)).toEqual({ libraryId: YT, source: 'saved' });
    expect(await make(fake({ profileDefault: null })).currentLibrary(true)).toEqual({ libraryId: YT, source: 'saved' });
  });

  it('asks the account at most every few seconds unless told to look again (popup open)', async () => {
    const f = fake({ profileDefault: VIRAL });
    const s = make(f);
    await s.currentLibrary(); await s.currentLibrary(); await s.currentLibrary();
    expect(f.profileReads).toHaveBeenCalledTimes(1);
    await s.currentLibrary(true);
    expect(f.profileReads).toHaveBeenCalledTimes(2);
  });

  it('still saves when the account cannot be asked (offline): the last library used', async () => {
    const f = fake();
    f.client.from = ((orig) => (t: string) => (t === 'profiles' ? { select: () => ({ eq: () => ({ maybeSingle: async () => { throw new Error('Failed to fetch'); } }) }) } : orig(t)))(f.client.from);
    expect(await make(f).currentLibrary(true)).toEqual({ libraryId: YT, source: 'saved' });
  });

  it('the "already saved" check looks in the current library and brings the title', async () => {
    const f = fake({ profileDefault: VIRAL, lookupRows: [{ id: VID, library_id: VIRAL, created_at: '2026-12-28T00:00:00Z', saved_by: 'user-1', title: 'Made-up Part 3', profiles: { display_name: 'Me' }, libraries: { name: 'viral' } }] });
    const k = await make(f).lookup('youtube', 'nowVIDEO222');
    expect(f.lookupLibs).toEqual([VIRAL]);
    expect(k).toMatchObject({ videoId: VID, libraryId: VIRAL, libraryName: 'viral', title: 'Made-up Part 3', mine: true });
  });

  it('0.8.2: a removed or tracked-only video is not "Saved" (the Library hides it); a save of one it showed says Already in', async () => {
    const f = fake({ profileDefault: VIRAL, lookupRows: [{ id: VID, library_id: VIRAL, created_at: '2026-12-28T00:00:00Z', saved_by: 'user-1', title: 'Made-up Part 3', profiles: { display_name: 'Me' }, libraries: { name: 'viral' } }] });
    const s = make(f);
    const seen: Record<string, string>[] = [];
    const orig = f.client.from;
    f.client.from = (t: string) => { const q = orig(t); if (t === 'videos') { const lim = q.limit; q.limit = async () => { seen.push({ ...q.filters }); return lim(); }; } return q; };
    await s.lookup('youtube', 'nowVIDEO222');
    expect(seen[0]).toMatchObject({ archived_at: 'null', source: 'saved' });
    expect(await s.save({ read })).toMatchObject({ ok: true, status: 'saved', videoId: VID, existed: true });
  });
});

describe('details after saving (title showed the raw id)', () => {
  it('asks the server for the details right after the save', async () => {
    const f = fake({ profileDefault: VIRAL });
    await make(f).save({ read });
    await vi.waitFor(() => expect(f.invoke).toHaveBeenCalledWith('enrich-video', { body: { videoId: VID } }));
  });

  it('keeps a failed details request and sends it again on the next minute timer (the worker may have stopped)', async () => {
    let fail = true;
    const f = fake({ profileDefault: VIRAL, invoke: async () => (fail ? { data: null, error: new Error('worker stopped') } : { data: {}, error: null }) });
    const s = make(f);
    await s.save({ read });
    await vi.waitFor(() => expect(f.invoke).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 0));
    fail = false;
    expect(await s.retryEnrich()).toBe(1);
    expect(f.invoke).toHaveBeenCalledTimes(2);
    expect(await s.retryEnrich()).toBe(0); // done: not sent again
  });

  it('a details request the worker never finished is still sent on the next timer', async () => {
    const f = fake({ profileDefault: VIRAL, invoke: () => new Promise(() => undefined) });
    await make(f).save({ read });
    // A new worker (the old one was stopped mid-request) finds it in storage
    const g = fake({ profileDefault: VIRAL });
    expect(await make(g).retryEnrich()).toBe(1);
    expect(g.invoke).toHaveBeenCalledWith('enrich-video', { body: { videoId: VID } });
  });

  it('gives up on details after 3 tries or an hour', async () => {
    const f = fake({ invoke: async () => ({ data: null, error: new Error('down') }) });
    const s = make(f);
    await kv.set('vl-enrich', JSON.stringify({ [VID]: { at: Date.now() - 2 * 3600_000, tries: 1 } }));
    expect(await s.retryEnrich()).toBe(0);
    await kv.set('vl-enrich', JSON.stringify({ [VID]: { at: Date.now(), tries: 3 } }));
    expect(await s.retryEnrich()).toBe(0);
    expect(f.invoke).not.toHaveBeenCalled();
  });

  it('the popup can read a saved video back for its title', async () => {
    const f = fake({ brief: { id: VID, title: 'Made-up Part 3', caption: null, thumbnail_url: 'https://i.ytimg.com/vi/x/hqdefault.jpg', library_id: YT, libraries: { name: 'yt viral' } } });
    expect(await make(f).handle({ type: 'video-brief', video_id: VID })).toEqual({ videoId: VID, title: 'Made-up Part 3', thumbnail_url: 'https://i.ytimg.com/vi/x/hqdefault.jpg', libraryId: YT, libraryName: 'yt viral' });
    await expect(make(f).handle({ type: 'video-brief', video_id: 'not-a-uuid' })).resolves.toBeNull();
  });
});

describe('links into the web app land on the right library', () => {
  it('adds the library to the video link', () => {
    expect(videoPageLink('https://made-up-app.example/', VID, YT)).toBe(`https://made-up-app.example/#/video/${VID}?lib=${YT}`);
    expect(videoPageLink('https://made-up-app.example', VID)).toBe(`https://made-up-app.example/#/video/${VID}`);
    expect(videoPageLink(undefined, VID, YT)).toBeNull();
  });
});

describe('page button placement on YouTube watch pages (it sat over the Up next list)', () => {
  const vp = { width: 1600, height: 900 };
  it('sits on the player, top left, below the YouTube bar', () => {
    expect(playerPlacement({ top: 80, left: 100, right: 1100, bottom: 650, width: 1000, height: 570 }, vp)).toEqual({ top: 92, left: 112 });
    expect(playerPlacement({ top: 20, left: 100, right: 1100, bottom: 650, width: 1000, height: 630 }, vp)).toEqual({ top: 68, left: 112 });
  });
  it('moves to the bottom left (the video description side) once the player is scrolled away or missing', () => {
    expect(playerPlacement({ top: -600, left: 100, right: 1100, bottom: 40, width: 1000, height: 640 }, vp)).toEqual({ bottom: 24, left: 24 });
    expect(playerPlacement(null, vp)).toEqual({ bottom: 24, left: 24 });
  });
});
