// Browser test: real Chromium (in Docker) with the built extension, local Supabase, made-up fixture pages.
// Prereqs: `npx supabase start`, Docker with zenika/alpine-chrome:with-node. Builds the apps against the local Supabase first.
import https from 'node:https';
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
const out = join(here, 'out'); mkdirSync(out, { recursive: true });
const SB_URL = 'http://127.0.0.1:54321';
const ANON = process.env.SUPABASE_ANON_KEY ?? readFileSync(join(root, '.env.local'), 'utf8').match(/SUPABASE_ANON_KEY=(.*)/)[1].trim();
buildForLocalSupabase({ sbUrl: SB_URL, anon: ANON, webAppUrl: 'http://127.0.0.1:5173' });
const fixtures = join(root, 'packages/core/test/fixtures');
const results = [];
const check = (ok, what, extra = '') => { results.push({ ok, what }); console.log(`${ok ? 'PASS' : 'FAIL'}: ${what}${extra && !ok ? ' ' + extra : ''}`); };

// 1. Fixture pages served under the real host names (mapped to this machine by Chromium only)
const pages = {
  'www.tiktok.com': { '/@madeupcreator/video/7300000000000000001': 'tiktok-video.html', '/@madeupcreator': 'tiktok-profile.html' },
  'www.youtube.com': { '/watch': 'youtube-watch.html' },
  'www.instagram.com': { '/reel/Cabc123XYZ/': 'instagram-reel.html' },
};
const fx = https.createServer({ key: readFileSync(join(here, 'certs/key.pem')), cert: readFileSync(join(here, 'certs/cert.pem')) }, (req, res) => {
  const host = (req.headers.host ?? '').split(':')[0];
  const path = new URL(req.url, 'https://x').pathname;
  if (host === 'www.youtube.com' && path === '/api/timedtext') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ events: [{ segs: [{ utf8: 'Made-up caption line one.' }] }, { segs: [{ utf8: 'And a made-up second line.' }] }] }));
  }
  const file = pages[host]?.[path];
  if (!file) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  let html = readFileSync(join(fixtures, file), 'utf8');
  // Give the made-up YouTube video a caption track on this test server
  if (file === 'youtube-watch.html') html = html.replace('ytInitialPlayerResponse = {', 'ytInitialPlayerResponse = {"captions":{"playerCaptionsTracklistRenderer":{"captionTracks":[{"baseUrl":"https://www.youtube.com/api/timedtext?v=abcDEF12345&lang=en","languageCode":"en"}]}},');
  res.end(html);
}).listen(8443, '127.0.0.1');

// 2. Web app (built) on http://127.0.0.1:5173
const webDist = join(root, 'apps/web/dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const web = http.createServer((req, res) => {
  let p = new URL(req.url, 'http://x').pathname; if (p === '/') p = '/index.html';
  const f = join(webDist, p);
  if (!f.startsWith(webDist) || !existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': types[extname(f)] ?? 'application/octet-stream' });
  createReadStream(f).pipe(res);
}).listen(5173, '127.0.0.1');

// 3. Chromium with the extension
const spki = readFileSync(join(here, 'certs/spki.txt'), 'utf8').trim();
const ext = join(root, 'apps/extension/.output/chrome-mv3');
execSync('docker rm -f vl-chrome >/dev/null 2>&1 || true');
execSync([
  'docker run -d --name vl-chrome --network host --shm-size=1g', `-v ${ext}:/ext:ro`, '--entrypoint chromium-browser zenika/alpine-chrome:with-node',
  '--headless=new --no-sandbox --disable-gpu --disable-dev-shm-usage --remote-debugging-port=9222 --remote-debugging-address=127.0.0.1',
  '--load-extension=/ext --disable-extensions-except=/ext --user-data-dir=/tmp/profile --window-size=1280,900',
  `"--host-resolver-rules=MAP www.tiktok.com:443 127.0.0.1:8443, MAP www.youtube.com:443 127.0.0.1:8443, MAP www.instagram.com:443 127.0.0.1:8443"`,
  `--ignore-certificate-errors-spki-list=${spki}`, 'about:blank',
].join(' '));
let browser;
for (let i = 0; i < 30 && !browser; i++) {
  try { browser = await chromium.connectOverCDP('http://127.0.0.1:9222'); } catch { await new Promise((r) => setTimeout(r, 500)); }
}
if (!browser) throw new Error('Chromium did not start');
const ctx = browser.contexts()[0];

try {
  let sw = ctx.serviceWorkers()[0] ?? await ctx.waitForEvent('serviceworker', { timeout: 15000 });
  const extId = new URL(sw.url()).host;
  check(!!extId, 'extension loads in Chromium');
  check(extId === 'aimilfijkimeccbcamhalplfhclaeehb', `extension has the fixed ID for Google sign-in (${extId})`);

  // Popup: straight to sign-in (the build carries the local library), create account, create library
  const run = Date.now().toString(36);
  const email = `e2e-${run}@example.com`;
  const popup = await ctx.newPage();
  await popup.setViewportSize({ width: 380, height: 640 });
  await popup.goto(`chrome-extension://${extId}/popup.html`);
  await popup.getByRole('heading', { name: 'Welcome back' }).waitFor({ timeout: 10000 });
  check(!(await popup.getByText(/Connect your library|Use a different library|Project URL/).count()), 'popup opens on sign-in with no connect form');
  await popup.screenshot({ path: join(out, '01-popup-sign-in.png') });
  await popup.getByRole('button', { name: 'Continue with Google' }).waitFor({ timeout: 10000 }).then(() => check(true, 'popup offers Continue with Google'), () => check(false, 'popup offers Continue with Google'));
  await popup.screenshot({ path: join(out, '01b-popup-sign-in-google.png') });
  await popup.getByRole('button', { name: /new here/i }).click();
  await popup.getByLabel('Your name').fill('E2E Tester');
  await popup.getByLabel('Email').fill(email);
  await popup.getByLabel('Password').fill('test-password-123');
  await popup.screenshot({ path: join(out, '02-popup-signup.png') });
  await popup.getByRole('button', { name: 'Create account' }).click();
  await popup.getByLabel('Library name').fill('Competitor swipe file');
  await popup.screenshot({ path: join(out, '03-popup-new-library.png') });
  await popup.getByRole('button', { name: 'Create library' }).click();
  await popup.getByText('No video on this page').waitFor({ timeout: 10000 });
  check(true, 'popup: sign up and create a library');
  await popup.screenshot({ path: join(out, '04-popup-no-video.png') });

  // Quick save from the on-page button on each platform
  for (const [name, url] of [
    ['TikTok', 'https://www.tiktok.com/@madeupcreator/video/7300000000000000001'],
    ['YouTube', 'https://www.youtube.com/watch?v=abcDEF12345'],
    ['Instagram', 'https://www.instagram.com/reel/Cabc123XYZ/'],
  ]) {
    const page = await ctx.newPage();
    await page.goto(url);
    const btn = page.locator('#vl-save-host button');
    await btn.waitFor({ timeout: 10000 });
    await btn.click();
    let text = '';
    try { await page.waitForFunction(() => /Saved|refused|library|error/i.test(document.querySelector('#vl-save-host')?.shadowRoot?.querySelector('button')?.textContent ?? ''), null, { timeout: 15000 }); } catch {}
    text = await btn.textContent();
    check(/^Saved to /.test(text ?? ''), `${name}: Save button saves (button said "${text}")`);
    await page.screenshot({ path: join(out, `05-save-${name.toLowerCase()}.png`) });
    await page.close();
  }

  // Check the rows in the database as that user
  const c = createClient(SB_URL, ANON, { auth: { persistSession: false } });
  await c.auth.signInWithPassword({ email, password: 'test-password-123' });
  const { data: yt } = await c.from('videos').select('transcript').eq('platform', 'youtube').maybeSingle();
  check(yt?.transcript === 'Made-up caption line one. And a made-up second line.', 'YouTube captions saved with the video', JSON.stringify(yt));

  // Popup save form on a video tab, light and dark
  const vt = await ctx.newPage();
  await vt.goto('https://www.tiktok.com/@madeupcreator/video/7300000000000000001');
  await vt.bringToFront();
  for (const scheme of ['light', 'dark']) {
    await popup.emulateMedia({ colorScheme: scheme });
    await popup.reload();
    await popup.getByRole('button', { name: /Save to/ }).waitFor({ timeout: 10000 }).catch(() => {});
    await popup.screenshot({ path: join(out, `07-popup-save-${scheme}.png`) });
  }
  const saveBtn = popup.getByRole('button', { name: /Save to/ });
  if (await saveBtn.count()) {
    check(true, 'popup reads the video on the active tab');
    await popup.getByLabel('Hook').fill('pov');
    await popup.getByLabel('Hook').press('Enter');
    await saveBtn.click();
    await popup.getByText(/Saved to Competitor swipe file/).waitFor({ timeout: 10000 });
    check(true, 'popup saves with a tag');
    await popup.getByRole('button', { name: 'Break it down' }).click();
    await popup.locator('.alert-error').waitFor({ timeout: 20000 }).catch(() => {});
    check(await popup.locator('.alert-error').count() === 1, 'AI breakdown with no AI set up shows a clear message, not a crash');
    await popup.screenshot({ path: join(out, '08-popup-saved-dark.png') });
  } else check(false, 'popup reads the video on the active tab');
  await popup.emulateMedia({ colorScheme: 'light' });

  // TikTok profile snapshot for a tracked creator
  const { data: acc } = await c.from('accounts').select('id').eq('handle', 'madeupcreator').single();
  await c.from('accounts').update({ tracked: true }).eq('id', acc.id);
  const prof = await ctx.newPage();
  await prof.goto('https://www.tiktok.com/@madeupcreator');
  let snaps = [];
  for (let i = 0; i < 20 && snaps.length === 0; i++) { await new Promise((r) => setTimeout(r, 1000)); ({ data: snaps } = await c.from('account_snapshots').select('followers').eq('account_id', acc.id)); snaps ??= []; }
  check(snaps.length === 1 && snaps[0].followers > 0, 'opening a tracked TikTok profile stores a follower snapshot', JSON.stringify(snaps));
  const { count: trackedPosts } = await c.from('videos').select('id', { count: 'exact', head: true }).eq('source', 'tracked');
  check((trackedPosts ?? 0) >= 1, `profile posts stored as tracked posts (${trackedPosts})`);
  await prof.close();

  // An outlier on the tracked creator: five usual posts and one far above them
  const base = 7300000000000000100n;
  await c.rpc('record_profile_snapshot', { p: { library_id: (await c.from('libraries').select('id').single()).data.id, platform: 'tiktok', handle: 'madeupcreator',
    items: [9000, 11000, 10000, 12000, 9500, 98000].map((v, i) => ({ platform_id: String(base + BigInt(i)), url: `https://www.tiktok.com/@madeupcreator/video/${base + BigInt(i)}`, views: v })) } });
  const { count: alertCount } = await c.from('alerts').select('id', { count: 'exact', head: true });
  check(alertCount === 1, `an outlier alert is created (${alertCount})`);

  // Alerts tab and settings tab
  await vt.close();
  await popup.bringToFront();
  for (const scheme of ['light', 'dark']) {
    await popup.emulateMedia({ colorScheme: scheme });
    await popup.reload();
    await popup.getByRole('tab', { name: /Alerts/ }).click();
    await popup.locator('.aitem').first().waitFor({ timeout: 10000 }).catch(() => {});
    if (scheme === 'light') {
      check(await popup.locator('.aitem').count() === 1, 'popup Alerts tab lists the outlier');
      const badge = await sw.evaluate(() => chrome.action.getBadgeText({}));
      check(badge === '1', `toolbar badge shows 1 unread alert (badge "${badge}")`);
    }
    await popup.screenshot({ path: join(out, `09-popup-alerts-${scheme}.png`) });
    await popup.getByRole('tab', { name: /Settings/ }).click();
    await popup.screenshot({ path: join(out, `10-popup-settings-${scheme}.png`) });
  }
  const { data: vids } = await c.from('videos').select('platform, platform_id, caption, accounts(handle), video_stats(views, likes)').eq('source', 'saved');
  check(vids?.length === 3, `3 videos stored (found ${vids?.length})`);
  const tt = vids?.find((v) => v.platform === 'tiktok');
  check(tt?.accounts?.handle === 'madeupcreator' && tt?.video_stats?.some((st) => st.views === 152345), 'TikTok row has creator and view count from the page');

  // Web app shows them
  const w = await ctx.newPage();
  await w.setViewportSize({ width: 1280, height: 900 });
  await w.goto('http://127.0.0.1:5173/');
  await w.getByLabel('Email').fill(email);
  await w.getByLabel('Password').fill('test-password-123');
  await w.getByRole('button', { name: 'Sign in' }).click();
  await w.locator('.vcard').first().waitFor({ timeout: 10000 });
  const cards = await w.locator('.vcard').count();
  check(cards === 3, `web app shows 3 saved videos (found ${cards})`);
  await w.screenshot({ path: join(out, '06-web-library.png') });
  await w.getByLabel('Search').fill('made-up caption for testing');
  check((await w.locator('.vcard').count()) === 1, 'web app search narrows to 1 video');
} catch (e) {
  check(false, `unexpected error: ${e.message.split('\n')[0]}`, (e.stack ?? '').split('\n').find((l) => l.includes('run.mjs')) ?? '');
} finally {
  await browser.close().catch(() => {});
  execSync('docker rm -f vl-chrome >/dev/null 2>&1 || true');
  fx.close(); web.close();
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
