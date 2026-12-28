// v0.8 render and behaviour check (0.8.4: Products (N) in the popup, which library and account a save goes to, Found in
// video when pasting a product; every v0.7 check, plus: music-video titles as hooks, the hook swipe file, Save idea,
// the Week plan, pasting a product, the phone library picker, bottom-sheet dialogs, and every page at 360 and 390 px
// with no sideways scroll and 44 px tap targets). Includes from v0.7: Hooks without description noise, Shorts label from
// the link, pages loaded on demand, the other pages (Members, Settings, Import, Alerts, Study), and the extension's popup
// and settings page with chrome.* stubbed) of the production web build in headless Chromium, with every request stubbed
// (made-up data only, no real library): sign-in screen at phone and desktop size, then a signed-in Save page where
// Save is instant and the outbox shows Saving… then Saved (0.8.3: full links straight to save_link, share links via quick-save), plus the Library with bulk select and This week.
// Usage: CHROME=/path/to/chrome [ICU_DATA=/path/to/icu/data] [ONLY=phone,desktop] node e2e/render-v08.mjs
// (an Alpine Chromium extracted from an image layer needs ICU_DATA pointing at its usr/share/icu/<version> folder, or dates crash the page)   (needs a prior `npm run build -w apps/web`)
import http from 'node:http';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, '..', 'apps', 'web', 'dist');
const out = join(here, 'out', 'v08');
const extDir = join(here, '..', 'apps', 'extension', '.output', 'chrome-mv3'); mkdirSync(out, { recursive: true });
const SB = 'https://uscxrjuwvhhoufkdkpnf.supabase.co';
const LIB = '00000000-0000-4000-8000-0000000000aa';
const LIB2 = '00000000-0000-4000-8000-0000000000ab';
const UID = '00000000-0000-4000-8000-0000000000u1'.replace('u1', '01');
const results = [];
let current = null, currentErrors = () => [];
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
const zoo = vid(6, { platform: 'youtube', platform_id: 'madeupZoo01', format: 'short', url: 'https://www.youtube.com/watch?v=madeupZoo01', title: 'At the zoo with the elephants',
  caption: "Made-up Band - 'NIGHT' M/V @ https://youtu.be/madeupMv002\nSubscribe for more", video_tags: [], alerts: null, breakdowns: null });
const music = vid(7, { platform: 'youtube', platform_id: 'madeupMus01', format: 'long', url: 'https://www.youtube.com/watch?v=madeupMus01', title: 'Made-up Singer - Never Gonna Stop (Official Video) (4K Remaster)',
  caption: 'Stream now on every platform https://example.com/stream', video_tags: [], alerts: null, breakdowns: null });
const videos = [vid(1, { caption: 'Mini blender for smoothies', video_stats: [{ views: 6283456789, likes: 32500000, comments: 3, taken_at: new Date().toISOString() }] }), vid(2, { platform: 'youtube', platform_id: 'madeupid002', format: 'long', url: 'https://www.youtube.com/watch?v=madeupid002', title: 'Kitchen gadget review', caption: 'Watch the full review at https://example.com/review\nMusic by Made-up Artist' }), vid(3), vid(4), vid(5), zoo, music];
let saves = 0;
const quickSaves = [], rpcSaves = [];
let enrichAsks = 0;
const productSaves = [];
const SHARE = 'vls_' + 'ab12'.repeat(12);
const products = [{ id: '00000000-0000-4000-8000-0000000000p1'.replace('p1', 'b1'), name: 'Made-up mini blender', url: 'https://example.com/blender', price: 20, currency: 'USD', commission_pct: 15, shop_name: 'Made-up shop', notes: null, winning_angle: 'Dorm smoothies for students' }];
const links = [{ product_id: products[0].id, videos: { ...videos[0], archived_at: null } }, { product_id: products[0].id, videos: { ...videos[2], archived_at: null } }];
const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const items = [{ id: '00000000-0000-4000-8000-0000000000c1', stage: 'scripted', title: 'My version: mini blender', due_date: localDay(), version: 1, video_id: videos[0].id,
  hook: 'Stop buying $8 smoothies', notes: null, script: { kind: 'script', hooks: ['Stop buying $8 smoothies'], beats: [{ label: 'Hook', say: 'Made-up line', show: 'Close-up' }], on_screen_text: [], cta: 'Tap the cart', caption: '', hashtags: [], length_seconds: 30 },
  product_id: products[0].id, angle: 'Dorm students on a budget', assignee_id: UID, platforms: ['tiktok', 'reels', 'shorts'], repurpose: { tiktok: true }, videos: { thumbnail_url: null, platform: 'tiktok', url: videos[0].url } }];
const accounts = [{ id: '00000000-0000-4000-8000-0000000000d1', platform: 'tiktok', handle: 'made.up.shop', display_name: 'Made-up Shop', url: 'https://www.tiktok.com/@made.up.shop', tracked: true, post_limit: 20,
  updated_at: new Date().toISOString(), last_checked_at: null, last_error: null, account_snapshots: [{ followers: 120000, taken_at: new Date().toISOString() }], videos: [{ count: 5 }] }];
const script = { kind: 'script', hooks: ['Stop buying $8 smoothies', 'This $19 blender fits in a cup holder', 'POV: your dorm has a smoothie bar'], beats: [{ label: 'Hook', say: 'Stop buying $8 smoothies.', show: 'Receipt close-up' }, { label: 'Demo', say: 'Blend in 30 seconds.', show: 'Blender in hand' }],
  on_screen_text: ['$19 vs $8 a day'], cta: 'Tap the orange cart', caption: 'Made-up caption', hashtags: ['kitchengadgets'], length_seconds: 30 };
const published = (d) => new Date(Date.now() - d * day).toISOString();
videos.forEach((v, i) => { v.published_at = published(i * 2 + 1); });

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
    // 0.8.3: share links still go through quick-save; full video links go straight to save_link (below)
    if (p === '/functions/v1/quick-save') {
      const body = JSON.parse(route.request().postData() ?? '{}'); saves++; quickSaves.push(body);
      await new Promise((r) => setTimeout(r, 1500)); // a slow server: the page must not wait for it
      const exists = /abcdefghij1/.test(body.text ?? '');
      return route.fulfill({ json: { status: exists ? 'exists' : 'saved', video_id: videos[0].id, library_id: LIB, library_name: 'Kitchen gadgets swipe file',
        message: exists ? 'Already in Kitchen gadgets swipe file, saved by Sam Demo on Fri, Dec 25' : 'Saved to the Inbox in Kitchen gadgets swipe file', saved_by_name: exists ? 'Sam Demo' : null } });
    }
    if (p === '/rest/v1/rpc/save_link') {
      const { p: payload } = JSON.parse(route.request().postData() ?? '{}'); saves++; rpcSaves.push(payload);
      await new Promise((r) => setTimeout(r, 1500)); // a slow server: the page must not wait for it
      const exists = payload?.platform_id === 'abcdefghij1';
      return route.fulfill({ json: { status: exists ? 'exists' : 'saved', video_id: videos[0].id, library_id: LIB, library_name: 'Kitchen gadgets swipe file',
        saved_by_name: exists ? 'Sam Demo' : null, saved_at: exists ? '2026-12-25T10:00:00Z' : null } });
    }
    if (p === '/rest/v1/rpc/shared_folder') return route.fulfill({ json: { folder: 'Client picks', expires_at: null, videos: [{ platform: 'tiktok', format: 'short', url: 'https://www.tiktok.com/@made.up/video/7400000000000000001', title: 'Made-up shared video', caption: null, thumbnail_url: null, published_at: null, notes: null, hook: 'POV: you stopped buying smoothies', views: 6283456789, tags: ['hook: pov'] }] } });
    if (!signedIn) return route.fulfill({ status: 401, json: {} });
    if (p === '/functions/v1/ai-assist') { await new Promise((r) => setTimeout(r, 300)); return route.fulfill({ json: { result: script, left: 29 } }); }
    if (p === '/functions/v1/enrich-video') { enrichAsks++; return route.fulfill({ json: { filled: ['title', 'thumbnail_url', 'stats'] } }); }
    if (p === '/rest/v1/rpc/library_people') return route.fulfill({ json: [{ user_id: UID, display_name: 'Alex Demo', role: 'owner' }, { user_id: '00000000-0000-4000-8000-000000000002', display_name: 'Sam Demo', role: 'editor' },
      // 0.9.1: a longer made-up name, to check the Week plan shows it in full
      { user_id: '00000000-0000-4000-8000-000000000003', display_name: 'Muhammad Testperson Demo', role: 'editor' }] });
    if (p === '/rest/v1/rpc/save_product') { productSaves.push(JSON.parse(route.request().postData() ?? '{}')); return route.fulfill({ json: { product_id: products[0].id, created: true, linked: false } }); }
    if (p === '/functions/v1/suggest-tags') return route.fulfill({ json: { suggestions: [{ kind: 'hook', name: 'curiosity', known: false }] } });
    if (p === '/rest/v1/rpc/video_momentum') return route.fulfill({ json: [{ video_id: videos[0].id, views: 64000, gained: 12000 }] });
    if (p.startsWith('/rest/v1/rpc/')) return route.fulfill({ json: null });
    const table = p.replace('/rest/v1/', '');
    const data = table === 'library_members' ? [{ role: 'owner', libraries: { id: LIB, name: 'Kitchen gadgets swipe file', outlier_threshold: 3 } }, { role: 'editor', libraries: { id: LIB2, name: 'Faceless ideas', outlier_threshold: 3 } }]
      : table === 'profiles' ? [{ display_name: 'Alex Demo' }]
      : table === 'videos' ? videos
      : table === 'folders' ? [{ id: '00000000-0000-4000-8000-0000000000f1', name: 'Best hooks' }]
      : table === 'tags' ? [{ id: 't1', kind: 'hook', name: 'POV' }]
      : table === 'products' ? products
      : table === 'video_products' ? links
      : table === 'pipeline_items' ? items
      : table === 'accounts' ? accounts
      : table === 'alerts' ? [{ id: '00000000-0000-4000-8000-0000000000e1', ratio: 6, created_at: new Date().toISOString(), read_by: [], videos: { ...zoo, accounts: { handle: 'made.up.shop', display_name: 'Made-up Shop' } } }]
      : table === 'invites' ? []
      : [];
    // id=eq.<id> picks one row (the video panel asks for one video)
    const idEq = u.searchParams.get('id')?.match(/^eq\.(.+)$/)?.[1];
    const rows = idEq && Array.isArray(data) && data.some((r) => r.id) ? data.filter((r) => r.id === idEq) : data;
    return route.fulfill({ json: one ? (rows[0] ?? null) : rows });
  });
}

const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--no-zygote', ...(process.env.CHROME_SUBPROCESS ? [`--browser-subprocess-path=${process.env.CHROME_SUBPROCESS}`] : [])] });
try {
  for (const [name, viewport, mobile, scheme] of [['small-phone', { width: 360, height: 740 }, true, 'dark'], ['phone', { width: 390, height: 844 }, true, 'light'], ['desktop', { width: 1366, height: 900 }, false, 'light'], ['desktop-dark', { width: 1366, height: 900 }, false, 'dark']].filter(([n]) => !process.env.ONLY || process.env.ONLY.split(',').includes(n))) {
    // Signed out
    const ctx = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1, serviceWorkers: 'block', colorScheme: scheme });
    const page = await ctx.newPage();
    const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
    await stub(page, { signedIn: false });
    const scripts = []; page.on('request', (r) => { if (r.resourceType() === 'script') scripts.push(r.url()); });
    await page.goto(APP);
    await page.getByRole('heading', { name: 'Welcome back' }).waitFor({ timeout: 15000 });
    check(await page.getByRole('button', { name: 'Continue with Google' }).waitFor({ timeout: 8000 }).then(() => true, () => false), `${name}: signed out shows sign-in with Google`);
    check(await page.getByLabel('Email').isVisible() && await page.getByLabel('Password').isVisible(), `${name}: and email + password`);
    const html = await page.content();
    check(!/Connect your library|Use a different library/.test(html), `${name}: no manual Connect screen`);
    check(scripts.length > 0 && !scripts.some((u) => /\/(Hooks|Products|Calendar|Library|Settings|ItemModal)-[^/]*\.js$/.test(u)), `${name}: sign-in loads no page code (pages load on demand; ${scripts.length} scripts)`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    check(!overflow, `${name}: sign-in fits the width`);
    await page.screenshot({ path: join(out, `${name}-signin.png`) });
    await page.goto(`${APP}#/share/${SHARE}`);
    await page.getByRole('heading', { name: 'Client picks' }).waitFor({ timeout: 10000 });
    check(await page.getByText('Made-up shared video').isVisible() && await page.getByText('6.28B').isVisible(), `${name}: a share link opens read-only without signing in`);
    check(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), `${name}: share page fits the width`);
    await page.screenshot({ path: join(out, `${name}-share.png`) });
    check(errors.length === 0, `${name}: no page errors signed out${errors.length ? ' ' + errors[0] : ''}`);
    await ctx.close();

    // Signed in (made-up session in this browser only)
    const ctx2 = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1, serviceWorkers: 'block', colorScheme: scheme });
    await ctx2.addInitScript(([sb, a, token, uid, e]) => {
      if (window.top !== window) return; // embedded players (stubbed away) have no storage of their own
      localStorage.setItem('vl-web-config', JSON.stringify({ supabaseUrl: sb, anonKey: a }));
      // 0.8.2: after Sign out / Switch account the made-up login is not put back on the next load
      if (sessionStorage.getItem('vl-signed-out')) sessionStorage.setItem('e2e-out', '1');
      if (sessionStorage.getItem('e2e-out')) return;
      localStorage.setItem('sb-uscxrjuwvhhoufkdkpnf-auth-token', JSON.stringify({ access_token: token, refresh_token: 'made-up-refresh', expires_at: e, expires_in: 3600, token_type: 'bearer', user: { id: uid, email: 'alex.demo@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-12-01T00:00:00Z' } }));
    }, [SB, anon, jwt, UID, exp]);
    const p2 = await ctx2.newPage();
    current = p2; currentErrors = () => errors2;
    const errors2 = []; p2.on('pageerror', (e) => errors2.push(String(e)));
    p2.on('crash', () => console.log(`CRASH: ${name}: the page crashed at ${p2.url()}`));
    await stub(p2, { signedIn: true });
    await p2.goto(`${APP}#/save`);
    const box = p2.getByLabel('Video link');
    await box.waitFor({ timeout: 15000 });
    saves = 0; quickSaves.length = 0; rpcSaves.length = 0; enrichAsks = 0;
    await box.fill('https://youtu.be/abcdefghijk');
    const t0 = Date.now();
    await box.press('Enter');
    await p2.locator('.outbox-item').filter({ hasText: 'YouTube video · abcdefghijk' }).filter({ hasText: 'Saving…' }).waitFor({ timeout: 2000 });
    const instant = Date.now() - t0;
    check(instant < 1000 && (await box.inputValue()) === '', `${name}: Enter shows the row as "Saving…" with the platform and ID at once (${instant} ms) and clears the box`);
    check(await p2.getByRole('button', { name: /Saving…/ }).isVisible(), `${name}: the button says "Saving…" until the library answers`);
    await p2.getByRole('button', { name: /^Saved$/ }).waitFor({ timeout: 4000 });
    check(rpcSaves.length === 1 && quickSaves.length === 0 && rpcSaves[0].platform === 'youtube' && rpcSaves[0].platform_id === 'abcdefghijk' && [LIB, LIB2].includes(rpcSaves[0].library_id) && rpcSaves[0].saved_via === 'web',
      `${name}: a full video link goes straight to save_link with the shown library (${JSON.stringify(rpcSaves[0] ?? null)})`);
    await p2.waitForTimeout(300);
    check(enrichAsks === 1, `${name}: details are asked for after the save, without holding it (${enrichAsks})`);
    await box.fill('https://youtu.be/abcdefghij1\nhttps://www.tiktok.com/@made.up/video/7400000000000000077 https://www.instagram.com/reel/Cmadeup123/ https://vm.tiktok.com/ZMmadeup1/');
    check(await p2.getByText('4 video links').isVisible(), `${name}: several pasted links are recognised`);
    await p2.getByRole('button', { name: 'Save 4 videos' }).click();
    check(await p2.getByRole('button', { name: /Saving 4…/ }).isVisible(), `${name}: the button counts the saves going out`);
    await p2.getByText('Saved to the Inbox in Kitchen gadgets swipe file').first().waitFor({ timeout: 8000 });
    await p2.getByText(/Already in Kitchen gadgets swipe file, saved by Sam Demo on Fri, Dec 25/).waitFor({ timeout: 8000 });
    await p2.waitForFunction(() => !document.body.innerText.includes('Saving…'), null, { timeout: 8000 });
    check(saves === 5 && quickSaves.length === 1 && rpcSaves.length === 4, `${name}: all 5 saves went out, the share link through quick-save (${rpcSaves.length} direct, ${quickSaves.length} quick-save)`);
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

    // v0.6: big counts read right on cards
    await p2.goto(`${APP}#/library`);
    await p2.getByText('Mini blender for smoothies').waitFor({ timeout: 10000 });
    check(await p2.locator('.vcard').first().innerText().then((t) => /6\.28B views · 32\.5M likes/.test(t)), `${name}: billions show as 6.28B on cards`);
    check(await p2.getByRole('button', { name: 'Export CSV' }).isVisible(), `${name}: the library has Export CSV`);
    // Archive with Undo
    await p2.locator('.vcard-check input').first().check();
    await p2.getByRole('toolbar', { name: 'Selected videos' }).getByRole('button', { name: 'Archive' }).click();
    check(await p2.getByRole('button', { name: 'Undo' }).waitFor({ timeout: 4000 }).then(() => true, () => false), `${name}: archiving shows a toast with Undo`);
    await p2.getByRole('button', { name: 'Dismiss' }).first().click().catch(() => {});

    // Video panel: Refresh details and Make my version
    await p2.goto(`${APP}#/video/${videos[0].id}`);
    const panel = p2.locator('.drawer');
    await panel.getByRole('button', { name: 'Make my version' }).waitFor({ timeout: 10000 });
    check(await panel.getByRole('button', { name: 'Refresh details' }).isVisible(), `${name}: the video panel has Refresh details`);
    await panel.getByRole('button', { name: 'Refresh details' }).click();
    check(await p2.getByText('Details filled in').waitFor({ timeout: 5000 }).then(() => true, () => false), `${name}: Refresh details reports what it filled`);
    await panel.getByRole('button', { name: 'Make my version' }).click();
    await p2.getByRole('button', { name: 'Write it' }).click();
    await p2.getByText('Hook options', { exact: true }).waitFor({ timeout: 8000 });
    check(await p2.getByText('This $19 blender fits in a cup holder').isVisible() && await p2.getByRole('button', { name: 'Save to pipeline' }).isVisible(), `${name}: Make my version shows 3 hooks, beats and Save to pipeline`);
    check(!(await p2.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), `${name}: the script fits the width`);
    await p2.screenshot({ path: join(out, `${name}-script.png`) });
    await p2.keyboard.press('Escape');
    check(await panel.getByRole('button', { name: 'Make my version' }).isVisible(), `${name}: Escape closes the script, not the video panel`);
    await p2.keyboard.press('Escape');

    // Hooks swipe file
    await p2.goto(`${APP}#/hooks`);
    await p2.getByRole('heading', { name: 'Hooks', exact: true }).waitFor({ timeout: 10000 });
    await p2.getByText('POV: you stopped buying smoothies').first().waitFor({ timeout: 10000 });
    check(await p2.getByRole('button', { name: 'Use this hook' }).first().isVisible(), `${name}: Hooks lists saved hooks with Use this hook`);
    check(await p2.getByRole('region', { name: 'Hook types' }).isVisible(), `${name}: Hooks shows which hook types work`);
    check(!(await p2.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), `${name}: Hooks fits the width`);
    await p2.screenshot({ path: join(out, `${name}-hooks.png`), fullPage: true });

    // Product research board
    await p2.goto(`${APP}#/products`);
    await p2.getByText('Made-up mini blender').waitFor({ timeout: 10000 });
    check(await p2.getByText('Best hook').isVisible() && await p2.getByText('+12K', { exact: true }).isVisible(), `${name}: Products shows best hook and 7-day momentum`);
    check(!(await p2.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), `${name}: Products fits the width`);
    await p2.screenshot({ path: join(out, `${name}-products.png`), fullPage: true });

    // Pipeline and calendar
    await p2.goto(`${APP}#/pipeline`);
    await p2.getByText('My version: mini blender').waitFor({ timeout: 10000 });
    check(await p2.getByText('“Stop buying $8 smoothies”').isVisible() && await p2.locator('.kcard .chip-done').count() === 1, `${name}: pipeline cards show the hook and what's posted`);
    await p2.getByText('My version: mini blender').click();
    check(await p2.getByText('Post on, and tick when it\'s posted').isVisible() && await p2.getByRole('button', { name: 'Tomorrow' }).isVisible(), `${name}: an item has the repurpose checklist and quick dates`);
    check(!(await p2.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), `${name}: the item dialog fits the width`);
    await p2.screenshot({ path: join(out, `${name}-item.png`) });
    await p2.keyboard.press('Escape');
    await p2.goto(`${APP}#/calendar`);
    await p2.locator('.cal-item').first().waitFor({ timeout: 10000 });
    check(await p2.locator('.cal-add').count() > 27, `${name}: each calendar day has a + button`);
    if (mobile) check(await p2.getByRole('region', { name: 'This month as a list' }).getByText('My version: mini blender').isVisible(), `${name}: phones also get the month as a list`);
    check(!(await p2.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), `${name}: Calendar fits the width (the month scrolls inside)`);
    await p2.screenshot({ path: join(out, `${name}-calendar.png`) });

    // Competitor insights
    await p2.goto(`${APP}#/accounts`);
    await p2.getByText('Made-up Shop').first().waitFor({ timeout: 10000 });
    await p2.getByRole('button', { name: /Insights/ }).first().click();
    check(await p2.getByText('Posts a week').waitFor({ timeout: 5000 }).then(() => true, () => false), `${name}: competitor insights open`);
    await p2.screenshot({ path: join(out, `${name}-insights.png`) });


    // v0.7: Hooks show real opening lines only, the source said plainly; long YouTube videos use their title
    await p2.goto(`${APP}#/hooks`);
    await p2.getByText('POV: you stopped buying smoothies').first().waitFor({ timeout: 10000 });
    const hookText = await p2.locator('.hook-list').innerText();
    check(hookText.includes('Kitchen gadget review') && hookText.includes('At the zoo with the elephants'), `${name}: long YouTube videos give their title as the hook`);
    check(!/youtu\.be|M\/V|Watch the full review|Music by|Subscribe/.test(hookText), `${name}: no description lines with links, credits or "subscribe" in Hooks`);
    check(/Video title/.test(hookText) && /AI breakdown/.test(hookText), `${name}: each hook says where it came from`);
    // v0.7: a 19-second horizontal watch?v= video shows as a YouTube video, not a Short
    await p2.goto(`${APP}#/library`);
    await p2.getByText('At the zoo with the elephants').waitFor({ timeout: 10000 });
    const zooCard = p2.locator('.vcard', { hasText: 'At the zoo with the elephants' });
    check(await zooCard.locator('.vcard-badges').innerText().then((t) => /YouTube/.test(t) && !/Shorts/.test(t)), `${name}: a watch?v= video labelled short shows as YouTube, not Shorts`);
    // v0.7 bug hunt pages: each renders, fits and has no page errors
    for (const [route, heading] of [['alerts', 'Outlier alerts'], ['members', 'Members'], ['settings', 'Settings'], ['import', 'Import saved videos'], ['accounts', 'Competitors'], ['products', 'Products']]) {
      await p2.goto(`${APP}#/${route}`);
      const ok = await p2.getByRole('heading', { name: heading, exact: true }).waitFor({ timeout: 10000 }).then(() => true, () => false);
      check(ok && !(await p2.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), `${name}: ${heading} renders and fits the width`);
      await p2.screenshot({ path: join(out, `${name}-${route}.png`), fullPage: true });
    }
    await p2.goto(`${APP}#/members`);
    check(await p2.getByText('Sam Demo').waitFor({ timeout: 5000 }).then(() => true, () => false), `${name}: Members lists people`);
    await p2.goto(`${APP}#/alerts`);
    check(await p2.locator('.alert-item').first().innerText().then((t) => /6x/.test(t) && /YouTube/.test(t) && !/Shorts/.test(t)), `${name}: an alert shows ratio and the right format`);
    await p2.goto(`${APP}#/study`);
    check(await p2.getByLabel('Folder to study').waitFor({ timeout: 10000 }).then(() => true, () => false), `${name}: Study mode opens`);
    await p2.screenshot({ path: join(out, `${name}-study.png`) });

    // ---------- v0.8 ----------
    await ctx2.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(APP).origin }).catch(() => {});
    // Nothing scrolls sideways: the page, and any dialog or panel that scrolls on its own
    const fits = () => p2.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1
      && [...document.querySelectorAll('.modal, .drawer-body')].every((e) => e.scrollWidth <= e.clientWidth + 1));
    // Every button, field and tab bar link a thumb taps is at least 44 px tall on phones
    const smallTargets = () => p2.evaluate(() => [...document.querySelectorAll('main .btn, .tabbar a, main select, main input.input, main .link-btn, .more-list a, .modal .btn, .drawer .btn')]
      .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden' && r.height < 43.5; })
      .map((e) => `${(e.getAttribute('aria-label') || e.textContent || e.className).trim().slice(0, 24)} (${Math.round(e.getBoundingClientRect().height)}px)`));
    // Phones: the library can be switched (the sidebar that had the picker is hidden there)
    await p2.goto(`${APP}#/library`);
    await p2.getByText('Mini blender for smoothies').waitFor({ timeout: 10000 });
    if (mobile) check(await p2.locator('.phone-top select').isVisible() && (await p2.locator('.phone-top select option').allInnerTexts()).some((t) => t.includes('Faceless ideas')), `${name}: phones show a library picker at the top`);
    await p2.goto(`${APP}#/more`);
    check(await p2.locator('.more-library select').isVisible(), `${name}: More has the library picker`);
    // Hooks: a music-video title still gives a hook once its labels are stripped
    await p2.goto(`${APP}#/hooks`);
    await p2.getByText('POV: you stopped buying smoothies').first().waitFor({ timeout: 10000 });
    const hooks8 = await p2.locator('.hook-list').innerText();
    check(hooks8.includes('Made-up Singer - Never Gonna Stop') && !/Official Video|4K Remaster|Stream now/.test(hooks8), `${name}: a music-video title gives its hook without "(Official Video) (4K Remaster)"`);
    // Swipe file: tick two hooks, the bar appears, the sheet offers Copy all, Markdown, CSV and Print
    const ticks = p2.locator('.hook-pick input');
    await ticks.nth(0).check(); await p2.locator('.hook-item', { hasText: 'Never Gonna Stop' }).locator('.hook-pick input').check();
    const bar = p2.getByRole('region', { name: 'Ticked hooks' });
    check(await bar.isVisible() && (await bar.innerText()).includes('2 ticked'), `${name}: ticking hooks shows the swipe file bar`);
    if (mobile) {
      const bb = await bar.boundingBox(); const tb = await p2.locator('.tabbar').boundingBox();
      check(!!bb && !!tb && bb.y + bb.height <= tb.y + 1, `${name}: the swipe file bar sits above the tab bar`);
    }
    await bar.getByRole('button', { name: 'Copy all' }).click();
    check(await p2.getByText(/2 hooks copied|Copy failed/).waitFor({ timeout: 3000 }).then(() => true, () => false), `${name}: Copy all answers`);
    await bar.getByRole('button', { name: 'Suggest types' }).click({ timeout: 3000 }).catch(() => {});
    check(await p2.getByRole('button', { name: /curiosity/ }).first().waitFor({ timeout: 4000 }).then(() => true, () => false), `${name}: Suggest types shows the AI's hook type to add`);
    await bar.getByRole('button', { name: 'Swipe file' }).click();
    const sheet = p2.getByRole('dialog', { name: 'Swipe file' });
    await sheet.waitFor({ timeout: 5000 });
    check(await sheet.getByText(/2 hooks \(the ones you ticked\)/).isVisible(), `${name}: the swipe file uses the ticked hooks`);
    for (const b of ['Copy all', 'Markdown (.md)', 'Spreadsheet (.csv)', 'Print or save as PDF']) check(await sheet.getByRole('button', { name: b }).isVisible(), `${name}: swipe file offers ${b}`);
    await p2.waitForTimeout(300);
    check(await fits(), `${name}: the swipe file sheet fits the width`);
    const [md] = await Promise.all([p2.waitForEvent('download', { timeout: 5000 }), sheet.getByRole('button', { name: 'Markdown (.md)' }).click()]);
    const mdText = readFileSync(await md.path(), 'utf8');
    check(/^# .+: hooks$/m.test(mdText) && /^## /m.test(mdText) && /views/.test(mdText), `${name}: the Markdown swipe file has a title, a heading per hook type and views`);
    if (mobile) {
      const box8 = await p2.locator('.modal').boundingBox(); const vh = p2.viewportSize().height;
      check(!!box8 && Math.abs(box8.y + box8.height - vh) <= 2 && box8.width >= p2.viewportSize().width - 1, `${name}: dialogs open as bottom sheets`);
      check((await smallTargets()).length === 0, `${name}: swipe file sheet tap targets are 44 px ${(await smallTargets()).join(', ')}`);
    }
    await p2.screenshot({ path: join(out, `${name}-swipe.png`) });
    await p2.keyboard.press('Escape');
    // Save idea from a video: angle, product, owner, status and day, title and hook filled in
    await p2.goto(`${APP}#/video/${videos[0].id}`);
    await p2.locator('.drawer').getByRole('button', { name: 'Save idea' }).waitFor({ timeout: 10000 });
    await p2.waitForTimeout(300);
    check(await fits(), `${name}: the video panel fits the width`);
    await p2.locator('.drawer').getByRole('button', { name: 'Save idea' }).click();
    const idea = p2.getByRole('dialog', { name: 'Save idea' });
    await idea.waitFor({ timeout: 5000 });
    check((await idea.getByLabel('Title').inputValue()).startsWith('My version: ') && await idea.getByLabel(/^Angle/).isVisible(), `${name}: Save idea opens with the title filled in and an Angle field`);
    check(await idea.getByRole('button', { name: 'Save idea' }).isVisible(), `${name}: Save idea keeps its button in view`);
    await p2.waitForTimeout(300);
    check(await fits(), `${name}: the Save idea sheet fits the width`);
    await p2.screenshot({ path: join(out, `${name}-save-idea.png`) });
    await p2.keyboard.press('Escape'); await p2.keyboard.press('Escape');
    // Week plan
    await p2.goto(`${APP}#/week`);
    await p2.getByRole('heading', { name: 'Week plan' }).waitFor({ timeout: 10000 });
    const weekBox = mobile ? p2.locator('.week-agenda') : p2.locator('.week-grid');
    check(await weekBox.getByText('My version: mini blender').first().waitFor({ timeout: 8000 }).then(() => true, () => false), `${name}: the Week plan shows today's idea${mobile ? ' (as a list on phones)' : ' under its person'}`);
    check(await weekBox.getByText(/Dorm students on a budget/).first().waitFor({ timeout: 4000 }).then(() => true, () => false), `${name}: the idea shows its angle`);
    check(await fits(), `${name}: the Week plan fits the width`);
    if (!mobile) {
      // 0.9.1: a person's name wraps in full instead of being cut to "Muhamm…"
      const nameFits = await p2.locator('.week-name', { hasText: 'Muhammad Testperson Demo' }).evaluate((e) => e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1 && getComputedStyle(e).whiteSpace === 'normal').catch(() => false);
      check(nameFits, `${name}: the Week plan shows a long name in full (it wraps, nothing cut off)`);
    }
    await p2.screenshot({ path: join(out, `${name}-week.png`), fullPage: true });
    // Paste a product by link (+ name guessed from the link)
    await p2.goto(`${APP}#/products`);
    const paste = p2.getByRole('form', { name: 'Paste a product' });
    await paste.waitFor({ timeout: 10000 });
    await paste.getByLabel('Product link').fill('https://shop.example.com/products/portable-juicer-cup?utm_source=tt');
    check(await paste.getByLabel('Product name').getAttribute('placeholder') === 'Portable juicer cup', `${name}: a pasted link suggests the product's name`);
    productSaves.length = 0;
    await paste.getByRole('button', { name: 'Save product' }).click();
    check(await p2.getByText('Product saved').waitFor({ timeout: 4000 }).then(() => true, () => false) && productSaves[0]?.p?.url === 'https://shop.example.com/products/portable-juicer-cup' && productSaves[0]?.p?.name === 'Portable juicer cup',
      `${name}: Save product saves the cleaned link and name`);
    // Every page fits; on phones every tap target is 44 px
    for (const [route, heading] of [['save', 'Save a video'], ['inbox', 'Inbox'], ['library', 'Library'], ['digest', 'This week'], ['hooks', 'Hooks'], ['accounts', 'Competitors'], ['alerts', 'Outlier alerts'],
      ['week', 'Week plan'], ['pipeline', 'Pipeline'], ['calendar', 'Calendar'], ['products', 'Products'], ['activity', 'Activity'], ['import', 'Import saved videos'], ['members', 'Members'],
      ['settings', 'Settings'], ['more', 'More'], ['phone-setup', null]]) {
      await p2.goto(`${APP}#/${route}`);
      const ok = heading ? await p2.getByRole('heading', { name: heading, exact: true }).first().waitFor({ timeout: 10000 }).then(() => true, () => false) : await p2.locator('main h1').first().waitFor({ timeout: 10000 }).then(() => true, () => false);
      await p2.waitForTimeout(250);
      const wide = await fits();
      const tiny = mobile ? await smallTargets() : [];
      check(ok && wide && tiny.length === 0, `${name}: ${route} renders${wide ? '' : ' (TOO WIDE)'}${mobile ? `, tap targets 44 px${tiny.length ? ` (too small: ${tiny.slice(0, 6).join(', ')})` : ''}` : ''}`);
      if (mobile) await p2.screenshot({ path: join(out, `${name}-all-${route}.png`), fullPage: true });
    }
    // 0.8.2: who is signed in, Switch account and Sign out, on phones (Settings and More) and on desktop (sidebar)
    await p2.goto(`${APP}#/settings`);
    const card = p2.getByRole('region', { name: 'Your account' });
    check(await card.waitFor({ timeout: 8000 }).then(() => true, () => false) && await card.getByText('alex.demo@example.com').isVisible()
      && await card.getByRole('button', { name: 'Switch account' }).isVisible() && await card.getByRole('button', { name: 'Sign out' }).isVisible(), `${name}: Settings shows who is signed in with Switch account and Sign out`);
    if (mobile) {
      await p2.goto(`${APP}#/more`);
      const more = p2.getByRole('region', { name: 'Your account' });
      check(await more.waitFor({ timeout: 8000 }).then(() => true, () => false) && await more.getByRole('button', { name: 'Switch account' }).isVisible(), `${name}: More (phone) has Switch account and Sign out`);
      await p2.screenshot({ path: join(out, `${name}-more-account.png`), fullPage: true });
    } else {
      check(await p2.locator('.sidebar-foot').getByRole('button', { name: 'Switch account' }).isVisible() && await p2.locator('.sidebar-foot').getByRole('button', { name: 'Sign out' }).isVisible(), `${name}: the sidebar has Switch account and Sign out`);
      // 0.8.4: the library saves go to and the signed-in account, together
      check(/^Saving to .+ · signed in as /.test(await p2.locator('.sidebar .saving-to').innerText()), `${name}: the sidebar says which library saves go to and who is signed in`);
    }
    // 0.8.4: the Save page says the same, on phones too
    await p2.goto(`${APP}#/save`);
    check(await p2.locator('.save-who').waitFor({ timeout: 8000 }).then(() => true, () => false) && /^Saving to .+ · signed in as /.test(await p2.locator('.save-who').innerText()), `${name}: the Save page says which library and account a save goes to`);
    // 0.8.4: pasting a product has "Found in video"
    await p2.goto(`${APP}#/products`);
    check(await p2.getByLabel('Found in video').waitFor({ timeout: 8000 }).then(() => true, () => false), `${name}: pasting a product offers Found in video`);
    await p2.goto(`${APP}#/library`);
    // Offline banner
    await ctx2.setOffline(true);
    check(await p2.getByText(/You're offline/).waitFor({ timeout: 3000 }).then(() => true, () => false), `${name}: going offline shows a banner`);
    await ctx2.setOffline(false);
    check(errors2.length === 0, `${name}: no page errors signed in${errors2.length ? ' ' + errors2[0] : ''}`);
    // Switch account: back to sign-in, which says who was signed out and offers Google's account list
    if (mobile) { await p2.goto(`${APP}#/more`); await p2.getByRole('region', { name: 'Your account' }).getByRole('button', { name: 'Switch account' }).click(); }
    else await p2.locator('.sidebar-foot').getByRole('button', { name: 'Switch account' }).click();
    const switched = await p2.getByRole('heading', { name: 'Sign in with another account' }).waitFor({ timeout: 10000 }).then(() => true, () => false);
    check(switched && await p2.getByText(/Signed out of alex\.demo@example\.com/).isVisible(), `${name}: Switch account signs out and says who was signed out`);
    check(await p2.evaluate(() => !localStorage.getItem('sb-uscxrjuwvhhoufkdkpnf-auth-token') && !localStorage.getItem('vl-web-library')), `${name}: the login and this account's choices are gone from the browser`);
    await p2.screenshot({ path: join(out, `${name}-switched.png`) });
    const oauth = p2.waitForRequest((r) => r.url().includes('/auth/v1/authorize'), { timeout: 8000 }).catch(() => null);
    await p2.getByRole('button', { name: 'Continue with Google' }).click();
    const req = await oauth;
    check(!!req && new URL(req.url()).searchParams.get('prompt') === 'select_account', `${name}: Google sign-in asks Google to show its account list`);
    await ctx2.close();
  }
} catch (e) {
  // Keep a picture and the page errors of where it stopped
  if (current) { await current.screenshot({ path: join(out, 'stopped-here.png') }).catch(() => {}); console.log('Stopped at', current.url(), 'page errors:', currentErrors().join(' | ').slice(0, 800)); }
  throw e;
} finally { await browser.close(); server.close(); }

// ---------- Extension popup and settings page (built files, chrome.* stubbed with made-up answers) ----------
if (existsSync(join(extDir, 'popup.html')) && (!process.env.ONLY || process.env.ONLY.split(',').includes('extension'))) {
  const extServer = http.createServer((req, res) => {
    const f = join(extDir, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!existsSync(f) || f.endsWith('/')) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': types[extname(f)] ?? 'application/octet-stream' }); res.end(readFileSync(f));
  });
  await new Promise((r) => extServer.listen(0, '127.0.0.1', r));
  const EXT = `http://127.0.0.1:${extServer.address().port}/`;
  const browser2 = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--no-zygote', ...(process.env.CHROME_SUBPROCESS ? [`--browser-subprocess-path=${process.env.CHROME_SUBPROCESS}`] : [])] });
  try {
    for (const scheme of ['light', 'dark']) {
      const ctx = await browser2.newContext({ viewport: { width: 380, height: 640 }, colorScheme: scheme, serviceWorkers: 'block' });
      await ctx.addInitScript(() => {
        const LIBID = '11111111-1111-4111-8111-111111111111';
        const hits = [{ id: '22222222-2222-4222-8222-222222222222', platform: 'tiktok', format: 'short', url: 'https://www.tiktok.com/@made.up/video/7400000000000000001', title: 'POV: this made-up blender replaced my juicer', thumbnail_url: null, creator: '@made.up.shop', tags: ['pov', 'demo'], inInbox: true, at: new Date().toISOString() },
          { id: '22222222-2222-4222-8222-222222222223', platform: 'youtube', format: 'long', url: 'https://www.youtube.com/watch?v=madeupid002', title: 'Made-up blender review', thumbnail_url: null, creator: 'Made-up Kitchen', tags: [], inInbox: false, at: new Date(Date.now() - 86400000).toISOString() }];
        const answers = {
          state: { configured: true, signedIn: true, email: 'alex.demo@example.com', userId: 'user-alex', displayName: 'Alex Demo', provider: 'google', defaultLibraryId: LIBID, webAppUrl: 'https://example.com', queue: { pending: 1, failed: 0, held: 0 } },
          'save-products': { ok: true, libraryName: 'Kitchen gadgets swipe file', linked: true, results: [{ ok: true, productId: 'p-1', created: true }, { ok: true, productId: 'p-2', created: true }] },
          'google-available': true,
          libraries: [{ id: LIBID, name: 'Kitchen gadgets swipe file', role: 'owner' }], 'library-extras': { folders: [], tags: [] }, alerts: [], recent: [], 'inbox-count': 12,
          'get-prefs': { badge: 'both', quickPanel: true, trackButton: true }, 'get-ai': { order: ['nano', 'gemini', 'ollama'] },
          'account-status': { platform: 'youtube', handle: '@madeupchef', accountId: null, tracked: false, lastError: null },
        };
        // Signed out in another page of the extension (the popup): the stub says so here too
        const signedOut = (switching) => ({ configured: true, signedIn: false, queue: { pending: 0, failed: 0, held: 1 }, lastAccount: { email: 'alex.demo@example.com', reason: switching ? 'switching' : 'signed-out' } });
        if (localStorage.getItem('e2e-signed-out')) answers.state = signedOut(localStorage.getItem('e2e-signed-out') === 'switching');
        window.__sent = [];
        window.chrome = {
          runtime: { id: 'madeup', getManifest: () => ({ version: '0.8.2', content_scripts: [] }), sendMessage: async (m) => {
            window.__sent.push(m.type);
            if (m.type === 'sign-out') { answers.state = signedOut(m.switching); localStorage.setItem('e2e-signed-out', m.switching ? 'switching' : 'signed-out'); }
            return { ok: true, data: m.type === 'search' ? hits.filter((h) => h.title.toLowerCase().includes(m.q.toLowerCase().split(' ')[0])) : answers[m.type] ?? null };
          } },
          storage: { onChanged: { addListener() {}, removeListener() {} } },
          // 0.8.4: e2e-video makes the tab a YouTube video whose page shows two made-up products
          tabs: localStorage.getItem('e2e-video')
            ? { query: async () => [{ id: 1, url: 'https://www.youtube.com/watch?v=mAdEuPvid01' }], create: async () => ({}), sendMessage: async (_id, m) => (
              m.type === 'read-page' ? { ok: true, data: { platform: 'youtube', platform_id: 'mAdEuPvid01', format: 'long', url: 'https://www.youtube.com/watch?v=mAdEuPvid01', title: 'Made-up desk setup tour' } }
              : m.type === 'read-products' ? { ok: true, data: [
                { id: 'a', name: 'Walnut Riser', url: 'https://made-up-store.myshopify.com/products/walnut-riser', price: { price: 49.99, currency: null, text: '$49.99' }, merchant: 'Made-up Store', source: 'youtube_page' },
                { id: 'b', name: 'Lamp I use', url: 'https://amzn.to/3MaDeUp', price: null, merchant: 'Amazon', source: 'youtube_description' }] }
              : null) }
            : { query: async () => [{ id: 1, url: 'https://www.youtube.com/@MadeUpChef' }], create: async () => ({}), sendMessage: async () => null },
          scripting: { executeScript: async () => [] },
          commands: { getAll: async () => [{ name: '_execute_action', shortcut: 'Alt+Shift+V' }, { name: 'quick-save', shortcut: 'Alt+Shift+S' }, { name: 'open-library', shortcut: 'Alt+Shift+L' }, { name: 'track-account', shortcut: '' }] },
          permissions: { request: async () => true },
        };
      });
      const page = await ctx.newPage();
      const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
      await page.goto(`${EXT}popup.html`);
      await page.getByText('waiting in your Inbox').waitFor({ timeout: 10000 });
      check(await page.getByText('12', { exact: true }).isVisible(), `extension ${scheme}: popup shows the Inbox count with a link`);
      check(await page.getByText('Saving to Kitchen gadgets swipe file · signed in as Alex Demo (Google)').isVisible(), `extension ${scheme}: popup says which library and which account (Google) a save goes to`);
      check(await page.getByRole('region', { name: 'Track this creator' }).getByRole('button', { name: 'Track @madeupchef' }).isVisible(), `extension ${scheme}: a channel page offers Track @name in the popup`);
      await page.screenshot({ path: join(out, `extension-${scheme}-save.png`) });
      await page.getByRole('tab', { name: 'Search' }).click();
      const search = page.getByLabel('Search your library');
      await search.waitFor({ timeout: 5000 });
      check(await page.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Search your library'), `extension ${scheme}: Search opens with the box focused`);
      await page.getByRole('tab', { name: 'Save' }).click();
      await page.evaluate(() => (document.activeElement)?.blur?.());
      await page.keyboard.press('/');
      check(await search.waitFor({ timeout: 3000 }).then(() => true, () => false), `extension ${scheme}: / opens search when not typing`);
      await search.fill('pov blender');
      await page.getByText('POV: this made-up blender replaced my juicer').waitFor({ timeout: 5000 });
      check(await page.getByRole('option').count() === 1 && await page.getByText('@made.up.shop · pov, demo · in Inbox').isVisible(), `extension ${scheme}: search shows results with creator, tags and Inbox`);
      await page.screenshot({ path: join(out, `extension-${scheme}-search.png`) });
      await page.getByRole('tab', { name: 'Settings' }).click();
      await page.getByText('Keyboard shortcuts').waitFor({ timeout: 5000 });
      const keys = await page.locator('table.keys').innerText();
      check(/Alt\+Shift\+S/.test(keys) && /Not set/.test(keys) && /Search your library/.test(keys), `extension ${scheme}: Settings lists shortcuts (set and not set)`);
      check(await page.getByText('Toolbar icon count').isVisible() && await page.getByLabel(/Track" button on creator profiles/).isChecked(), `extension ${scheme}: Settings has the icon count and page button choices`);
      check(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), `extension ${scheme}: popup fits 380 px`);
      await page.screenshot({ path: join(out, `extension-${scheme}-settings.png`), fullPage: true });
      const opt = await ctx.newPage();
      opt.on('pageerror', (e) => errs.push(String(e)));
      await opt.setViewportSize({ width: 1100, height: 900 });
      await opt.goto(`${EXT}options.html`);
      check(await opt.getByRole('heading', { name: 'Video Library settings' }).waitFor({ timeout: 10000 }).then(() => true, () => false) && await opt.getByText('Keyboard shortcuts').isVisible(), `extension ${scheme}: the options page opens with settings and shortcuts`);
      check(await opt.getByRole('region', { name: 'Your account' }).getByText('Alex Demo').isVisible(), `extension ${scheme}: the options page shows who is signed in`);
      await opt.screenshot({ path: join(out, `extension-${scheme}-options.png`), fullPage: true });
      // 0.8.2: the account button: who is signed in, Switch account, Sign out
      await page.bringToFront();
      check(await page.getByRole('region', { name: 'Your account' }).getByText('alex.demo@example.com', { exact: true }).isVisible() && await page.getByRole('region', { name: 'Your account' }).getByRole('button', { name: 'Switch account' }).isVisible(), `extension ${scheme}: Settings shows who is signed in with Switch account`);
      check(await page.getByText("1 save hasn't sent yet").first().isVisible(), `extension ${scheme}: it says an unsent save stays for this account`);
      await page.getByRole('button', { name: 'Account: Alex Demo' }).click();
      const menu = page.getByRole('menu', { name: 'Account' });
      check(await menu.isVisible() && await menu.getByText('Alex Demo').isVisible() && await menu.getByRole('menuitem', { name: 'Switch account' }).isVisible() && await menu.getByRole('menuitem', { name: 'Sign out' }).isVisible(), `extension ${scheme}: the account button opens name, email, Switch account and Sign out`);
      check(!(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), `extension ${scheme}: the account menu fits 380 px`);
      await page.screenshot({ path: join(out, `extension-${scheme}-account.png`) });
      // 0.8.4: Products (N) in the popup on a YouTube video
      const vp = await ctx.newPage();
      vp.on('pageerror', (e) => errs.push(String(e)));
      await vp.goto(`${EXT}popup.html`);
      await vp.evaluate(() => localStorage.setItem('e2e-video', '1'));
      await vp.reload();
      const prods = vp.getByRole('button', { name: 'Products (2)' });
      check(await prods.waitFor({ timeout: 10000 }).then(() => true, () => false), `extension ${scheme}: popup shows Products (2) on a video that shows two`);
      await prods.click();
      check(await vp.getByText('$49.99 · Made-up Store').isVisible() && await vp.getByText('Amazon · link in the description').isVisible(), `extension ${scheme}: each product with price, shop and where it was read`);
      await vp.getByRole('button', { name: 'Save 2 products' }).click();
      check(await vp.getByText('Saved 2 products in Kitchen gadgets swipe file, linked to this video').waitFor({ timeout: 5000 }).then(() => true, () => false)
        && await vp.evaluate(() => window.__sent.includes('save-products')), `extension ${scheme}: Save 2 products saves them linked to the video`);
      check(await vp.getByRole('button', { name: 'Add product by hand' }).isVisible(), `extension ${scheme}: Add product by hand is offered`);
      check(!(await vp.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)), `extension ${scheme}: the Products section fits 380 px`);
      await vp.screenshot({ path: join(out, `extension-${scheme}-products.png`), fullPage: true });
      await vp.evaluate(() => localStorage.removeItem('e2e-video'));
      await vp.close();
      await menu.getByRole('menuitem', { name: 'Switch account' }).click();
      const back = await page.getByRole('heading', { name: 'Sign in with another account' }).waitFor({ timeout: 5000 }).then(() => true, () => false);
      check(back && await page.getByText(/Signed out of alex\.demo@example\.com\. Pick another Google account/).isVisible() && await page.getByRole('button', { name: 'Continue with Google' }).isVisible(),
        `extension ${scheme}: Switch account shows sign-in with Google and says who was signed out`);
      check(await page.getByText(/1 save made with a•••@example\.com will send when that account signs in again/).isVisible(), `extension ${scheme}: saves of the last account are said to wait for it`);
      await page.screenshot({ path: join(out, `extension-${scheme}-switched.png`) });
      await opt.reload();
      check(await opt.getByRole('button', { name: 'Continue with Google' }).waitFor({ timeout: 8000 }).then(() => true, () => false), `extension ${scheme}: the options page offers sign-in when signed out`);
      check(errs.length === 0, `extension ${scheme}: no page errors${errs.length ? ' ' + errs[0] : ''}`);
      await ctx.close();
    }
  } finally { await browser2.close(); extServer.close(); }
}
const failed = results.filter((r) => !r).length;
console.log(failed ? `${failed} FAILED of ${results.length}` : `ALL ${results.length} RENDER CHECKS PASSED`);
process.exit(failed ? 1 : 0);
