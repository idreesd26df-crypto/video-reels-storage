import 'fake-indexeddb/auto';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { cleanQuery, likePattern, searchFilter, toHit } from '../lib/search';
import { badgeFor, isBadgeMode } from '../lib/badge';
import { buildPatch, chipsFor, mergeNotes, patchSummary, tagName } from '../lib/quick-tag';
import { commandRows, COMMAND_WORDS } from '../lib/shortcuts';
import { profilePage, trackLabel } from '../lib/profile-page';
import { parseAccountLink } from '../../../supabase/functions/_shared/links';
import { Service } from '../lib/service';
import { QueueDB } from '../lib/queue';
import { memoryKV } from '../lib/storage';
import { saveConfig } from '../lib/config';

// Made-up ids and data only
const LIB = '11111111-1111-4111-8111-111111111111';
const VID = '22222222-2222-4222-8222-222222222222';
const ACC = '33333333-3333-4333-8333-333333333333';

describe('popup search filter', () => {
  it('makes typed text safe for the database filter', () => {
    expect(cleanQuery('  pov, (blender)* 100% "dorm"  ')).toBe('pov blender 100 dorm');
    expect(cleanQuery('#kitchenhacks')).toBe('kitchenhacks');
    expect(cleanQuery('a'.repeat(100))).toHaveLength(60);
    expect(cleanQuery(null)).toBe('');
  });
  it('matches the words in order with anything between', () => expect(likePattern('pov blender')).toBe('*pov*blender*'));
  it('searches title, caption, notes, creators and tags, and drops ids that are not ids', () => {
    const f = searchFilter('POV blender', [ACC, 'nope'], [VID, VID, 'x']);
    expect(f).toBe(`title.ilike.*POV*blender*,caption.ilike.*POV*blender*,notes.ilike.*POV*blender*,account_id.in.(${ACC}),id.in.(${VID})`);
    expect(searchFilter('a')).toBeNull();
    expect(searchFilter('a,b)')).toBe('title.ilike.*a*b*,caption.ilike.*a*b*,notes.ilike.*a*b*');
  });
  it('turns rows into short results, with no unsafe thumbnails', () => {
    const h = toHit({ id: VID, platform: 'tiktok', format: 'short', url: 'https://www.tiktok.com/@madeup/video/1', title: null, caption: 'Made-up   caption\nline two',
      thumbnail_url: 'javascript:alert(1)', in_inbox: true, created_at: '2026-12-01T00:00:00Z', accounts: { handle: 'madeup', display_name: null }, video_tags: [{ tags: { name: 'pov' } }] });
    expect(h).toMatchObject({ title: 'Made-up caption line two', thumbnail_url: null, creator: '@madeup', tags: ['pov'], inInbox: true });
    expect(toHit({ id: VID, platform: 'youtube', accounts: { handle: 'UCaaaaaaaaaaaaaaaaaaaaaa', display_name: null }, video_tags: [] }).creator).toBeNull();
  });
});

describe('toolbar count', () => {
  it('shows unread alerts in red first, else the Inbox count in purple', () => {
    expect(badgeFor({ alerts: 3, inbox: 12 })).toMatchObject({ text: '3', color: '#e5484d' });
    expect(badgeFor({ alerts: 0, inbox: 12 })).toMatchObject({ text: '12', color: '#6e56cf' });
    expect(badgeFor({ alerts: 0, inbox: 250 }).text).toBe('99+');
    expect(badgeFor({ alerts: null, inbox: null }).text).toBe('');
  });
  it('follows the chosen mode', () => {
    expect(badgeFor({ alerts: 3, inbox: 12, mode: 'inbox' }).text).toBe('12');
    expect(badgeFor({ alerts: 0, inbox: 12, mode: 'alerts' }).text).toBe('');
    expect(badgeFor({ alerts: 3, inbox: 12, mode: 'off' }).text).toBe('');
    expect(badgeFor({ alerts: 1, inbox: 2 }).title).toBe('Video Library · 1 new outlier · 2 in the Inbox');
    expect(isBadgeMode('inbox')).toBe(true); expect(isBadgeMode('loud')).toBe(false);
  });
});

describe('quick tag panel logic', () => {
  it('offers each kind of tag once, most used first', () => {
    const tags = [{ id: '1', kind: 'hook' as const, name: 'POV' }, { id: '2', kind: 'hook' as const, name: 'pov' }, { id: '3', kind: 'hook' as const, name: 'question', uses: 5 }, { id: '4', kind: 'format' as const, name: 'demo' }];
    expect(chipsFor(tags, 'hook')).toEqual(['question', 'pov']);
    expect(chipsFor(tags, 'format')).toEqual(['demo']);
  });
  it('adds a note under the one already there, never over it', () => {
    expect(mergeNotes('Old note', 'New idea')).toBe('Old note\nNew idea');
    expect(mergeNotes(null, '  New idea ')).toBe('New idea');
    expect(mergeNotes('Old note', '')).toBe('Old note');
    expect(mergeNotes('Old note with New idea', 'New idea')).toBe('Old note with New idea');
  });
  it('builds one clean patch, or nothing when nothing was picked', () => {
    const p = buildPatch({ video_id: VID, library_id: LIB, picked: [{ kind: 'hook', name: ' POV ' }, { kind: 'hook', name: 'pov' }, { kind: 'format', name: 'Demo' }], note: ' try with my blender ', folder_id: 'f1', folders: [{ id: 'f1', name: 'Kitchen', parent_id: null }] });
    expect(p).toEqual({ video_id: VID, library_id: LIB, tags: [{ kind: 'hook', name: 'pov' }, { kind: 'format', name: 'demo' }], notes: 'try with my blender', folder_id: 'f1' });
    expect(patchSummary(p!)).toBe('Added 2 tags, note, folder');
    expect(buildPatch({ video_id: VID, library_id: LIB, picked: [], note: '  ' })).toBeNull();
    expect(buildPatch({ video_id: VID, library_id: LIB, picked: [], folder_id: 'gone', folders: [] })).toBeNull();
    expect(tagName('  Before   After ')).toBe('before after');
  });
});

describe('shortcut list', () => {
  it('lists Chrome\'s commands in a fixed order, with plain words and "Not set"', () => {
    const rows = commandRows([{ name: 'open-library', shortcut: 'Alt+Shift+L' }, { name: 'quick-save', shortcut: 'Alt+Shift+S' }, { name: '_execute_action', shortcut: '' }, { name: 'track-account' }]);
    expect(rows.map((r) => r.keys)).toEqual(['Not set', 'Alt+Shift+S', 'Alt+Shift+L', 'Not set']);
    expect(rows[1]!.what).toBe(COMMAND_WORDS['quick-save']);
  });
});

describe('creator profile pages', () => {
  it('knows YouTube channels (any tab), TikTok and Instagram profiles, in one spelling', () => {
    expect(profilePage('https://www.youtube.com/@MadeUpChef/shorts')).toEqual({ platform: 'youtube', handle: '@madeupchef', url: 'https://www.youtube.com/@madeupchef' });
    expect(profilePage('https://www.tiktok.com/@MadeUp.Shop')).toMatchObject({ platform: 'tiktok', handle: 'madeup.shop' });
    expect(profilePage('https://www.instagram.com/madeupbrand/')).toMatchObject({ platform: 'instagram', handle: 'madeupbrand' });
    expect(profilePage('https://www.youtube.com/channel/UCaaaaaaaaaaaaaaaaaaaaaa/videos')).toMatchObject({ platform_account_id: 'UCaaaaaaaaaaaaaaaaaaaaaa' });
  });
  it('never treats a video page or a site page as a profile', () => {
    for (const u of ['https://www.youtube.com/watch?v=abcdefghijk', 'https://www.youtube.com/shorts/abcdefghijk', 'https://www.tiktok.com/@madeup/video/7300000000000000001',
      'https://www.instagram.com/reel/AbCdEf123/', 'https://www.instagram.com/explore/', 'https://www.instagram.com/direct/', 'https://www.youtube.com/feed/subscriptions', 'https://example.com/@x'])
      expect(profilePage(u), u).toBeNull();
    expect(parseAccountLink('javascript:alert(1)')).toBeNull();
  });
  it('words the button for the creator', () => {
    expect(trackLabel(profilePage('https://www.tiktok.com/@madeup')!)).toBe('Track @madeup');
    expect(trackLabel(profilePage('https://www.youtube.com/channel/UCaaaaaaaaaaaaaaaaaaaaaa')!)).toBe('Track this channel');
  });
});

// ---------- Service methods against a fake client that records every call ----------

type Result = { data?: unknown; error?: { message: string } | null; count?: number };
function fakeDb(answers: Record<string, Result | ((calls: any[]) => Result)>, role = 'editor') {
  const calls: { table: string; ops: any[] }[] = [];
  const builder = (table: string) => {
    const ops: any[] = [];
    calls.push({ table, ops });
    const b: any = new Proxy({}, {
      get(_t, prop: string) {
        if (prop === 'then') {
          const op = ops.find((o) => ['select', 'update', 'upsert', 'insert'].includes(o[0]))?.[0] ?? 'select';
          const a = answers[`${table}.${op}`] ?? answers[table] ?? { data: [] };
          const r = typeof a === 'function' ? a(ops) : a;
          return (res: (v: unknown) => void) => res({ data: r.data ?? null, error: r.error ?? null, count: r.count });
        }
        return (...args: any[]) => { ops.push([prop, ...args]); return b; };
      },
    });
    return b;
  };
  const invoke = vi.fn().mockResolvedValue({ data: { ok: true }, error: null });
  const client: any = {
    auth: { getUser: async () => ({ data: { user: { id: 'user-1' } } }), getSession: async () => ({ data: { session: { user: { id: 'user-1', email: 'made.up@example.com' }, access_token: 't' } } }) },
    from: (t: string) => (t === 'library_members' ? { select: () => ({ eq: async () => ({ data: [{ role, libraries: { id: LIB, name: 'Made-up library' } }], error: null }) }) } : builder(t)),
    rpc: vi.fn(async () => ({ data: null, error: null })),
    functions: { invoke },
  };
  return { client, calls, invoke };
}
const opsOf = (calls: { table: string; ops: any[] }[], table: string) => calls.filter((c) => c.table === table).map((c) => c.ops);

let db: QueueDB; let kv: ReturnType<typeof memoryKV>;
beforeEach(async () => {
  db = new QueueDB(`v07-${Math.random()}`); await db.open();
  kv = memoryKV();
  await saveConfig(kv, { supabaseUrl: 'https://abcd1234.supabase.co', anonKey: 'x'.repeat(40), defaultLibraryId: LIB });
});

describe('Service: tags and a note after the instant save', () => {
  it('adds the note under the old one, files it, and links new tags as the member\'s', async () => {
    const f = fakeDb({ 'videos.select': { data: { notes: 'Old note' } }, 'tags.upsert': { data: [{ id: 't1' }, { id: 't2' }] } });
    const r = await new Service(kv, db, () => f.client).patchVideo({ video_id: VID, library_id: LIB, tags: [{ kind: 'hook', name: 'POV' }, { kind: 'format', name: 'demo' }], notes: 'New idea', folder_id: 'f1' });
    expect(r).toEqual({ tags: 2, notes: true, folder: true });
    const upd = opsOf(f.calls, 'videos').find((o) => o[0][0] === 'update')!;
    expect(upd[0][1]).toMatchObject({ notes: 'Old note\nNew idea', folder_id: 'f1' });
    expect(opsOf(f.calls, 'tags')[0]![0][1]).toEqual([{ library_id: LIB, kind: 'hook', name: 'pov' }, { library_id: LIB, kind: 'format', name: 'demo' }]);
    expect(opsOf(f.calls, 'video_tags')[0]![0][1]).toEqual([{ library_id: LIB, video_id: VID, tag_id: 't1', added_by: 'member' }, { library_id: LIB, video_id: VID, tag_id: 't2', added_by: 'member' }]);
  });
  it('refuses for a viewer and sends nothing', async () => {
    const f = fakeDb({}, 'viewer');
    await expect(new Service(kv, db, () => f.client).patchVideo({ video_id: VID, library_id: LIB, tags: [{ kind: 'hook', name: 'pov' }] })).rejects.toThrow(/view/);
    expect(f.calls).toHaveLength(0);
  });
  it('passes on a database refusal in plain words', async () => {
    const f = fakeDb({ 'tags.upsert': { error: { message: 'made-up refusal' } } });
    await expect(new Service(kv, db, () => f.client).patchVideo({ video_id: VID, library_id: LIB, tags: [{ kind: 'hook', name: 'pov' }] })).rejects.toThrow('made-up refusal');
  });
});

describe('Service: search, Inbox count, tracking, settings', () => {
  it('searches the default library by words, creators and tags, newest first', async () => {
    const f = fakeDb({ accounts: { data: [{ id: ACC }] }, tags: { data: [{ id: 't1' }] }, video_tags: { data: [{ video_id: VID }] },
      videos: { data: [{ id: VID, platform: 'tiktok', format: 'short', url: 'https://www.tiktok.com/@madeup/video/1', title: 'Made-up blender POV', created_at: '2026-12-01T00:00:00Z', video_tags: [] }] } });
    const hits = await new Service(kv, db, () => f.client).search('pov blender');
    expect(hits.map((h) => h.id)).toEqual([VID]);
    const v = opsOf(f.calls, 'videos')[0]!;
    expect(v).toContainEqual(['eq', 'library_id', LIB]);
    expect(v).toContainEqual(['is', 'archived_at', null]);
    expect(v.find((o) => o[0] === 'or')![1]).toContain(`account_id.in.(${ACC})`);
    expect(v.find((o) => o[0] === 'or')![1]).toContain(`id.in.(${VID})`);
    expect(await new Service(kv, db, () => f.client).search('a')).toEqual([]);
  });
  it('counts the Inbox of the default library, or says it can\'t tell', async () => {
    const f = fakeDb({ videos: { count: 7 } });
    expect(await new Service(kv, db, () => f.client).inboxCount()).toBe(7);
    expect(opsOf(f.calls, 'videos')[0]).toContainEqual(['eq', 'in_inbox', true]);
    const broken = fakeDb({ videos: { error: { message: 'offline' } } });
    expect(await new Service(kv, db, () => broken.client).inboxCount()).toBeNull();
  });
  it('tracks a YouTube channel in Competitors and asks the server to find it now', async () => {
    const f = fakeDb({ 'accounts.upsert': { data: { id: ACC } } });
    const r = await new Service(kv, db, () => f.client).trackAccount('https://www.youtube.com/@MadeUpChef/videos');
    expect(r).toEqual({ ok: true, accountId: ACC, platform: 'youtube', handle: '@madeupchef', libraryName: 'Made-up library', note: undefined });
    expect(opsOf(f.calls, 'accounts')[0]![0][1]).toMatchObject({ library_id: LIB, platform: 'youtube', handle: '@madeupchef', tracked: true });
    expect(f.invoke).toHaveBeenCalledWith('enrich-video', { body: { accountId: ACC } });
  });
  it('tracks a TikTok profile without calling any server lookup, and refuses other pages', async () => {
    const f = fakeDb({ 'accounts.upsert': { data: { id: ACC } } });
    const s = new Service(kv, db, () => f.client);
    const r = await s.trackAccount('https://www.tiktok.com/@madeup');
    expect(r.ok && r.note).toMatch(/opens this profile/);
    expect(f.invoke).not.toHaveBeenCalled();
    expect(await s.trackAccount('https://www.tiktok.com/@madeup/video/7300000000000000001')).toMatchObject({ ok: false });
    const viewer = fakeDb({}, 'viewer');
    expect(await new Service(kv, db, () => viewer.client).trackAccount('https://www.tiktok.com/@madeup')).toMatchObject({ ok: false, error: expect.stringMatching(/view/) });
  });
  it('says whether a profile is already tracked', async () => {
    const f = fakeDb({ accounts: { data: [{ id: ACC, tracked: true, last_error: null }] } });
    expect(await new Service(kv, db, () => f.client).accountStatus('https://www.instagram.com/madeupbrand/')).toEqual({ platform: 'instagram', handle: 'madeupbrand', accountId: ACC, tracked: true, lastError: null });
    expect(await new Service(kv, db, () => f.client).accountStatus('https://example.com/')).toBeNull();
  });
  it('finds a YouTube @name that the server already turned into its channel, by its @ link', async () => {
    const f = fakeDb({ accounts: (ops) => (ops.some((o) => o[0] === 'eq' && o[1] === 'url') ? { data: [{ id: ACC, tracked: true, last_error: null }] } : { data: [] }) });
    expect(await new Service(kv, db, () => f.client).accountStatus('https://www.youtube.com/@MadeUpChef')).toMatchObject({ accountId: ACC, tracked: true });
    expect(opsOf(f.calls, 'accounts')[1]).toContainEqual(['eq', 'url', 'https://www.youtube.com/@madeupchef']);
  });
  it('keeps page button and toolbar settings, with safe defaults', async () => {
    const s = new Service(kv, db, () => fakeDb({}).client);
    expect(await s.getPrefs()).toEqual({ badge: 'both', quickPanel: true, trackButton: true, productButton: true });
    expect(await s.setPrefs({ badge: 'inbox', trackButton: false })).toEqual({ badge: 'inbox', quickPanel: true, trackButton: false, productButton: true });
    expect(await s.setPrefs({ badge: 'loud' as never })).toMatchObject({ badge: 'inbox' });
    await kv.set('vl-prefs', '{broken');
    expect((await s.getPrefs()).badge).toBe('both');
  });
  it('keeps a library\'s tags for two minutes so the page panel opens at once', async () => {
    const f = fakeDb({ folders: { data: [] }, tags: { data: [{ id: 't1', kind: 'hook', name: 'pov' }] } });
    const s = new Service(kv, db, () => f.client);
    await s.libraryExtras(LIB); await s.libraryExtras(LIB);
    expect(opsOf(f.calls, 'tags')).toHaveLength(1);
    await s.libraryExtras(LIB, true);
    expect(opsOf(f.calls, 'tags')).toHaveLength(2);
  });
});
