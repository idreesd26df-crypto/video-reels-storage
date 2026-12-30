// Web app browser test: made-up data in local Supabase, real Chromium (Docker), screenshots in light and dark.
import http from 'node:http';
import { readFileSync, mkdirSync, existsSync, createReadStream } from 'node:fs';
import { execSync } from 'node:child_process';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createClient } from '@supabase/supabase-js';
import { buildForLocalSupabase } from './build-local.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const out = join(here, 'out', 'web'); mkdirSync(out, { recursive: true });
const SB_URL = 'http://127.0.0.1:54321';
const ANON = process.env.SUPABASE_ANON_KEY ?? readFileSync(join(root, '.env.local'), 'utf8').match(/SUPABASE_ANON_KEY=(.*)/)[1].trim();
buildForLocalSupabase({ sbUrl: SB_URL, anon: ANON });
const results = [];
const check = (ok, what, extra = '') => { results.push({ ok, what }); console.log(`${ok ? 'PASS' : 'FAIL'}: ${what}${extra ? ' ' + extra : ''}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- Made-up seed data ----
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

const seed = [
  ['tiktok', 'gadgetguru_demo', '3 gadgets under $20 that fixed my kitchen', 'question', 'listicle', 182000],
  ['tiktok', 'gadgetguru_demo', 'POV: you finally found the perfect garlic press', 'pov', 'demo', 1240000],
  ['instagram', 'homefinds_demo', 'Stop buying this, buy this instead', 'contrarian', 'comparison', 56000],
  ['youtube', null, 'This $9 tool saves me 10 minutes every morning', 'number', 'demo', 410000],
  ['tiktok', 'cozykitchen_demo', 'Unboxing the viral mini blender', 'curiosity', 'unboxing', 98000],
  ['instagram', 'homefinds_demo', 'Things in my kitchen that just make sense', 'list', 'listicle', 23000],
  ['youtube', null, "I tested 5 vegetable choppers so you don't have to", 'number', 'comparison', 760000],
  ['tiktok', 'cozykitchen_demo', 'Rating kitchen gadgets from TikTok Shop', 'question', 'review', 13000],
];
const ids = [];
for (const [i, [platform, handle, caption, hook, format, views]] of seed.entries()) {
  const pid = platform === 'tiktok' ? `73000000000000${String(i).padStart(5, '0')}` : platform === 'youtube' ? `demo${String(i).padStart(7, '0')}` : `Cdemo${i}XYZ`;
  const url = platform === 'tiktok' ? `https://www.tiktok.com/@${handle}/video/${pid}` : platform === 'youtube' ? `https://www.youtube.com/shorts/${pid}` : `https://www.instagram.com/reel/${pid}/`;
  const { data } = await owner.c.rpc('save_video', { p: {
    library_id: lib, platform, platform_id: pid, format: 'short', url, caption, author_handle: handle, client_id: crypto.randomUUID(),
    published_at: new Date(Date.now() - (i + 1) * 86400000).toISOString(),
    stats: { views, likes: Math.round(views / 11), comments: Math.round(views / 300) }, tags: [{ kind: 'hook', name: hook }, { kind: 'format', name: format }],
  } }).throwOnError();
  ids.push(data);
}
// A tracked competitor with five usual posts and one outlier, so an alert appears
await owner.c.from('accounts').update({ tracked: true }).eq('library_id', lib).eq('handle', 'gadgetguru_demo').throwOnError();
await owner.c.rpc('record_profile_snapshot', { p: { library_id: lib, platform: 'tiktok', handle: 'gadgetguru_demo', followers: 48200,
  items: [12000, 15000, 9000, 14000, 11000].map((v, i) => ({ platform_id: `7310000000000000${i}`, url: `https://www.tiktok.com/@gadgetguru_demo/video/7310000000000000${i}`, views: v })) } }).throwOnError();
await owner.c.rpc('record_profile_snapshot', { p: { library_id: lib, platform: 'tiktok', handle: 'gadgetguru_demo',
  items: [{ platform_id: '73100000000000099', url: 'https://www.tiktok.com/@gadgetguru_demo/video/73100000000000099', views: 96000 }] } }).throwOnError();
const { data: prod } = await owner.c.from('products').insert({ library_id: lib, name: 'Mini blender bottle', price: 24.99, currency: 'USD', commission_pct: 15, shop_name: 'Demo Home Store' }).select('id').single().throwOnError();
await owner.c.from('products').insert({ library_id: lib, name: 'Vegetable chopper pro', price: 18.5, currency: 'USD', commission_pct: 20 }).throwOnError();
await owner.c.from('video_products').insert({ library_id: lib, video_id: ids[4], product_id: prod.id }).throwOnError();
await owner.c.from('folders').insert([{ library_id: lib, name: 'Best hooks' }, { library_id: lib, name: 'To remake' }]).throwOnError();
const today = new Date(); const d = (n) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + n).toISOString().slice(0, 10);
await owner.c.from('pipeline_items').insert([
  { library_id: lib, title: 'Remake: 3 gadgets under $20', stage: 'scripted', due_date: d(2), video_id: ids[0], assignee_id: owner.id },
  { library_id: lib, title: 'Garlic press POV, our version', stage: 'saved', due_date: d(5) },
  { library_id: lib, title: 'Blender unboxing with product link', stage: 'made', due_date: d(1) },
  { library_id: lib, title: 'Chopper comparison', stage: 'posted', due_date: d(-3) },
  { library_id: lib, title: 'Weekly gadget roundup', stage: 'saved' },
]).throwOnError();
await owner.c.from('comments').insert({ library_id: lib, video_id: ids[1], user_id: owner.id, body: 'The first second is the whole trick. Copy the zoom on the press.' }).throwOnError();
await owner.c.from('breakdowns').insert({ library_id: lib, video_id: ids[1], created_by: owner.id, provider: 'gemini', hook: 'POV text over a close-up of garlic being crushed in one squeeze',
  structure: 'Close-up problem shot\nOne squeeze reveal\nSide by side with a knife\nPrice and link', cta: 'Link in bio', why_it_worked: 'The result shows in the first second, and the side by side proves it.' }).throwOnError();
const { data: alerts } = await owner.c.from('alerts').select('id').eq('library_id', lib);
check((alerts?.length ?? 0) >= 1, 'seed: outlier alert created from tracked posts');

// ---- Serve the built web app ----
const webDist = join(root, 'apps/web/dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const web = http.createServer((req, res) => {
  let p = new URL(req.url, 'http://x').pathname; if (p === '/') p = '/index.html';
  const f = join(webDist, p);
  if (!f.startsWith(webDist) || !existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': types[extname(f)] ?? 'application/octet-stream' });
  createReadStream(f).pipe(res);
}).listen(5174, '127.0.0.1');

execSync('docker rm -f vl-chrome-web >/dev/null 2>&1 || true');
execSync(['docker run -d --name vl-chrome-web --network host --shm-size=1g --entrypoint chromium-browser zenika/alpine-chrome:with-node',
  '--headless=new --no-sandbox --disable-gpu --disable-dev-shm-usage --remote-debugging-port=9223 --remote-debugging-address=127.0.0.1 --user-data-dir=/tmp/p2 --window-size=1440,900 about:blank'].join(' '));
let browser;
for (let i = 0; i < 30 && !browser; i++) { try { browser = await chromium.connectOverCDP('http://127.0.0.1:9223'); } catch { await sleep(500); } }
if (!browser) throw new Error('Chromium did not start');
const ctx = browser.contexts()[0];
const errors = [];

async function openAs(u, label, c = ctx) {
  const page = await c.newPage();
  page.on('pageerror', (e) => errors.push(`${label}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|ERR_|net::/.test(m.text())) errors.push(`${label} console: ${m.text()}`); });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('http://127.0.0.1:5174/');
  await page.getByLabel('Email').fill(u.email);
  await page.getByLabel('Password').fill(pw);
  await page.getByRole('button', { name: 'Sign in' }).click();
  return page;
}
const shot = async (page, name) => {
  for (let i = 0; i < 4; i++) {
    await sleep(500 + i * 700);
    try { await page.screenshot({ path: join(out, `${name}.png`), animations: 'disabled', timeout: 10000 }); return; } catch (e) { if (i === 3) console.log(`(screenshot ${name} failed: ${e.message.split('\n')[0]})`); }
  }
};

try {
  // Sign-in screens, and Google sign-in up to Google's own page (no real Google account here)
  const gctx = await browser.newContext();
  const p0 = await gctx.newPage(); await p0.setViewportSize({ width: 1440, height: 900 });
  await p0.goto('http://127.0.0.1:5174/');
  await p0.getByRole('button', { name: 'Continue with Google' }).waitFor({ timeout: 10000 });
  check(true, 'opens straight on sign-in, and the Google button shows when the project has Google sign-in on');
  check(!(await p0.getByText(/Connect your library|Use a different library|Project URL/).count()) && await p0.getByLabel('Email').isVisible() && await p0.getByLabel('Password').isVisible(),
    'sign-in has email and password, and no connect form');
  await p0.goto('http://127.0.0.1:5174/#/invite/abcdef123456?c=eyJ1IjoiaHR0cHM6Ly9leGFtcGxlIn0');
  await p0.getByText('Sign in or create an account to join').waitFor({ timeout: 10000 });
  check(await p0.evaluate(() => location.hash) === '#/invite/abcdef123456', 'an older invite link with a connection part is cleaned to just the invite code');
  await shot(p0, '01-sign-in-google');
  let googleUrl = '';
  p0.on('request', (r) => { if (!googleUrl && r.url().startsWith('https://accounts.google.com/')) googleUrl = r.url(); });
  await p0.goto('http://127.0.0.1:5174/#/invite/abcdef123456');
  await p0.getByRole('button', { name: 'Continue with Google' }).click();
  for (let i = 0; i < 30 && !googleUrl; i++) await sleep(500);
  const g = googleUrl ? new URL(googleUrl) : null;
  check(!!g && g.searchParams.get('client_id') === 'made-up-client-id.apps.googleusercontent.com' && g.searchParams.get('redirect_to') === 'http://127.0.0.1:5174/',
    'Continue with Google goes through Supabase to Google with the right return address', googleUrl.slice(0, 200));
  await p0.goto('http://127.0.0.1:5174/?error=access_denied&error_description=Made-up%20refusal');
  check(await p0.evaluate(() => localStorage.getItem('vl-pending-invite')) === 'abcdef123456', 'an invite link is kept through the Google sign-in');
  await p0.getByText('Google sign-in failed: Made-up refusal').waitFor({ timeout: 10000 }).then(() => check(true, 'a refused Google sign-in shows a clear message'), () => check(false, 'a refused Google sign-in shows a clear message'));
  await gctx.close();

  const page = await openAs(owner, 'owner');
  await page.getByRole('heading', { name: 'Library' }).waitFor({ timeout: 15000 });
  await page.locator('.vcard').first().waitFor();
  check(await page.locator('.vcard').count() === 8, 'library shows the 8 saved videos (tracked posts hidden by default)');
  for (const theme of ['light', 'dark']) {
    await page.evaluate((t) => { document.documentElement.setAttribute('data-theme', t); }, theme);
    await shot(page, `10-library-${theme}`);
  }
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  await page.getByLabel('Search').fill('garlic');
  await page.locator('.vcard').nth(1).waitFor({ state: 'detached', timeout: 5000 }).catch(() => {}); // the list follows the typing a moment later
  check(await page.locator('.vcard').count() === 1, 'search narrows to 1');
  await page.getByLabel('Search').fill('');
  await page.getByLabel('Sort').selectOption('views');
  const firstTitle = await page.locator('.vcard-title').first().textContent();
  check(firstTitle?.includes('garlic'), 'sort by views puts the 1.2M video first');
  await page.getByLabel('Tag', { exact: true }).selectOption('format:comparison');
  check(await page.locator('.vcard').count() === 2, 'tag filter shows 2 comparison videos');
  await page.getByLabel('Tag', { exact: true }).selectOption('');
  await page.getByLabel('Show tracked posts').check();
  await page.locator('.vcard').nth(13).waitFor({ timeout: 10000 }).catch(() => {}); // they are read from the library now
  check(await page.locator('.vcard').count() === 14, 'showing tracked posts adds the 6 tracked ones');
  await page.getByLabel('Show tracked posts').uncheck();

  // Video panel
  await page.locator('.vcard-hit', { hasText: 'garlic press' }).click();
  await page.getByRole('dialog').waitFor();
  await page.getByText('Why it worked').waitFor();
  check(true, 'video panel opens with saved AI breakdown');
  await page.getByLabel('Tag name').fill('close-up');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('dialog').locator('.chip', { hasText: 'close-up' }).waitFor({ timeout: 5000 });
  check(true, 'adding a tag shows it on the video');
  await page.getByLabel('Comment', { exact: true }).fill('Agree, the zoom is key.');
  await page.getByRole('button', { name: 'Post comment' }).click();
  await page.getByText('Agree, the zoom is key.').waitFor({ timeout: 5000 });
  check(true, 'posting a comment shows it');
  await shot(page, '11-video-panel-light');
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await shot(page, '11-video-panel-dark');
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  await page.getByRole('button', { name: 'Close', exact: true }).click();

  // Other pages
  const pagesToShoot = [['accounts', 'Competitors'], ['alerts', 'Outlier alerts'], ['pipeline', 'Pipeline'], ['calendar', 'Calendar'], ['products', 'Products'], ['members', 'Members'], ['settings', 'Settings']];
  for (const [path, heading] of pagesToShoot) {
    await page.goto(`http://127.0.0.1:5174/#/${path}`);
    await page.getByRole('heading', { name: heading, exact: true }).waitFor({ timeout: 10000 });
    await shot(page, `20-${path}-light`);
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    await shot(page, `20-${path}-dark`);
    await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  }
  await page.goto('http://127.0.0.1:5174/#/accounts');
  await page.getByText('48.2K').waitFor({ timeout: 5000 });
  check(true, 'competitors page shows followers from the profile snapshot');
  // v0.3: YouTube @name link and Instagram accounts (made-up API stand-in must be running)
  const track = async (link) => { await page.getByLabel('Track a competitor').fill(link); await page.getByRole('button', { name: 'Track', exact: true }).click(); };
  await track('https://www.youtube.com/@MadeUpChannel');
  await page.getByText('Made Up Channel').waitFor({ timeout: 15000 }).then(() => check(true, 'a YouTube @name link finds the channel and its name'), () => check(false, 'a YouTube @name link finds the channel and its name'));
  await track('instagram.com/madeup.reels');
  await page.getByText('Made Up Reels').waitFor({ timeout: 15000 }).then(() => check(true, 'an Instagram Business account is checked and named'), () => check(false, 'an Instagram Business account is checked and named'));
  await track('https://www.instagram.com/madeup.personal/');
  await page.getByText(/only those can be tracked/).first().waitFor({ timeout: 15000 }).then(() => check(true, 'a personal Instagram account shows why it cannot be tracked'), () => check(false, 'a personal Instagram account shows why it cannot be tracked'));
  await shot(page, '21-competitors-v03-light');
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
  await shot(page, '21-competitors-v03-dark');
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));
  await page.goto('http://127.0.0.1:5174/#/alerts');
  await page.locator('.alert-item').first().waitFor();
  check(await page.locator('.nav .count').count() === 1, 'unread alert count shows in the sidebar');
  await page.getByRole('button', { name: 'Mark all read' }).click();
  await page.locator('.nav .count').waitFor({ state: 'detached', timeout: 5000 });
  check(true, 'mark all read clears the count');

  // Pipeline drag and drop
  await page.goto('http://127.0.0.1:5174/#/pipeline');
  const card = page.locator('.kcard', { hasText: 'Weekly gadget roundup' });
  await card.waitFor();
  const target = page.locator('section.column[aria-label="Scripted"]');
  const a = await card.boundingBox(); const b = await target.boundingBox();
  await page.mouse.move(a.x + 20, a.y + 15); await page.mouse.down();
  await page.mouse.move(a.x + 40, a.y + 30, { steps: 4 });
  await page.mouse.move(b.x + b.width / 2, b.y + 80, { steps: 12 }); await page.mouse.up();
  await sleep(1200);
  const { data: moved } = await owner.c.from('pipeline_items').select('stage, version').eq('library_id', lib).eq('title', 'Weekly gadget roundup').single();
  check(moved?.stage === 'scripted' && moved.version === 2, 'dragging a card to Scripted saves the stage', JSON.stringify(moved));

  // Product create
  await page.goto('http://127.0.0.1:5174/#/products');
  await page.getByRole('button', { name: 'Add product' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Silicone lid set');
  await page.getByLabel('Price', { exact: true }).fill('12');
  await page.getByLabel('Commission %').fill('10');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByText('Silicone lid set').waitFor({ timeout: 5000 });
  check(await page.getByText('$1.20').count() >= 1, 'new product shows $1.20 earned per sale');

  // Members: invite link, friend joins
  await page.goto('http://127.0.0.1:5174/#/members');
  await page.getByRole('button', { name: 'Invite someone' }).click();
  await page.getByRole('radio', { name: 'Editor' }).check();
  await page.getByRole('button', { name: 'Create invite link' }).click();
  const link = await page.locator('.invite-list code').first().textContent();
  check(/#\/invite\/[0-9a-f]{24}$/.test(link ?? ''), 'invite link created');
  const ctx2 = await browser.newContext();
  const fpage = await openAs(friend, 'friend', ctx2);
  await fpage.getByRole('heading', { name: 'Create your first library' }).waitFor({ timeout: 10000 });
  await shot(fpage, '30-friend-first-library');
  // Same path as a friend coming back from Google sign-in with an invite kept
  await fpage.evaluate((code) => localStorage.setItem('vl-pending-invite', code), link.split('/').pop());
  await fpage.reload();
  await fpage.locator('.vcard').first().waitFor({ timeout: 15000 }).catch(async (e) => { await fpage.screenshot({ path: join(out, 'fail-friend.png') }); console.log('friend url', fpage.url()); throw e; });
  check(await fpage.locator('.vcard').count() === 8, 'friend joins through an invite kept across sign-in and sees the shared library');
  // Realtime: owner saves a new video, friend sees it without reloading
  await owner.c.rpc('save_video', { p: { library_id: lib, platform: 'tiktok', platform_id: '7399999999999999999', format: 'short', url: 'https://www.tiktok.com/@newcreator_demo/video/7399999999999999999',
    caption: 'Brand new save from the owner', client_id: crypto.randomUUID(), author_handle: 'newcreator_demo' } }).throwOnError();
  await fpage.getByText('Brand new save from the owner').waitFor({ timeout: 15000 }).then(() => check(true, 'friend sees the owner’s new save live'), () => check(false, 'friend sees the owner’s new save live'));
  await page.reload();
  await page.getByText('Sam Demo').waitFor({ timeout: 10000 });
  await page.getByRole('button', { name: 'Change what Sam Demo can open' }).click();
  await page.getByRole('radio', { name: 'Viewer' }).check();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByText('Access changed').waitFor({ timeout: 5000 });
  await fpage.reload();
  await fpage.locator('.vcard').first().waitFor({ timeout: 15000 });
  await fpage.locator('.vcard-hit').first().click();
  await fpage.getByRole('dialog').waitFor();
  const tagBoxes = await fpage.getByLabel('Tag name').count(); const commentBoxes = await fpage.getByLabel('Comment', { exact: true }).count();
  const { data: roleNow } = await owner.c.from('library_members').select('role').eq('library_id', lib).eq('user_id', friend.id).single();
  check(tagBoxes === 0 && commentBoxes === 1, 'viewer sees no edit controls but can comment', JSON.stringify({ tagBoxes, commentBoxes, role: roleNow?.role, title: await fpage.locator('.drawer-head h2').textContent() }));
  await shot(fpage, '31-viewer-video-panel');

  // Small screen
  await page.setViewportSize({ width: 420, height: 860 });
  await page.goto('http://127.0.0.1:5174/#/library');
  await page.locator('.vcard').first().waitFor();
  await shot(page, '40-library-mobile');
} catch (e) {
  check(false, `unexpected error: ${e.message.split('\n')[0]}`, (e.stack ?? '').split('\n').find((l) => l.includes('web.mjs')) ?? '');
  let n = 0; for (const c of browser.contexts()) for (const pg of c.pages()) await pg.screenshot({ path: join(out, `fail-${n++}.png`) }).catch(() => {});
} finally {
  check(errors.length === 0, 'no page errors in the browser console', errors.slice(0, 5).join(' | '));
  await browser?.close().catch(() => {});
  execSync('docker rm -f vl-chrome-web >/dev/null 2>&1 || true');
  web.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
