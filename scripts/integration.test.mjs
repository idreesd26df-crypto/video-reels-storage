// End-to-end checks against a LOCAL Supabase started with `npx supabase start` (made-up users only).
// Run: SUPABASE_URL=http://127.0.0.1:54321 SUPABASE_ANON_KEY=... node --test scripts/integration.test.mjs
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';

const URL_ = process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321';
const ANON = process.env.SUPABASE_ANON_KEY;
if (!ANON) throw new Error('Set SUPABASE_ANON_KEY (from `npx supabase status`)');
if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(URL_)) throw new Error('Integration tests only run against a local Supabase');

const run = Date.now().toString(36);
const mk = () => createClient(URL_, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
const users = {};
async function signUp(name) {
  const c = mk();
  const email = `${name}-${run}@example.com`;
  const { data, error } = await c.auth.signUp({ email, password: 'test-password-123', options: { data: { display_name: `Test ${name}` } } });
  assert.ifError(error);
  assert.ok(data.session, 'local auth should sign in at once (email confirmation off)');
  return { c, id: data.user.id };
}

let lib;
before(async () => {
  for (const n of ['owner', 'editor', 'viewer', 'outsider']) users[n] = await signUp(n);
  lib = crypto.randomUUID();
  const { error } = await users.owner.c.from('libraries').insert({ id: lib, name: `Test library ${run}`, owner_id: users.owner.id });
  assert.ifError(error);
  const inv = await users.owner.c.from('invites').insert([
    { library_id: lib, role: 'editor', created_by: users.owner.id },
    { library_id: lib, role: 'viewer', created_by: users.owner.id },
  ]).select('code, role');
  assert.ifError(inv.error);
  for (const i of inv.data) {
    const who = i.role === 'editor' ? users.editor : users.viewer;
    const r = await who.c.rpc('accept_invite', { invite_code: i.code });
    assert.ifError(r.error);
  }
});

const payload = (over = {}) => ({
  client_id: crypto.randomUUID(), library_id: lib, platform: 'tiktok', platform_id: `7300${Math.floor(Math.random() * 1e12)}`,
  format: 'short', url: 'https://www.tiktok.com/@madeupcreator/video/7300000000000000001', caption: 'Made-up caption',
  author_handle: 'madeupcreator', stats: { views: 1000, likes: 50 }, tags: [{ kind: 'hook', name: 'question' }], ...over,
});

test('profile is created on sign-up', async () => {
  const { data, error } = await users.owner.c.from('profiles').select('display_name').eq('id', users.owner.id).single();
  assert.ifError(error);
  assert.equal(data.display_name, 'Test owner');
});

test('editor saves through the real API; a friend sees it live', async () => {
  const seen = new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('no realtime event in 20s')), 20000);
    const ch = users.viewer.c.channel(`t-${run}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'videos', filter: `library_id=eq.${lib}` }, (p) => {
        clearTimeout(t); users.viewer.c.removeChannel(ch); resolve(p.new);
      })
      .subscribe((status) => { if (status === 'SUBSCRIBED') saveNow(); });
  });
  let saved;
  async function saveNow() {
    const { data, error } = await users.editor.c.rpc('save_video', { p: payload() });
    assert.ifError(error);
    saved = data;
  }
  const row = await seen;
  assert.equal(row.id, saved);
});

test('viewer cannot save, outsider sees nothing', async () => {
  const v = await users.viewer.c.rpc('save_video', { p: payload() });
  assert.equal(v.error?.code, '42501');
  const o = await users.outsider.c.from('videos').select('id').eq('library_id', lib);
  assert.ifError(o.error);
  assert.equal(o.data.length, 0);
});

test('enrich-video answers for a member and refuses without login', async () => {
  const { data: id } = await users.editor.c.rpc('save_video', { p: payload({ platform: 'youtube', platform_id: 'abcDEF12345', format: 'long', url: 'https://www.youtube.com/watch?v=abcDEF12345', author_handle: undefined }) });
  const r = await users.editor.c.functions.invoke('enrich-video', { body: { videoId: id } });
  assert.ifError(r.error);
  assert.ok(Array.isArray(r.data.filled));
  const anon = await mk().functions.invoke('enrich-video', { body: { videoId: id } });
  assert.ok(anon.error, 'anonymous call should fail');
  const other = await users.outsider.c.functions.invoke('enrich-video', { body: { videoId: id } });
  assert.ok(other.error, 'outsider should get not found');
});

test('enrich-video fills YouTube details, stats and the channel (against a local YouTube stand-in)', { skip: !process.env.MOCK_YOUTUBE && 'set MOCK_YOUTUBE=1 with scripts/mock-youtube.mjs running' }, async () => {
  const { data: id, error } = await users.editor.c.rpc('save_video', { p: payload({ platform: 'youtube', platform_id: `yt${run}`, format: 'long', url: `https://www.youtube.com/watch?v=yt${run}`, author_handle: undefined, stats: undefined }) });
  assert.ifError(error);
  const r = await users.editor.c.functions.invoke('enrich-video', { body: { videoId: id } });
  assert.ifError(r.error);
  assert.deepEqual(r.data.filled.sort(), ['account', 'published_at', 'stats', 'thumbnail_url', 'title'], JSON.stringify(r.data));
  const { data: v } = await users.viewer.c.from('videos').select('title, thumbnail_url, accounts(display_name, url), video_stats(views, source)').eq('id', id).single();
  assert.equal(v.title, 'Made-up API title');
  assert.equal(v.accounts.display_name, 'Made Up Channel');
  assert.ok(v.video_stats.some((s) => s.source === 'api' && s.views === 424242));
});

test('daily tracking refreshes a tracked channel and raises an outlier alert (local YouTube stand-in)', { skip: !process.env.MOCK_YOUTUBE && 'needs MOCK_YOUTUBE=1' }, async () => {
  // The channel account exists from the enrich test above; track it
  const { data: acc } = await users.owner.c.from('accounts').select('id').eq('library_id', lib).eq('platform', 'youtube').single();
  assert.ok(acc, 'YouTube channel account should exist after enrich');
  const up = await users.owner.c.from('accounts').update({ tracked: true }).eq('id', acc.id);
  assert.ifError(up.error);
  const bad = await fetch(`${URL_}/functions/v1/track-accounts`, { method: 'POST', headers: { Authorization: `Bearer ${ANON}`, 'x-cron-secret': 'wrong' } });
  assert.equal(bad.status, 403, 'wrong secret is refused');
  const r = await fetch(`${URL_}/functions/v1/track-accounts`, { method: 'POST', headers: { Authorization: `Bearer ${ANON}`, 'x-cron-secret': 'test-cron-secret-not-real-0001' } });
  const report = await r.json();
  assert.equal(r.status, 200, JSON.stringify(report));
  assert.ok(report.channels >= 1, JSON.stringify(report));
  assert.ok(report.posts >= 7, 'earlier test runs may track the same made-up channel');
  const { data: tracked } = await users.viewer.c.from('videos').select('platform_id, source, format').eq('library_id', lib).eq('source', 'tracked');
  assert.equal(tracked.length, 7);
  assert.ok(tracked.every((t) => t.format === 'short'));
  const { data: alerts } = await users.viewer.c.from('alerts').select('ratio, videos(platform_id)').eq('library_id', lib);
  assert.ok(alerts.some((a) => a.videos.platform_id === 'trk00006xx' && Number(a.ratio) >= 3), JSON.stringify(alerts));
  const { data: snap } = await users.viewer.c.from('account_snapshots').select('followers').eq('account_id', acc.id);
  assert.equal(snap[0]?.followers, 48200);
});

// ---------- v0.3 ----------
test('v0.3: a YouTube @name account finds its channel and merges with the same channel (local stand-in)', { skip: !process.env.MOCK_YOUTUBE && 'needs MOCK_YOUTUBE=1' }, async () => {
  const lib2 = crypto.randomUUID();
  assert.ifError((await users.owner.c.from('libraries').insert({ id: lib2, name: `V03 ${run}`, owner_id: users.owner.id })).error);
  const { data: a, error } = await users.owner.c.from('accounts').insert({ library_id: lib2, platform: 'youtube', handle: '@madeupchannel', url: 'https://www.youtube.com/@madeupchannel', tracked: true }).select('id').single();
  assert.ifError(error);
  const r = await users.owner.c.functions.invoke('enrich-video', { body: { accountId: a.id } });
  assert.ifError(r.error);
  assert.equal(r.data.ok, true, JSON.stringify(r.data));
  const { data: acc } = await users.owner.c.from('accounts').select('handle, platform_account_id, display_name, url, last_error').eq('id', a.id).single();
  assert.equal(acc.platform_account_id, 'UCmadeup0000000000000000');
  assert.equal(acc.display_name, 'Made Up Channel');
  assert.equal(acc.url, 'https://www.youtube.com/@madeupchannel');
  const { data: snap } = await users.owner.c.from('account_snapshots').select('followers').eq('account_id', a.id);
  assert.equal(snap[0]?.followers, 48200);
  // An unknown @name is stored as a clear problem, not a crash
  const { data: b } = await users.owner.c.from('accounts').insert({ library_id: lib2, platform: 'youtube', handle: '@nosuchchannel', url: 'https://www.youtube.com/@nosuchchannel', tracked: true }).select('id').single();
  const r2 = await users.owner.c.functions.invoke('enrich-video', { body: { accountId: b.id } });
  assert.equal(r2.data.ok, false);
  const { data: bad } = await users.owner.c.from('accounts').select('last_error').eq('id', b.id).single();
  assert.match(bad.last_error, /no channel/);
  // A viewer of another library can't touch these accounts
  const r3 = await users.outsider.c.functions.invoke('enrich-video', { body: { accountId: a.id } });
  assert.equal(r3.data?.ok ?? false, false);
  await users.owner.c.from('libraries').delete().eq('id', lib2);
});

test('v0.3: Instagram tracking reads Reels, followers and raises an outlier alert (local Graph API stand-in)', { skip: !process.env.MOCK_YOUTUBE && 'needs MOCK_YOUTUBE=1' }, async () => {
  const lib3 = crypto.randomUUID();
  assert.ifError((await users.owner.c.from('libraries').insert({ id: lib3, name: `IG ${run}`, owner_id: users.owner.id })).error);
  const { data: ok } = await users.owner.c.from('accounts').insert({ library_id: lib3, platform: 'instagram', handle: 'madeup.reels', url: 'https://www.instagram.com/madeup.reels/', tracked: true }).select('id').single();
  const { data: personal } = await users.owner.c.from('accounts').insert({ library_id: lib3, platform: 'instagram', handle: 'madeup.personal', url: 'https://www.instagram.com/madeup.personal/', tracked: true }).select('id').single();
  const check = await users.owner.c.functions.invoke('enrich-video', { body: { accountId: ok.id } });
  assert.equal(check.data.ok, true, JSON.stringify(check.data));
  const r = await fetch(`${URL_}/functions/v1/track-accounts`, { method: 'POST', headers: { Authorization: `Bearer ${ANON}`, 'x-cron-secret': 'test-cron-secret-not-real-0001' } });
  const report = await r.json();
  assert.equal(r.status, 200, JSON.stringify(report));
  assert.ok(report.instagram >= 1, JSON.stringify(report));
  const { data: posts } = await users.owner.c.from('videos').select('platform_id, url, caption, source, video_stats(views, likes)').eq('library_id', lib3);
  assert.equal(posts.length, 7, 'Reels only, the photo is skipped');
  assert.ok(posts.every((p) => p.source === 'tracked' && p.url.startsWith('https://www.instagram.com/reel/')));
  assert.ok(posts.some((p) => p.platform_id === 'Cdemo6reel' && p.video_stats.some((s) => s.views === 50000)));
  const { data: alerts } = await users.owner.c.from('alerts').select('ratio, videos(platform_id)').eq('library_id', lib3);
  assert.ok(alerts.some((a) => a.videos.platform_id === 'Cdemo6reel' && Number(a.ratio) >= 3), JSON.stringify(alerts));
  const { data: accs } = await users.owner.c.from('accounts').select('handle, display_name, last_checked_at, last_error, account_snapshots(followers)').eq('library_id', lib3);
  const good = accs.find((a) => a.handle === 'madeup.reels'); const bad = accs.find((a) => a.handle === 'madeup.personal');
  assert.equal(good.display_name, 'Made Up Reels');
  assert.ok(good.account_snapshots.some((s) => s.followers === 7300));
  assert.equal(good.last_error, null);
  assert.ok(bad.last_checked_at && /Business or Creator/.test(bad.last_error), JSON.stringify(bad));
  await users.owner.c.from('libraries').delete().eq('id', lib3);
});
