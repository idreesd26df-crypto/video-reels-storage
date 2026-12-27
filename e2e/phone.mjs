// v0.4 phone screens in real Chromium (Docker) at phone size, with made-up data in local Supabase and the local functions.
import http from 'node:http';
import { readFileSync, mkdirSync, existsSync, createReadStream, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createClient } from '@supabase/supabase-js';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const out = join(here, 'out', 'phone'); mkdirSync(out, { recursive: true });
const SB_URL = 'http://127.0.0.1:54321';
const ANON = process.env.SUPABASE_ANON_KEY;
if (!ANON) throw new Error('Set SUPABASE_ANON_KEY');
const results = [];
const check = (ok, what, extra = '') => { results.push({ ok, what }); console.log(`${ok ? 'PASS' : 'FAIL'}: ${what}${extra ? ' ' + extra : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const run = Date.now().toString(36);
const pw = 'made-up-password-1';

async function user(name) {
  const c = createClient(SB_URL, ANON, { auth: { persistSession: false } });
  const email = `${name.toLowerCase().replace(/\s/g, '')}-${run}@example.com`;
  const { data, error } = await c.auth.signUp({ email, password: pw, options: { data: { display_name: name } } });
  if (error) throw error;
  return { c, email, id: data.user.id };
}
const owner = await user('Alex Demo');
const friend = await user('Sam Demo');
const lib = crypto.randomUUID();
await owner.c.from('libraries').insert({ id: lib, name: 'Kitchen gadgets swipe file', owner_id: owner.id }).throwOnError();
const { data: inv } = await owner.c.from('invites').insert({ library_id: lib, role: 'editor', created_by: owner.id }).select('code').single().throwOnError();
await friend.c.rpc('accept_invite', { invite_code: inv.code }).throwOnError();
await owner.c.from('folders').insert([{ library_id: lib, name: 'Best hooks' }, { library_id: lib, name: 'To remake' }]).throwOnError();
for (const [kind, name] of [['hook', 'POV'], ['hook', 'question'], ['format', 'green screen'], ['format', 'listicle'], ['product', 'Mini blender']]) {
  await owner.c.from('tags').insert({ library_id: lib, kind, name }).throwOnError();
}
// Friends' phone saves waiting in the Inbox
const inboxSeed = [
  ['tiktok', `74100000000000${run.slice(-5).replace(/\D/g, '1').padStart(5, '1')}`, 'POV: the garlic press that went viral', 'share', friend],
  ['instagram', `Cphone${run.slice(-4)}A`, null, 'telegram', friend],
  ['youtube', `ph${run.slice(-6)}xyz`.slice(0, 11), '3 kitchen gadgets under $20', 'shortcut', owner],
];
for (const [platform, pid, title, via, who] of inboxSeed) {
  const url = platform === 'tiktok' ? `https://www.tiktok.com/@gadgetguru_demo/video/${pid}` : platform === 'instagram' ? `https://www.instagram.com/reel/${pid}/` : `https://www.youtube.com/shorts/${pid}`;
  const { data } = await who.c.rpc('save_link', { p: { library_id: lib, platform, platform_id: pid, format: 'short', url, saved_via: via } }).throwOnError();
  if (title) await who.c.from('videos').update({ title }).eq('id', data.video_id).throwOnError();
}
await friend.c.from('comments').insert({ library_id: lib, video_id: (await owner.c.from('videos').select('id').eq('library_id', lib).limit(1).single()).data.id, user_id: friend.id, body: 'Copy the first second of this one.' }).throwOnError();

// Serve the built web app
const webDist = join(root, 'apps/web/dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
const web = http.createServer((req, res) => {
  let p = new URL(req.url, 'http://x').pathname; if (p === '/') p = '/index.html';
  const f = join(webDist, p);
  if (!f.startsWith(webDist) || !existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': types[extname(f)] ?? 'application/octet-stream' });
  createReadStream(f).pipe(res);
}).listen(5175, '127.0.0.1');
const APP = 'http://127.0.0.1:5175';

execSync('docker rm -f vl-chrome-phone >/dev/null 2>&1 || true');
execSync(['docker run -d --name vl-chrome-phone --network host --shm-size=1g -v /tmp:/tmp/host --entrypoint chromium-browser zenika/alpine-chrome:with-node',
  '--headless=new --no-sandbox --disable-gpu --disable-dev-shm-usage --remote-debugging-port=9224 --remote-debugging-address=127.0.0.1 --user-data-dir=/tmp/p3 about:blank'].join(' '));
let browser;
for (let i = 0; i < 30 && !browser; i++) { try { browser = await chromium.connectOverCDP('http://127.0.0.1:9224'); } catch { await sleep(500); } }
if (!browser) throw new Error('Chromium did not start');
const errors = [];
const shot = async (page, name) => {
  for (let i = 0; i < 4; i++) {
    await sleep(400 + i * 600);
    try { await page.screenshot({ path: join(out, `${name}.png`), animations: 'disabled', timeout: 10000 }); return; } catch (e) { if (i === 3) console.log(`(screenshot ${name} failed: ${e.message.split('\n')[0]})`); }
  }
};
async function phone(u, label, colorScheme = 'light') {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme,
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36' });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: APP });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${label}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|ERR_|net::|Failed to load resource|tiktok|instagram|youtube/i.test(m.text())) errors.push(`${label} console: ${m.text()}`); });
  await page.goto(APP);
  await page.getByLabel('Project URL').fill(SB_URL);
  await page.getByLabel('Public (anon) key').fill(ANON);
  await page.getByRole('button', { name: 'Connect' }).click();
  await page.getByLabel('Email').fill(u.email);
  await page.getByLabel('Password').fill(pw);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.locator('.tabbar').waitFor({ timeout: 15000 });
  return { ctx, page };
}
const videosNow = async () => (await owner.c.from('videos').select('id, platform_id, folder_id, in_inbox, archived_at, saved_via, video_tags(tags(name))').eq('library_id', lib)).data;

try {
  const { ctx, page } = await phone(owner, 'owner');
  check(await page.locator('.tabbar').isVisible() && !(await page.locator('.sidebar').isVisible()), 'phone layout: bottom tab bar instead of the sidebar');

  // App can be installed: manifest with a Share target, and a working service worker
  const man = await (await fetch(`${APP}/manifest.webmanifest`)).json();
  check(man.share_target?.params?.text === 'share_text' && man.display === 'standalone' && man.icons.some((i) => i.purpose === 'maskable'), 'manifest: installable, with a Share target and a maskable icon');
  const sw = await page.evaluate(async () => { const r = await Promise.race([navigator.serviceWorker.ready, new Promise((res) => setTimeout(() => res(null), 8000))]); return !!r?.active; });
  check(sw, 'service worker is active (opens offline, shows push)');

  // Inbox with friends' saves
  await page.goto(`${APP}/#/inbox`);
  await page.locator('.swipe-card').waitFor({ timeout: 15000 });
  check(/3 to sort/.test(await page.locator('.page-head').textContent()), 'Inbox lists the 3 phone saves waiting to be sorted');
  await shot(page, '50-inbox-cards');

  // Swipe right on the top card files it
  const box = await page.locator('.swipe-card').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + 120); await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(box.x + box.width / 2 + i * 25, box.y + 120);
  await shot(page, '51-inbox-swiping');
  await page.mouse.up();
  await page.getByRole('dialog').waitFor({ timeout: 5000 });
  await page.getByRole('button', { name: 'Best hooks' }).click();
  await page.getByText('Filed in Best hooks').waitFor({ timeout: 8000 });
  let vids = await videosNow();
  check(vids.filter((v) => v.folder_id && !v.in_inbox).length === 1, 'swiping right and picking a folder files the video and takes it out of the Inbox');
  // Archive, then undo
  await page.getByRole('button', { name: 'Archive', exact: true }).last().click();
  await page.getByRole('button', { name: 'Undo' }).waitFor();
  vids = await videosNow();
  check(vids.filter((v) => v.archived_at).length === 1, 'Archive takes the next one out');
  await page.getByRole('button', { name: 'Undo' }).click();
  await sleep(800);
  vids = await videosNow();
  check(vids.filter((v) => v.archived_at).length === 0, 'Undo puts it back in the Inbox');
  // Up = pipeline
  await page.getByRole('button', { name: 'Pipeline', exact: true }).last().click();
  await page.getByText('Added to the pipeline').waitFor({ timeout: 8000 });
  const { data: pipe } = await owner.c.from('pipeline_items').select('id').eq('library_id', lib);
  check(pipe.length === 1, 'the Pipeline button adds the video as a pipeline card');

  // List view: tag several at once
  await page.getByRole('radio', { name: 'List' }).click();
  await page.locator('.inbox-list li').first().waitFor();
  await page.getByLabel('Select all').check();
  await page.getByRole('button', { name: 'Tag' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'green screen' }).click();
  await page.getByRole('button', { name: 'Apply tags' }).click();
  await page.getByText(/Tagged \d video/).waitFor({ timeout: 8000 });
  vids = await videosNow();
  check(vids.filter((v) => v.in_inbox).every((v) => v.video_tags.some((t) => t.tags.name === 'green screen')), 'list view tags every selected Inbox video at once');
  await shot(page, '52-inbox-list');

  // Share target: Android hands the shared text to the app as ?share_text=
  const ytId = `sh${run.slice(-7)}ab`.slice(0, 11);
  await page.goto(`${APP}/?share_title=Look&share_text=${encodeURIComponent(`Check this out https://youtu.be/${ytId}?si=tracking`)}`);
  await page.getByRole('heading', { name: 'Save a video' }).waitFor({ timeout: 15000 });
  check((await page.getByLabel('Video link').inputValue()).includes(ytId), 'a Share opens the save screen with the shared link filled in');
  check(await page.getByText('YouTube video', { exact: true }).isVisible(), 'the save screen says what kind of link it found');
  await shot(page, '53-save-from-share');
  await page.getByRole('button', { name: 'Save to Inbox' }).click();
  await page.getByText(/Saved to the Inbox in Kitchen gadgets swipe file/).waitFor({ timeout: 15000 });
  vids = await videosNow();
  check(vids.some((v) => v.platform_id === ytId && v.in_inbox && v.saved_via === 'share'), 'one tap saves it to the Inbox, marked as shared');
  await shot(page, '54-saved');

  // Paste a copied link; the same link again says who saved it
  await page.evaluate((t) => navigator.clipboard.writeText(t), `https://www.youtube.com/watch?v=${ytId}`);
  await page.getByRole('button', { name: 'Paste copied link' }).click();
  check((await page.getByLabel('Video link').inputValue()).includes(ytId), 'Paste copied link fills in the copied link');
  await page.getByRole('button', { name: 'Save to Inbox' }).click();
  await page.getByText(/Already in Kitchen gadgets swipe file, saved by Alex Demo/).waitFor({ timeout: 15000 });
  check(true, 'saving the same video again says who saved it and when');

  // Details: folder and tags, remembered for next time
  const tt = `7420000000000${String(Date.now()).slice(-6)}`;
  await page.getByLabel('Video link').fill(`https://www.tiktok.com/@made.up/video/${tt}`);
  await page.getByRole('button', { name: 'Add folder, tags and a note' }).click();
  await page.getByLabel('Folder').selectOption({ label: 'To remake' });
  await page.getByRole('button', { name: 'POV', exact: true }).click();
  await page.getByLabel('Note').fill('Copy the zoom at the start');
  await shot(page, '55-save-details');
  await page.getByRole('button', { name: 'Save with details' }).click();
  await page.getByText(/Saved to the Inbox|saved/i).first().waitFor({ timeout: 15000 });
  await sleep(500);
  vids = await videosNow();
  const det = vids.find((v) => v.platform_id === tt);
  check(!!det && det.folder_id && !det.in_inbox && det.video_tags.some((t) => t.tags.name === 'POV'), 'saving with details files it in the folder with its tag');

  // Offline: the save waits on the phone, then goes out when the phone is back online
  const off = `7430000000000${String(Date.now()).slice(-6)}`;
  await ctx.setOffline(true);
  await page.getByLabel('Video link').fill(`https://www.tiktok.com/@made.up/video/${off}`);
  await page.getByRole('button', { name: /Save (to Inbox|with details)/ }).click();
  await page.getByText(/No connection/).waitFor({ timeout: 8000 });
  check(await page.evaluate(() => JSON.parse(localStorage.getItem('vl-offline-saves') ?? '[]').length) === 1, 'with no connection the save waits on the phone');
  await ctx.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.getByText(/1 save made offline went to the library/).waitFor({ timeout: 15000 }).then(() => check(true, 'back online, the waiting save goes to the library'), () => check(false, 'back online, the waiting save goes to the library'));
  vids = await videosNow();
  check(vids.some((v) => v.platform_id === off), 'the offline save is in the library');

  // Activity feed
  await page.goto(`${APP}/#/activity`);
  await page.locator('.activity-list li').first().waitFor({ timeout: 10000 });
  const feed = await page.locator('.activity-list').textContent();
  check(/Sam Demo saved from Share/.test(feed) && /Sam Demo commented/.test(feed) && /Alex Demo tagged "green screen"/.test(feed), 'activity shows friends\' saves, comments and tags');
  await shot(page, '56-activity');

  // Study mode
  await page.goto(`${APP}/#/study`);
  await page.locator('.study-item').first().waitFor({ timeout: 10000 });
  const src = await page.locator('.study-item iframe').first().getAttribute('src').catch(() => null);
  check(!!src && /^https:\/\/(www\.youtube-nocookie\.com\/embed|www\.tiktok\.com\/embed\/v2|www\.instagram\.com\/reel\/)/.test(src), 'study mode plays the visible video from its official embed', src ?? '');
  await shot(page, '57-study');

  // Phone settings: save key, Telegram code, push switch
  await page.goto(`${APP}/#/settings`);
  await page.getByRole('button', { name: 'Make a key' }).click();
  const key = await page.getByTestId('new-save-key').textContent({ timeout: 8000 });
  check(/^vlk_[0-9a-f]{48}$/.test(key), 'Settings makes a save key and shows it once');
  const r = await fetch(`${SB_URL}/functions/v1/quick-save?format=text`, { method: 'POST', headers: { 'x-save-key': key, 'Content-Type': 'application/json' }, body: JSON.stringify({ text: `https://www.youtube.com/shorts/${`ky${run.slice(-7)}cd`.slice(0, 11)}`, saved_via: 'shortcut' }) });
  check(r.ok && /^Saved to the Inbox/.test(await r.text()), 'that key works the way the iPhone Shortcut uses it');
  await page.getByRole('button', { name: 'Link Telegram' }).click();
  check(/\/start [A-F0-9]{10}/.test(await page.locator('code.key-box').last().textContent()), 'Link Telegram shows a one-time code to send the bot');
  const pushShown = await page.getByRole('checkbox', { name: 'Outlier alerts', exact: true }).waitFor({ state: 'attached', timeout: 8000 }).then(() => true, () => false);
  const pushInfo = await page.evaluate(() => ({ sw: 'serviceWorker' in navigator, pm: 'PushManager' in window, n: 'Notification' in window }));
  if (!pushShown) { await page.locator('.card', { hasText: 'Push alerts on this device' }).scrollIntoViewIfNeeded().catch(() => {}); await shot(page, 'fail-push'); pushInfo.text = await page.locator('.card', { hasText: 'Push alerts on this device' }).textContent().catch(() => 'no card'); }
  check(pushShown, 'the push alerts switch shows on a browser that supports push', JSON.stringify(pushInfo));
  await page.locator('.card', { hasText: 'Save keys' }).scrollIntoViewIfNeeded();
  await shot(page, '58-settings-phone');

  // iPhone setup guide
  await page.goto(`${APP}/#/phone-setup`);
  await page.getByRole('tab', { name: 'iPhone' }).click();
  check(await page.getByText('Back Tap:').isVisible() && await page.getByText(/Action button/).first().isVisible(), 'the setup guide covers the Share Shortcut, Back Tap and the Action button');
  await shot(page, '59-phone-setup-iphone');
  await page.getByRole('tab', { name: 'Android' }).click();
  await shot(page, '60-phone-setup-android');

  // Import from a made-up TikTok data download
  writeFileSync('/tmp/made-up-tiktok-export.json', JSON.stringify({ Activity: { 'Favorite Videos': { FavoriteVideoList: [
    { Date: '2026-12-01 10:00:00', Link: `https://www.tiktokv.com/share/video/7450000000000${String(Date.now()).slice(-6)}/` },
    { Date: '2026-12-02 10:00:00', Link: `https://www.tiktok.com/@made.up/video/7460000000000${String(Date.now()).slice(-6)}/` },
  ] } } }));
  await page.goto(`${APP}/#/import`);
  await page.locator('input[type=file]').setInputFiles('/tmp/made-up-tiktok-export.json');
  await page.getByText('Found 2 video links.').waitFor({ timeout: 10000 });
  await page.getByRole('button', { name: 'Import to the Inbox' }).click();
  await page.getByText(/2 new videos are in the Inbox/).waitFor({ timeout: 20000 }).then(() => check(true, 'importing a TikTok data download puts its favourites in the Inbox'), () => check(false, 'importing a TikTok data download puts its favourites in the Inbox'));
  await shot(page, '61-import');

  // Voice notes section in the video panel
  await page.goto(`${APP}/#/library`);
  await page.locator('.vcard-hit').first().click();
  await page.getByRole('dialog').waitFor();
  check(await page.getByRole('button', { name: 'Record a voice note' }).waitFor({ timeout: 10000 }).then(() => true, () => false), 'the video panel has voice notes');

  // Dark theme, phone size
  const dark = await phone(friend, 'friend-dark', 'dark');
  await dark.page.goto(`${APP}/#/inbox`);
  await dark.page.locator('.swipe-card, .inbox-list, .empty').first().waitFor({ timeout: 15000 });
  await shot(dark.page, '62-inbox-dark');
  await dark.page.goto(`${APP}/#/save`);
  await dark.page.getByRole('heading', { name: 'Save a video' }).waitFor();
  await shot(dark.page, '63-save-dark');
  await dark.page.goto(`${APP}/#/more`);
  await dark.page.locator('.more-list').waitFor();
  await shot(dark.page, '64-more-dark');

  // Desktop still has the sidebar, now with Inbox and Activity
  const desk = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const dp = await desk.newPage();
  await dp.goto(APP);
  await dp.getByLabel('Project URL').fill(SB_URL); await dp.getByLabel('Public (anon) key').fill(ANON);
  await dp.getByRole('button', { name: 'Connect' }).click();
  await dp.getByLabel('Email').fill(owner.email); await dp.getByLabel('Password').fill(pw);
  await dp.getByRole('button', { name: 'Sign in' }).click();
  await dp.locator('.sidebar').waitFor();
  check(await dp.locator('.nav a', { hasText: 'Inbox' }).isVisible() && !(await dp.locator('.tabbar').isVisible()), 'on a computer the sidebar has Inbox and Activity, no tab bar');
  await dp.goto(`${APP}/#/inbox`); await dp.locator('.page-head').waitFor(); await shot(dp, '65-inbox-desktop');
} catch (e) {
  check(false, `unexpected error: ${e.message.split('\n')[0]}`, (e.stack ?? '').split('\n').find((l) => l.includes('phone.mjs')) ?? '');
  let n = 0; for (const c of browser.contexts()) for (const pg of c.pages()) await pg.screenshot({ path: join(out, `fail-${n++}.png`) }).catch(() => {});
} finally {
  check(errors.length === 0, 'no page errors in the browser console', errors.slice(0, 5).join(' | '));
  await browser?.close().catch(() => {});
  execSync('docker rm -f vl-chrome-phone >/dev/null 2>&1 || true');
  web.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
