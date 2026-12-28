// v0.5 render and behaviour check of the production web build in headless Chromium, with every request stubbed
// (made-up data only, no real library): sign-in screen at phone and desktop size, then a signed-in Save page where
// Save is instant and the outbox shows Sending… then Saved, plus the Library with bulk select and This week.
// Usage: CHROME=/path/to/chrome node e2e/render-v05.mjs   (needs a prior `npm run build -w apps/web`)
import http from 'node:http';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, '..', 'apps', 'web', 'dist');
const out = join(here, 'out', 'v05'); mkdirSync(out, { recursive: true });
const SB = 'https://uscxrjuwvhhoufkdkpnf.supabase.co';
const LIB = '00000000-0000-4000-8000-0000000000aa';
const UID = '00000000-0000-4000-8000-0000000000u1'.replace('u1', '01');
const results = [];
const check = (ok, what) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}: ${what}`); };

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const p = join(dist, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  const file = existsSync(p) && !/[\\/]$/.test(p) ? p : join(dist, 'index.html');
  res.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream' }); res.end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const APP = `http://127.0.0.1:${server.address().port}/`;

const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const exp = Math.floor(Date.now() / 1000) + 3600;
const jwt = `${b64u({ alg: 'HS256', typ: 'JWT' })}.${b64u({ sub: UID, role: 'authenticated', exp, email: 'alex.demo@example.com' })}.madeupsignature`;
const anon = `${b64u({ alg: 'HS256', typ: 'JWT' })}.${b64u({ role: 'anon', iss: 'supabase' })}.madeupsig`;
const day = 86400_000;
const vid = (i, o) => ({ id: `00000000-0000-4000-8000-00000000010${i}`, platform: 'tiktok', platform_id: `740000000000000000${i}`, format: 'short', source: 'saved', url: `https://www.tiktok.com/@made.up/video/740000000000000000${i}`,
  title: null, caption: `Made-up caption ${i}`, notes: null, thumbnail_url: null, published_at: null, created_at: new Date(Date.now() - i * day).toISOString(), folder_id: null, account_id: null,
  in_inbox: false, archived_at: null, saved_via: 'web', accounts: { handle: 'made.up.shop', display_name: null }, profiles: { display_name: i % 2 ? 'Sam Demo' : 'Alex Demo' },
  video_stats: [{ views: 1000 * (9 - i) ** 2, likes: 50 * i, comments: 3, taken_at: new Date().toISOString() }], video_tags: i < 3 ? [{ added_by: 'member', tags: { id: 't1', kind: 'hook', name: 'POV' } }] : [],
  alerts: i < 3 ? { ratio: 6 - i } : null, video_products: [], breakdowns: i === 1 ? { hook: 'POV: you stopped buying smoothies' } : null, ...o });
const videos = [vid(1, { caption: 'Mini blender for smoothies' }), vid(2, { platform: 'youtube', platform_id: 'madeupid002', format: 'long', url: 'https://www.youtube.com/watch?v=madeupid002', title: 'Kitchen gadget review' }), vid(3), vid(4), vid(5)];
let saves = 0;

async function stub(page, { signedIn }) {
  // Live updates (websocket) stay off: nothing leaves this computer
  await page.routeWebSocket(/.*/, (ws) => ws.close());
  await page.route('**/*', async (route) => {
    const u = new URL(route.request().url());
    if (u.origin === new URL(APP).origin) return route.continue();
    if (u.hostname.endsWith('workers.dev') && u.pathname === '/config') return route.fulfill({ json: { supabaseUrl: SB, anonKey: anon } });
    if (u.origin !== SB) return route.abort();
    const accept = route.request().headers()['accept'] ?? '';
    const one = accept.includes('vnd.pgrst.object');
    const p = u.pathname;
    if (p === '/auth/v1/settings') return route.fulfill({ json: { external: { google: true, email: true } } });
    if (p.startsWith('/auth/v1/')) return route.fulfill({ status: 401, json: { error: 'not signed in' } });
    if (p === '/functions/v1/quick-save' && route.request().method() === 'GET') return route.fulfill({ json: { vapidPublicKey: null, telegramBot: null } });
    if (p === '/functions/v1/quick-save') {
      const body = JSON.parse(route.request().postData() ?? '{}'); saves++;
      await new Promise((r) => setTimeout(r, 1500)); // a slow server: the page must not wait for it
      const exists = /abcdefghij1/.test(body.text ?? '');
      return route.fulfill({ json: { status: exists ? 'exists' : 'saved', video_id: videos[0].id, library_id: LIB, library_name: 'Kitchen gadgets swipe file',
        message: exists ? 'Already in Kitchen gadgets swipe file, saved by Sam Demo on Fri, Dec 25' : 'Saved to the Inbox in Kitchen gadgets swipe file', saved_by_name: exists ? 'Sam Demo' : null } });
    }
    if (!signedIn) return route.fulfill({ status: 401, json: {} });
    const table = p.replace('/rest/v1/', '');
    const data = table === 'library_members' ? [{ role: 'owner', libraries: { id: LIB, name: 'Kitchen gadgets swipe file', outlier_threshold: 3 } }]
      : table === 'profiles' ? [{ display_name: 'Alex Demo' }]
      : table === 'videos' ? videos
      : table === 'folders' ? [{ id: '00000000-0000-4000-8000-0000000000f1', name: 'Best hooks' }]
      : table === 'tags' ? [{ id: 't1', kind: 'hook', name: 'POV' }]
      : [];
    return route.fulfill({ json: one ? (data[0] ?? null) : data });
  });
}

const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--no-zygote', ...(process.env.CHROME_SUBPROCESS ? [`--browser-subprocess-path=${process.env.CHROME_SUBPROCESS}`] : [])] });
try {
  for (const [name, viewport, mobile] of [['phone', { width: 390, height: 844 }, true], ['desktop', { width: 1366, height: 900 }, false]]) {
    // Signed out
    const ctx = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
    await stub(page, { signedIn: false });
    await page.goto(APP);
    await page.getByRole('heading', { name: 'Welcome back' }).waitFor({ timeout: 15000 });
    check(await page.getByRole('button', { name: 'Continue with Google' }).waitFor({ timeout: 8000 }).then(() => true, () => false), `${name}: signed out shows sign-in with Google`);
    check(await page.getByLabel('Email').isVisible() && await page.getByLabel('Password').isVisible(), `${name}: and email + password`);
    const html = await page.content();
    check(!/Connect your library|Use a different library/.test(html), `${name}: no manual Connect screen`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    check(!overflow, `${name}: sign-in fits the width`);
    await page.screenshot({ path: join(out, `${name}-signin.png`) });
    check(errors.length === 0, `${name}: no page errors on sign-in${errors.length ? ' ' + errors[0] : ''}`);
    await ctx.close();

    // Signed in (made-up session in this browser only)
    const ctx2 = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1, serviceWorkers: 'block' });
    await ctx2.addInitScript(([sb, a, token, uid, e]) => {
      localStorage.setItem('vl-web-config', JSON.stringify({ supabaseUrl: sb, anonKey: a }));
      localStorage.setItem('sb-uscxrjuwvhhoufkdkpnf-auth-token', JSON.stringify({ access_token: token, refresh_token: 'made-up-refresh', expires_at: e, expires_in: 3600, token_type: 'bearer', user: { id: uid, email: 'alex.demo@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-12-01T00:00:00Z' } }));
    }, [SB, anon, jwt, UID, exp]);
    const p2 = await ctx2.newPage();
    const errors2 = []; p2.on('pageerror', (e) => errors2.push(String(e)));
    await stub(p2, { signedIn: true });
    await p2.goto(`${APP}#/save`);
    const box = p2.getByLabel('Video link');
    await box.waitFor({ timeout: 15000 });
    saves = 0;
    await box.fill('https://youtu.be/abcdefghijk');
    const t0 = Date.now();
    await box.press('Enter');
    await p2.getByRole('button', { name: /Saved/ }).waitFor({ timeout: 2000 });
    const instant = Date.now() - t0;
    check(instant < 1000 && (await box.inputValue()) === '', `${name}: Enter saves at once (feedback in ${instant} ms) and clears the box`);
    check(await p2.getByText('Sending…').first().isVisible(), `${name}: the outbox shows "Sending…" while the server is slow`);
    await box.fill('https://youtu.be/abcdefghij1\nhttps://www.tiktok.com/@made.up/video/7400000000000000077 https://www.instagram.com/reel/Cmadeup123/');
    check(await p2.getByText('3 video links').isVisible(), `${name}: several pasted links are recognised`);
    await p2.getByRole('button', { name: 'Save 3 videos' }).click();
    await p2.getByText('Saved to the Inbox in Kitchen gadgets swipe file').first().waitFor({ timeout: 8000 });
    await p2.getByText(/Already in Kitchen gadgets swipe file, saved by Sam Demo/).waitFor({ timeout: 8000 });
    await p2.waitForFunction(() => !document.body.innerText.includes('Sending…'), null, { timeout: 8000 });
    check(saves === 4, `${name}: all 4 saves went out (${saves})`);
    check(await p2.getByRole('button', { name: 'Open' }).first().isVisible(), `${name}: finished saves have Open`);
    check(!(await p2.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), `${name}: Save page fits the width`);
    await p2.screenshot({ path: join(out, `${name}-save.png`), fullPage: true });

    await p2.goto(`${APP}#/library`);
    await p2.getByText('Mini blender for smoothies').waitFor({ timeout: 10000 });
    await p2.getByLabel('Search').fill('pov smoothies');
    check(await p2.locator('.vcard').count() === 1, `${name}: search finds by the kept hook and caption words`);
    await p2.getByLabel('Search').fill('');
    await p2.locator('.vcard-check input').first().check();
    check(await p2.getByRole('toolbar', { name: 'Selected videos' }).isVisible(), `${name}: selecting a card shows the bulk bar`);
    check(await p2.getByRole('button', { name: 'Copy hook' }).isVisible(), `${name}: a card with a kept hook has Copy hook`);
    check(!(await p2.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), `${name}: Library fits the width`);
    await p2.screenshot({ path: join(out, `${name}-library.png`) });
    if (!mobile) {
      await p2.keyboard.press('Escape');
      await p2.locator('body').click({ position: { x: 5, y: 5 } });
      await p2.keyboard.press('j'); await p2.keyboard.press('j');
      check(await p2.locator('.vcard-focused').count() === 1, `${name}: j/k moves a cursor over the cards`);
      await p2.keyboard.press('/');
      check(await p2.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Search'), `${name}: / jumps to search`);
    }
    await p2.goto(`${APP}#/digest`);
    await p2.getByRole('heading', { name: 'Biggest outliers' }).waitFor({ timeout: 10000 });
    check(await p2.getByText('Mini blender for smoothies').first().isVisible(), `${name}: This week lists the top outlier`);
    await p2.screenshot({ path: join(out, `${name}-digest.png`), fullPage: true });
    check(errors2.length === 0, `${name}: no page errors signed in${errors2.length ? ' ' + errors2[0] : ''}`);
    await ctx2.close();
  }
} finally { await browser.close(); server.close(); }
const failed = results.filter((r) => !r).length;
console.log(failed ? `${failed} FAILED of ${results.length}` : `ALL ${results.length} RENDER CHECKS PASSED`);
process.exit(failed ? 1 : 0);
