// v0.9.0 render and behaviour check, in headless Chromium with every request stubbed (made-up data only):
// 1. The extension's page script (the built content-scripts/video.js and feed.js) on made-up TikTok and Instagram
//    profiles and a YouTube channel page, with chrome.* stubbed: only the Track pill and "Creator stats & sort" show,
//    nothing is cut off at the window's edge (wide and narrow windows), the Instagram Reels tab offers Track, the Sort
//    panel lists the loaded videos with the page's own numbers (TikTok's list answer read as the page fetched it), sorts
//    with unknown values last, and its buttons send one message. The page's grid is never reordered.
// 2. The web app (production build): the Library sort menu (fewest views, engagement…), YouTube Shorts filter, the
//    Competitors cards (followers, videos, total likes or views, Top 5 / Lowest 5, "—" with a reason) and a creator's
//    page sortable either way, at phone and desktop sizes in light and dark, with no sideways scroll.
// Usage: CHROME=/path/to/chrome [ICU_DATA=/path/to/icu/data] node e2e/render-v09.mjs
//   (needs `npm run build` first: apps/web/dist and apps/extension/.output/chrome-mv3)
import http from 'node:http';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, extname, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, webkit, devices } from 'playwright-core';

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, '..', 'apps', 'web', 'dist');
const extDir = join(here, '..', 'apps', 'extension', '.output', 'chrome-mv3');
const fixtures = join(here, '..', 'packages', 'core', 'test', 'fixtures');
const out = join(here, 'out', 'v09'); mkdirSync(out, { recursive: true });
const results = [];
const check = (ok, what) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}: ${what}`); };
const launch = () => chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--no-zygote', ...(process.env.CHROME_SUBPROCESS ? [`--browser-subprocess-path=${process.env.CHROME_SUBPROCESS}`] : [])] });

// ---------- 1. Extension page script on made-up profile pages ----------
const videoJs = readFileSync(process.env.VIDEO_JS ?? join(extDir, 'content-scripts', 'video.js'), 'utf8'); // VIDEO_JS: check an older build
const feedJs = readFileSync(join(extDir, 'content-scripts', 'feed.js'), 'utf8');
const ttList = { itemList: [
  { id: '7400000000000000001', author: { uniqueId: 'made.up.kitchen' }, createTime: 1766000000, desc: 'Mini blender for dorm smoothies', isPinnedItem: true, stats: { playCount: 4200000, diggCount: 310000, commentCount: 1200, shareCount: 5400, collectCount: 22000 } },
  { id: '7400000000000000002', author: { uniqueId: 'made.up.kitchen' }, createTime: 1766100000, desc: 'Egg cooker test', stats: { playCount: 12300, diggCount: 2100, commentCount: 40, shareCount: 12, collectCount: 300 } },
  { id: '7400000000000000003', author: { uniqueId: 'made.up.kitchen' }, createTime: 1766200000, desc: 'Knife sharpener', statsV2: { playCount: '987', diggCount: '900', commentCount: '51', shareCount: '7', collectCount: '60' } },
] };
const ytInfo = { platform: 'youtube', handle: '@madeupchef', accountId: '00000000-0000-4000-8000-0000000000d2', tracked: true, libraryName: 'Kitchen gadgets swipe file', lastError: null,
  stats: { followers: 1230000, following: null, total_likes: null, video_count: 340, total_views: 98000000, source: 'youtube_api', checked_at: new Date(Date.now() - 3 * 3600_000).toISOString() },
  videos: [
    { id: 'y1', platform_id: 'madeupV0001', url: 'https://www.youtube.com/watch?v=madeupV0001', title: 'I tested every made-up air fryer', caption: null, published_at: '2026-12-01T00:00:00Z', views: 2400000, likes: 51000, comments: 3100, shares: null, saves: null, checked_at: null },
    { id: 'y2', platform_id: 'madeupV0002', url: 'https://www.youtube.com/watch?v=madeupV0002', title: 'Made-up knife skills in 60 seconds', caption: null, published_at: '2026-12-10T00:00:00Z', views: 88000, likes: null, comments: 410, shares: null, saves: null, checked_at: null },
    { id: 'y3', platform_id: 'madeupV0003', url: 'https://www.youtube.com/watch?v=madeupV0003', title: 'Made-up pantry tour', caption: null, published_at: '2026-11-20T00:00:00Z', views: null, likes: null, comments: null, shares: null, saves: null, checked_at: null },
  ] };

async function profilePage(browser, { url, html, viewport, scheme = 'light', name }) {
  const ctx = await browser.newContext({ viewport, colorScheme: scheme, serviceWorkers: 'block' });
  await ctx.addInitScript(([info]) => {
    window.__sent = [];
    const answers = {
      'get-prefs': { badge: 'both', quickPanel: true, trackButton: true, productButton: true },
      'account-status': null, lookup: null, 'creator-info': info,
      'creator-send': { ok: true, libraryName: 'Kitchen gadgets swipe file', accountId: '00000000-0000-4000-8000-0000000000d1', videos: 3, saved: 1, already: 0, tracked: true },
    };
    const listeners = [];
    window.chrome = {
      runtime: { id: 'madeupextensionid', getManifest: () => ({ version: '0.9.0' }), getURL: (p) => `chrome-extension://madeupextensionid/${p}`,
        sendMessage: async (m) => { window.__sent.push(m); return { ok: true, data: answers[m.type] ?? null }; },
        onMessage: { addListener: (l) => listeners.push(l), removeListener() {} } },
      storage: { onChanged: { addListener() {}, removeListener() {} }, local: { get: async () => ({}) } },
    };
    window.browser = window.chrome;
  }, [ytInfo]);
  // The page-world list reader, as Chrome runs it: before the page's own scripts
  await ctx.addInitScript({ content: feedJs });
  await ctx.route('**/*', async (route) => {
    const u = new URL(route.request().url());
    if (u.pathname.startsWith('/api/post/item_list')) return route.fulfill({ json: ttList });
    if (u.href.startsWith(url)) return route.fulfill({ contentType: 'text/html', body: html });
    return route.fulfill({ status: 404, body: '' });
  });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(url);
  await page.addScriptTag({ content: videoJs });
  await page.waitForFunction(() => !!document.getElementById('vl-save-host') || !!document.querySelector('[data-vl-version]'), null, { timeout: 8000 }).catch(() => undefined);
  await page.waitForTimeout(1500);
  return { ctx, page, errors };
}

/** Every shown element of the page button inside the window (none cut off at an edge). */
const inWindow = (page) => page.evaluate(() => {
  const host = document.querySelector('[data-vl-version]');
  const root = host?.shadowRoot;
  if (!root) return { ok: false, why: 'no page button' };
  const shown = [...Array.from(root.querySelectorAll('button.tagbtn, button.prodbtn, button.statsbtn, .cpanel')), ...Array.from(root.children).filter((e) => e.tagName === 'BUTTON')].filter((e) => getComputedStyle(e).display !== 'none');
  const bad = shown.filter((e) => { const r = e.getBoundingClientRect(); return r.left < 0 || r.top < 0 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5 || r.width === 0; });
  return { ok: bad.length === 0 && shown.length > 0, shown: shown.map((e) => e.className || e.textContent.trim().slice(0, 20)), bad: bad.map((e) => `${e.className}:${JSON.stringify(e.getBoundingClientRect())}`) };
});
const shadow = (page, sel) => page.evaluate((s) => {
  const root = document.querySelector('[data-vl-version]')?.shadowRoot;
  // MAIN: the page button itself (the Save or Track pill), a direct child of the shadow root
  const list = s === 'MAIN' ? Array.from(root?.children ?? []).filter((e) => e.tagName === 'BUTTON' && !e.className) : Array.from(root?.querySelectorAll(s) ?? []);
  return list.map((e) => ({ text: e.textContent.trim(), shown: getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().width > 0, title: e.getAttribute('title') }));
}, sel);
const click = (page, sel, text) => page.evaluate(([s, t]) => {
  const root = document.querySelector('[data-vl-version]')?.shadowRoot;
  const el = Array.from(root?.querySelectorAll(s) ?? []).find((e) => !t || e.textContent.trim() === t);
  el?.click(); return !!el;
}, [sel, text]);

const ttHtml = readFileSync(join(fixtures, 'tiktok-profile-stats.html'), 'utf8')
  // The made-up page asks for its own video list after load, as TikTok does (the extension only reads the answer)
  .replace('</body>', '<script>setTimeout(() => { const x = new XMLHttpRequest(); x.open("GET", "/api/post/item_list/?count=35&cursor=0"); x.send(); }, 300);</script></body>');
const igHtml = readFileSync(join(fixtures, 'instagram-profile-reels.html'), 'utf8');
const ytHtml = '<!doctype html><html><head><title>Made-up Chef - YouTube</title></head><body><ytd-app><div id="channel-header"><h1>Made-up Chef</h1></div></ytd-app></body></html>';

if (!process.env.ONLY || process.env.ONLY.split(',').includes('extension')) {
  const browser = await launch();
  try {
    for (const [vp, scheme] of [[{ width: 1280, height: 800 }, 'light'], [{ width: 700, height: 640 }, 'dark']]) {
      const tag = `${vp.width}px ${scheme}`;
      // TikTok profile
      const tt = await profilePage(browser, { url: 'https://www.tiktok.com/@made.up.kitchen', html: ttHtml, viewport: vp, scheme });
      const main = await shadow(tt.page, 'MAIN');
      check(main.some((b) => b.text === 'Track @made.up.kitchen' && b.shown), `tiktok ${tag}: the Track pill shows ${JSON.stringify(main)}`);
      check((await shadow(tt.page, '.statsbtn'))[0]?.shown === true, `tiktok ${tag}: "Creator stats & sort" shows`);
      check(!(await shadow(tt.page, '.tagbtn'))[0]?.shown && !(await shadow(tt.page, '.prodbtn'))[0]?.shown, `tiktok ${tag}: "+ Tag & note" and the product button stay hidden on a profile (0.8 bug)`);
      let w = await inWindow(tt.page);
      check(w.ok, `tiktok ${tag}: every page button is fully inside the window ${w.bad?.length ? JSON.stringify(w.bad) : ''}`);
      const gridBefore = await tt.page.evaluate(() => Array.from(document.querySelectorAll('[data-e2e="user-post-item"] a')).map((a) => a.getAttribute('href')).join());
      await tt.page.screenshot({ path: join(out, `ext-tiktok-${vp.width}-${scheme}-buttons.png`) });
      check(await click(tt.page, '.statsbtn'), `tiktok ${tag}: the stats button opens the panel`);
      await tt.page.waitForTimeout(2600); // the panel reads the page again every 2 s
      const kpi = (await shadow(tt.page, '.cpanel .kpi dd')).map((k) => k.text);
      check(JSON.stringify(kpi) === JSON.stringify(['1.23M', '321', '98.8M', '456']), `tiktok ${tag}: followers, following, total likes and videos from the page's own data (${kpi})`);
      const loaded = (await shadow(tt.page, '.cpanel .loaded'))[0]?.text ?? '';
      check(/^3 videos loaded — keep scrolling to load more/.test(loaded), `tiktok ${tag}: says how many are loaded and to scroll for more ("${loaded.slice(0, 60)}")`);
      const cardsOf = async () => (await shadow(tt.page, '.cpanel .grid .ct')).map((c) => c.text);
      check(JSON.stringify(await cardsOf()) === JSON.stringify(['Mini blender for dorm smoothies', 'Egg cooker test', 'Knife sharpener']), `tiktok ${tag}: opens as a grid of covers, most views first`);
      await tt.page.screenshot({ path: join(out, `ext-tiktok-${vp.width}-${scheme}-grid.png`) });
      await tt.page.evaluate(() => document.querySelector('[data-vl-version]').shadowRoot.querySelector('.cpanel .chip[data-key="list"]').click());
      const rows = async () => (await shadow(tt.page, '.cpanel tbody td.cap')).map((c) => c.text);
      check(JSON.stringify(await rows()) === JSON.stringify(['Mini blender for dorm smoothies', 'Egg cooker test', 'Knife sharpener']), `tiktok ${tag}: most views first`);
      const likes = (await shadow(tt.page, '.cpanel tbody tr td:nth-child(5)')).map((c) => c.text);
      check(JSON.stringify(likes) === JSON.stringify(['310K', '2.1K', '900']), `tiktok ${tag}: likes from TikTok's own list answer, read as the page fetched it (${likes})`);
      check(await tt.page.evaluate(() => performance.getEntriesByType('resource').filter((r) => r.name.includes('/api/post/item_list')).length) === 1, `tiktok ${tag}: no request of the extension's own (only the page's one list request)`);
      await tt.page.evaluate(() => { const root = document.querySelector('[data-vl-version]').shadowRoot; const likes = () => root.querySelector('.cpanel .chip[data-key="likes"]').click(); likes(); likes(); });
      check(JSON.stringify(await rows()) === JSON.stringify(['Knife sharpener', 'Egg cooker test', 'Mini blender for dorm smoothies']), `tiktok ${tag}: fewest likes first`);
      w = await inWindow(tt.page);
      check(w.ok, `tiktok ${tag}: the panel is fully inside the window ${w.bad?.length ? JSON.stringify(w.bad) : ''}`);
      check(await tt.page.evaluate(() => document.querySelector('[data-vl-version]').shadowRoot.querySelector('.cpanel').scrollWidth <= document.querySelector('[data-vl-version]').shadowRoot.querySelector('.cpanel').clientWidth + 1), `tiktok ${tag}: the panel has no sideways scroll (the table scrolls inside it)`);
      await tt.page.screenshot({ path: join(out, `ext-tiktok-${vp.width}-${scheme}-panel.png`) });
      await click(tt.page, '.cpanel .act', 'Send stats to Competitors');
      await tt.page.waitForTimeout(300);
      const sent = await tt.page.evaluate(() => window.__sent.filter((m) => m.type === 'creator-send'));
      check(sent.length === 1 && sent[0].request.track === true && sent[0].request.items.length === 3 && sent[0].request.stats.followers === 1234567 && sent[0].request.items.find((i) => i.platform_id === '7400000000000000003').saves === 60,
        `tiktok ${tag}: Send stats to Competitors sends one message with the totals and all loaded videos`);
      check(/Sent @made.up.kitchen’s numbers and 3 videos to Competitors/.test((await shadow(tt.page, '.cpanel .msg'))[0]?.text ?? ''), `tiktok ${tag}: and says so`);
      const gridAfter = await tt.page.evaluate(() => Array.from(document.querySelectorAll('[data-e2e="user-post-item"] a')).map((a) => a.getAttribute('href')).join());
      check(gridBefore === gridAfter, `tiktok ${tag}: TikTok's own grid is never reordered`);
      check(tt.errors.length === 0, `tiktok ${tag}: no page errors ${tt.errors[0] ?? ''}`);
      await tt.ctx.close();

      // Instagram profile, Reels tab (0.8: no Track button here)
      const ig = await profilePage(browser, { url: 'https://www.instagram.com/made.up.travel/reels/', html: igHtml, viewport: vp, scheme });
      const igMain = await shadow(ig.page, 'MAIN');
      check(igMain.some((b) => b.text === 'Track @made.up.travel' && b.shown), `instagram ${tag}: the Reels tab of a profile offers Track @name (0.8 bug) ${JSON.stringify(igMain)}`);
      check((await shadow(ig.page, '.statsbtn'))[0]?.shown === true && (await inWindow(ig.page)).ok, `instagram ${tag}: stats button shows, nothing cut off`);
      await click(ig.page, '.statsbtn');
      await ig.page.waitForTimeout(400);
      await ig.page.screenshot({ path: join(out, `ext-instagram-${vp.width}-${scheme}-grid.png`) });
      await ig.page.evaluate(() => document.querySelector('[data-vl-version]').shadowRoot.querySelector('.cpanel .chip[data-key="list"]').click());
      const igk = (await shadow(ig.page, '.cpanel .kpi dd')).map((k) => k.text);
      check(JSON.stringify(igk) === JSON.stringify(['266M', '151', '32.3K', '—']), `instagram ${tag}: followers (exact from the header), following, posts; total likes "—" (${igk})`);
      check(/no account total/.test((await shadow(ig.page, '.cpanel .kpi .why'))[0]?.text ?? ''), `instagram ${tag}: with the reason`);
      check(JSON.stringify((await shadow(ig.page, '.cpanel tbody td.cap')).length) === '3' && (await shadow(ig.page, '.cpanel tbody tr td:nth-child(4)')).map((c) => c.text).join() === '4.2M,18.6K,1.2K', `instagram ${tag}: Reels with the views their tiles show`);
      await ig.page.screenshot({ path: join(out, `ext-instagram-${vp.width}-${scheme}-panel.png`) });
      check(ig.errors.length === 0, `instagram ${tag}: no page errors ${ig.errors[0] ?? ''}`);
      await ig.ctx.close();

      // YouTube channel page: numbers from the library (YouTube's official API), never from the page
      const yt = await profilePage(browser, { url: 'https://www.youtube.com/@madeupchef', html: ytHtml, viewport: vp, scheme });
      check((await shadow(yt.page, '.statsbtn'))[0]?.shown === true && (await inWindow(yt.page)).ok, `youtube ${tag}: stats button shows on a channel page, nothing cut off`);
      await click(yt.page, '.statsbtn');
      await yt.page.waitForTimeout(500);
      await yt.page.screenshot({ path: join(out, `ext-youtube-${vp.width}-${scheme}-grid.png`) });
      await yt.page.evaluate(() => document.querySelector('[data-vl-version]').shadowRoot.querySelector('.cpanel .chip[data-key="list"]').click());
      const ytk = (await shadow(yt.page, '.cpanel .kpi dd')).map((k) => k.text);
      check(JSON.stringify(ytk) === JSON.stringify(['1.23M', '340', '98M', '—']), `youtube ${tag}: subscribers, videos and total views from the YouTube Data API (${ytk})`);
      check(/From YouTube’s official API · checked 3 h ago/.test((await shadow(yt.page, '.cpanel .src'))[0]?.text ?? ''), `youtube ${tag}: says where the numbers came from`);
      const ytRows = (await shadow(yt.page, '.cpanel tbody td.cap')).map((c) => c.text);
      check(ytRows[0] === 'I tested every made-up air fryer' && ytRows[2] === 'Made-up pantry tour', `youtube ${tag}: top videos by views, unknown last`);
      check((await shadow(yt.page, '.cpanel .act')).map((b) => b.text).join() === 'Check now,Export CSV,Open Competitors', `youtube ${tag}: Check now (no saving from the page)`);
      check(await yt.page.evaluate(() => window.__sent.some((m) => m.type === 'creator-info')), `youtube ${tag}: asked the library, not the page`);
      await yt.page.screenshot({ path: join(out, `ext-youtube-${vp.width}-${scheme}-panel.png`) });
      check(yt.errors.length === 0, `youtube ${tag}: no page errors ${yt.errors[0] ?? ''}`);
      await yt.ctx.close();
    }
  } finally { await browser.close(); }
}

// ---------- 2. Web app ----------
if (!process.env.ONLY || process.env.ONLY.split(',').some((x) => x !== 'extension')) {
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json' };
  const server = http.createServer((req, res) => {
    const p = join(dist, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    const file = existsSync(p) && !/[\\/]$/.test(p) ? p : join(dist, 'index.html');
    res.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream' }); res.end(readFileSync(file));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const APP = `http://127.0.0.1:${server.address().port}/`;
  const SB = 'https://uscxrjuwvhhoufkdkpnf.supabase.co';
  const LIB = '00000000-0000-4000-8000-0000000000aa';
  const UID = '00000000-0000-4000-8000-000000000001';
  const b64u = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const jwt = `${b64u({ alg: 'HS256', typ: 'JWT' })}.${b64u({ sub: UID, role: 'authenticated', exp, email: 'alex.demo@example.com' })}.madeupsignature`;
  const anon = `${b64u({ alg: 'HS256', typ: 'JWT' })}.${b64u({ role: 'anon', iss: 'supabase' })}.madeupsig`;
  const day = 86400_000; const now = Date.now(); const iso = (ms) => new Date(ms).toISOString();
  const ACC = { tt: '00000000-0000-4000-8000-0000000000d1', yt: '00000000-0000-4000-8000-0000000000d2', ig: '00000000-0000-4000-8000-0000000000d3', ig2: '00000000-0000-4000-8000-0000000000d4' };
  const accounts = [
    { id: ACC.tt, platform: 'tiktok', handle: 'made.up.kitchen', display_name: 'Made-up Kitchen', url: 'https://www.tiktok.com/@made.up.kitchen', tracked: true, post_limit: 20, updated_at: iso(now), last_checked_at: null, last_error: null,
      bio: 'Made-up recipes for tiny kitchens.\nNew video every Tuesday, one pan and no stress. Business: hello@example.com', category: null, bio_link: 'https://www.example.com/made-up-shop', verified: true, avatar_url: 'https://example.com/missing.jpg',
      followers: 1234567, following: 321, total_likes: '98765432', video_count: 456, total_views: null, stats_source: 'tiktok_page', stats_checked_at: iso(now - 2 * 3600_000), account_snapshots: [{ followers: 1234567, taken_at: iso(now - 2 * 3600_000) }], videos: [{ count: 6 }] },
    { id: ACC.yt, platform: 'youtube', handle: 'UCmadeupmadeupmadeup0001', display_name: 'Made-up Chef', url: 'https://www.youtube.com/@madeupchef', tracked: true, post_limit: 20, updated_at: iso(now), last_checked_at: iso(now - 3600_000), last_error: null,
      followers: 1230000, following: null, total_likes: null, video_count: 340, total_views: 98000000, stats_source: 'youtube_api', stats_checked_at: iso(now - 3600_000), account_snapshots: [], videos: [{ count: 3 }] },
    { id: ACC.ig, platform: 'instagram', handle: 'made.up.travel', display_name: null, url: 'https://www.instagram.com/made.up.travel/', tracked: true, post_limit: 20, updated_at: iso(now), last_checked_at: null, last_error: null,
      followers: null, following: null, total_likes: null, video_count: null, total_views: null, stats_source: null, stats_checked_at: null, account_snapshots: [], videos: [{ count: 0 }] },
    { id: ACC.ig2, platform: 'instagram', handle: 'made.up.cafe', display_name: 'Made-up Cafe', url: 'https://www.instagram.com/made.up.cafe/', tracked: false, post_limit: 20, updated_at: iso(now), last_checked_at: null, last_error: null,
      bio: 'Coffee and cakes', category: 'Coffee shop', bio_link: null, verified: false, avatar_url: null,
      followers: 5100, following: 151, total_likes: null, video_count: 320, total_views: null, stats_source: 'instagram_api', stats_checked_at: iso(now - day), account_snapshots: [], videos: [{ count: 1 }] },
  ];
  const vid = (i, o) => ({ id: `00000000-0000-4000-8000-0000000001${String(i).padStart(2, '0')}`, platform: 'tiktok', platform_id: `74000000000000001${String(i).padStart(2, '0')}`, format: 'short', source: 'saved',
    url: `https://www.tiktok.com/@made.up.kitchen/video/74000000000000001${String(i).padStart(2, '0')}`, title: null, caption: `Made-up video ${i}`, notes: null, thumbnail_url: null,
    published_at: iso(now - i * 2 * day), created_at: iso(now - i * day), folder_id: null, account_id: ACC.tt, in_inbox: false, archived_at: null, saved_via: 'extension',
    accounts: { handle: 'made.up.kitchen', display_name: 'Made-up Kitchen' }, profiles: { display_name: 'Alex Demo' }, video_tags: [], alerts: null, video_products: [], breakdowns: null,
    video_stats: [], views: null, likes: null, comments: null, shares: null, saves: null, counts_source: 'tiktok_page', counts_checked_at: iso(now - 2 * 3600_000), ...o });
  const st = (views, likes, comments = null, shares = null) => [{ views, likes, comments, shares, taken_at: iso(now - 3600_000) }];
  const videos = [
    vid(1, { caption: 'Mini blender for dorm smoothies', video_stats: st(4200000, 310000, 1200, 5400), views: 4200000, likes: 310000, comments: 1200, shares: 5400, saves: 22000, alerts: { ratio: 6.2 } }),
    vid(2, { caption: 'Egg cooker test', video_stats: st(12300, 2100, 40, 12), views: 12300, likes: 2100, comments: 40, shares: 12, saves: 300 }),
    vid(3, { caption: 'Knife sharpener', video_stats: st(987, 900, 51, 7), views: 987, likes: 900, comments: 51, shares: 7, saves: 60 }),
    vid(4, { caption: 'Made-up toaster (no numbers yet)', video_stats: [], counts_source: null, counts_checked_at: null }),
    vid(5, { platform: 'youtube', platform_id: 'madeupS0005', format: 'short', url: 'https://www.youtube.com/shorts/madeupS0005', title: 'Made-up 30 second pasta', caption: null, account_id: ACC.yt, accounts: { handle: 'UCmadeupmadeupmadeup0001', display_name: 'Made-up Chef' },
      video_stats: st(88000, 4000, 300), views: 88000, likes: 4000, comments: 300, counts_source: 'youtube_api', counts_checked_at: iso(now - 3600_000) }),
    vid(6, { platform: 'youtube', platform_id: 'madeupL0006', format: 'long', url: 'https://www.youtube.com/watch?v=madeupL0006', title: 'I tested every made-up air fryer', caption: null, account_id: ACC.yt, accounts: { handle: 'UCmadeupmadeupmadeup0001', display_name: 'Made-up Chef' },
      video_stats: st(2400000, 51000, 3100), views: 2400000, likes: 51000, comments: 3100, counts_source: 'youtube_api', counts_checked_at: iso(now - 3600_000) }),
  ];
  const top = (accId, kind) => {
    const list = videos.filter((v) => v.account_id === accId && v.views != null).sort((a, b) => (kind === 'top' ? b.views - a.views : a.views - b.views)).slice(0, 5);
    return list.map((v, i) => ({ account_id: accId, kind, rank: i + 1, id: v.id, platform: v.platform, format: v.format, url: v.url, title: v.title, caption: v.caption, thumbnail_url: null, published_at: v.published_at,
      views: String(v.views), likes: v.likes, comments: v.comments, shares: v.shares, saves: v.saves, counts_source: v.counts_source, counts_checked_at: v.counts_checked_at }));
  };

  // 0.12.0: one planned idea with an AI script; edits are kept, as the database would
  const ITEM = () => ({ id: '00000000-0000-4000-8000-0000000000c1', stage: 'scripted', title: 'Made-up knife test', due_date: new Date(now).toLocaleDateString('en-CA'), assignee_id: UID, version: 1, video_id: null, hook: 'Your knife is lying to you', angle: null, notes: null, product_id: null, platforms: ['tiktok', 'reels', 'shorts'], repurpose: {}, videos: null,
    script: { kind: 'script', hooks: ['Your knife is lying to you', 'Stop buying dull knives', 'One pull. Sharp.'], beats: [{ label: 'Hook', say: 'Your knife is lying to you', show: 'knife' }, { label: 'Demo', say: 'Watch this tomato fall apart in one slice, then watch the old knife crush it.', show: 'tomato' }], on_screen_text: [], cta: 'Link is in the shop.', caption: 'Sharp in one pull', hashtags: ['kitchen', 'knife', 'gadgets', 'cooking', 'tools', 'chef'], length_seconds: 20 } });
  // 0.14.0: a month of readings, a channel with enough videos to compare, and products with costs and results
  const GROW = (f, df, v, dv) => Array.from({ length: 30 }, (_, i) => [iso(now - (29 - i) * day).slice(0, 10), Math.round(f + i * df + 900 * Math.sin(i)), v && v + i * dv, 340 + Math.floor(i / 4), null]);
  const MANY = Array.from({ length: 14 }, (_, i) => vid(20 + i, { platform: 'youtube', format: 'long', url: 'https://www.youtube.com/watch?v=madeupM00' + i, title: i % 2 ? `Is this made-up pan number ${i} worth it?` : 'A made-up kitchen tour', caption: null, account_id: ACC.yt, duration_s: i % 2 ? 240 : 900,
    published_at: iso(now - (10 + i * 5) * day), video_stats: st(i % 2 ? 90000 + i : 20000 + i, 900), views: i % 2 ? 90000 + i : 20000 + i, likes: 900 }));
  const PRODUCTS = [
    { id: '00000000-0000-4000-8000-0000000000e1', name: 'Made-up mini blender with a long name for a narrow phone', url: 'https://example.com/a', price: 29.9, currency: 'USD', price_text: null, commission_pct: null, shop_name: 'Made-up shop', notes: null, winning_angle: null, cost: 8, shipping: 4, fee_pct: 10, stage: 'testing', added_by: UID, added_at: iso(now - day),
      offers: [{ kind: 'supplier', name: 'Made-up supplier', price: 8, url: 'https://example.com/s' }, { kind: 'supplier', name: 'Second supplier', price: 9.5, url: null }, { kind: 'shop', name: 'Other made-up shop', price: 24.9, url: 'https://example.com/o' }] },
    { id: '00000000-0000-4000-8000-0000000000e2', name: 'Made-up egg cooker', url: null, price: 20, currency: 'USD', price_text: null, commission_pct: 15, shop_name: null, notes: null, winning_angle: null, cost: null, shipping: null, fee_pct: null, stage: 'idea', added_by: UID, added_at: iso(now - day), offers: [] },
  ];
  const MADE = [1, 2].map((i) => ({ ...ITEM(), id: `00000000-0000-4000-8000-000000000c9${i}`, title: `Blender ad ${i}`, hook: i === 1 ? 'Smoothies in ten seconds' : 'Stop buying smoothies', stage: 'posted', kind: 'ad', product_id: PRODUCTS[0].id, work: { result: i === 1 ? { views: 40000, spend: 50, sales: 299 } : { views: 9000, spend: 40, sales: 29.9 } } }));
  async function stub(page) {
    const ideas = page.ideas = [ITEM()];
    page.channels = [];
    // 0.13.0: a team: who may open what, and their tasks
    const SAM = '00000000-0000-4000-8000-000000000002';
    page.members = [{ user_id: UID, role: 'owner', areas: null, manager: false, paused: false }, { user_id: SAM, role: 'viewer', areas: [], manager: false, paused: false }];
    page.tasks = []; page.told = [];
    page.folders = [{ id: '00000000-0000-4000-8000-0000000000f1', name: 'TEST folder' }];
    await page.routeWebSocket(/.*/, (ws) => ws.close());
    await page.route('**/*', async (route) => {
      const u = new URL(route.request().url());
      if (u.origin === new URL(APP).origin) return route.continue();
      if (u.hostname.endsWith('workers.dev') && u.pathname === '/config') return route.fulfill({ json: { supabaseUrl: SB, anonKey: anon } });
      if (u.origin !== SB) return route.abort();
      const one = (route.request().headers()['accept'] ?? '').includes('vnd.pgrst.object');
      const p = u.pathname;
      if (p === '/auth/v1/settings') return route.fulfill({ json: { external: { google: true, email: true } } });
      if (p.startsWith('/auth/v1/')) return route.fulfill({ status: 401, json: {} });
      if (p === '/functions/v1/quick-save') return route.fulfill({ json: { vapidPublicKey: page.alertKey ?? null, telegramBot: null } });
      if (p === '/functions/v1/enrich-video' && route.request().postDataJSON()?.similar) return route.fulfill({ json: { ok: true, channels: [
        { id: 'UCmadeupmadeupmadeup0001', title: 'Made-up Chef', handle: '@madeupchef', url: 'https://www.youtube.com/channel/UCmadeupmadeupmadeup0001', thumb: null, country: 'US', subscribers: 1230000, videos: 340, views: 98000000, matches: 3, example: 'I tested every made-up air fryer' },
        { id: 'UCmadeupmadeupmadeup0009', title: 'Made-up gadgets with a very long channel name for a phone', handle: null, url: 'https://www.youtube.com/channel/UCmadeupmadeupmadeup0009', thumb: null, country: null, subscribers: 5400, videos: 61, views: 910000, matches: 1, example: 'Ten made-up kitchen gadgets that are longer than they need to be' }] } });
      if (p === '/functions/v1/enrich-video' && route.request().postDataJSON()?.taskIds) { page.told.push(route.request().postDataJSON().taskIds); return route.fulfill({ json: { ok: true } }); }
      if (p === '/functions/v1/enrich-video') return route.fulfill({ json: { ok: true, videos: 3 } });
      if (page.v14 && p === '/rest/v1/rpc/account_history') return route.fulfill({ json: { [ACC.yt]: GROW(1200000, 1100, 96000000, 70000), [ACC.tt]: GROW(1234000, 20, null, 0).slice(-1) } });
      if (page.v14 && p === '/rest/v1/rpc/video_momentum') return route.fulfill({ json: [{ video_id: videos[0].id, views: 4200000, gained: null }, { video_id: videos[1].id, views: 12300, gained: 900 }] });
      if (page.v14 && p === '/rest/v1/products' && route.request().method() === 'PATCH') { Object.assign(PRODUCTS.find((x) => `eq.${x.id}` === u.searchParams.get('id')), route.request().postDataJSON()); return route.fulfill({ status: 204, body: '' }); }
      if (p === '/rest/v1/rpc/creator_top_videos') return route.fulfill({ json: [...Object.values(ACC).flatMap((a) => [...top(a, 'top'), ...top(a, 'low')])] });
      if (p === '/rest/v1/rpc/library_people') return route.fulfill({ json: [{ user_id: UID, display_name: 'Alex Demo', role: 'owner' }, ...page.members.slice(1).map((m) => ({ user_id: m.user_id, display_name: 'Sam Demo', role: m.role }))] });
      if (p === '/rest/v1/library_members' && route.request().method() === 'PATCH') { Object.assign(page.members.find((m) => `eq.${m.user_id}` === u.searchParams.get('user_id')), route.request().postDataJSON()); return route.fulfill({ status: 204, body: '' }); }
      if (p === '/rest/v1/library_members' && u.searchParams.get('library_id')) return route.fulfill({ json: page.members });
      if (p === '/rest/v1/tasks' && route.request().method() === 'POST') { const add = [route.request().postDataJSON()].flat().map((t, i) => ({ id: `00000000-0000-4000-8000-00000000e${String(page.tasks.length + i + 1).padStart(3, '0')}`, status: 'todo', created_by: UID, link: null, note: null, feedback: null, sent_back: 0, first_submitted_at: null, submitted_at: null, approved_at: null, created_at: iso(now), ...t })); page.tasks.push(...add); return route.fulfill({ status: 201, json: add.map((t) => ({ id: t.id })) }); }
      if (p === '/rest/v1/tasks' && route.request().method() === 'HEAD') return route.fulfill({ status: 200, body: '', headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range', 'content-range': `*/${page.tasks.filter((t) => t.status === 'submitted' || (t.assignee_id === UID && t.status !== 'done')).length}` } });
      if (p === '/rest/v1/rpc/submit_task') { const b = route.request().postDataJSON(); Object.assign(page.tasks.find((t) => t.id === b.t), { status: 'submitted', link: b.work_link || null, note: b.work_note || null, first_submitted_at: iso(now), submitted_at: iso(now) }); return route.fulfill({ json: null }); }
      if (p === '/rest/v1/rpc/review_task') { const b = route.request().postDataJSON(); const t = page.tasks.find((x) => x.id === b.t); Object.assign(t, b.approve ? { status: 'done', approved_at: iso(now), feedback: b.comment || null } : { status: 'changes', feedback: b.comment, sent_back: t.sent_back + 1 }); return route.fulfill({ json: null }); }
      if (p === '/rest/v1/rpc/move_pipeline_item') { const b = route.request().postDataJSON(); const it = ideas.find((i) => i.id === b.item && i.version === b.expected_version); if (!it) return route.fulfill({ status: 400, json: { message: 'version changed' } }); it.stage = b.new_stage; it.version++; return route.fulfill({ json: it.version }); }
      if (p.startsWith('/rest/v1/rpc/')) return route.fulfill({ json: null });
      if (p === '/rest/v1/folders' && route.request().method() === 'PATCH') { Object.assign(page.folders.find((f) => `eq.${f.id}` === u.searchParams.get('id')), route.request().postDataJSON()); return route.fulfill({ status: 204, body: '' }); }
      if (p === '/rest/v1/folders' && route.request().method() === 'DELETE') { page.folders = page.folders.filter((f) => `eq.${f.id}` !== u.searchParams.get('id')); return route.fulfill({ status: 204, body: '' }); }
      if (p === '/rest/v1/pipeline_items' && route.request().method() === 'PATCH') { const it = ideas.find((i) => `eq.${i.id}` === u.searchParams.get('id') && `eq.${i.version}` === u.searchParams.get('version')); if (it) Object.assign(it, route.request().postDataJSON()); return route.fulfill({ json: it ? [{ id: it.id }] : [] }); }
      if (p === '/rest/v1/pipeline_items' && route.request().method() === 'POST') { let id; for (const row of [route.request().postDataJSON()].flat()) { id = `00000000-0000-4000-8000-000000000c${String(ideas.length + 1).padStart(2, '0')}`; ideas.push({ ...ITEM(), ...row, id, version: 1 }); } return route.fulfill({ json: { id } }); }
      if (p === '/rest/v1/pipeline_items' && route.request().method() === 'DELETE') { const ids = u.searchParams.get('id'); for (let i = ideas.length - 1; i >= 0; i--) if (ids.includes(ideas[i].id)) ideas.splice(i, 1); return route.fulfill({ status: 204, body: '' }); }
      if (p === '/rest/v1/pipeline_items' && u.searchParams.get('series')) { const s = u.searchParams.get('series'); return route.fulfill({ json: ideas.filter((i) => (s === 'not.is.null' ? i.series : `eq.${i.series}` === s && `neq.${i.id}` !== u.searchParams.get('id'))) }); }
      if (p === '/rest/v1/channels' && route.request().method() === 'POST') { for (const c of route.request().postDataJSON()) page.channels.push({ ...c, id: `00000000-0000-4000-8000-0000000000d${page.channels.length + 1}` }); return route.fulfill({ status: 201, body: '' }); }
      const table = p.replace('/rest/v1/', '');
      const acc = u.searchParams.get('account_id')?.match(/^eq\.(.+)$/)?.[1];
      const data = table === 'library_members' ? [{ role: 'owner', areas: null, manager: false, paused: false, ...page.me, libraries: page.me?.paused ? null : { id: LIB, name: 'Kitchen gadgets swipe file', outlier_threshold: 3 } }]
        : table === 'profiles' ? [{ display_name: 'Alex Demo' }]
        : page.v14 && table === 'videos' ? (acc ? [...videos.filter((v) => v.account_id === acc), ...(acc === ACC.yt ? MANY : [])] : videos.map((v, i) => (i < 2 ? { ...v, video_products: [{ products: { id: PRODUCTS[i].id, name: PRODUCTS[i].name } }] } : v)))
        : page.v14 && table === 'accounts' ? accounts.map((a) => (a.id === ACC.yt ? { ...a, last_checked_at: iso(now - 3 * day) } : a))
        : page.v14 && table === 'products' ? PRODUCTS
        : page.v14 && table === 'pipeline_items' ? MADE
        : table === 'videos' ? (acc ? videos.filter((v) => v.account_id === acc) : videos)
        : table === 'accounts' ? accounts
        : table === 'products' ? [{ id: '00000000-0000-4000-8000-0000000000e1', name: 'TEST product with a very long made-up name '.repeat(4).trim(), created_at: iso(now) }]
        : table === 'pipeline_items' ? ideas
        : page.v14 && table === 'video_products' ? [0, 1].map((i) => ({ product_id: PRODUCTS[0].id, video_id: videos[i].id, videos: i ? null : videos[0] })).concat({ product_id: PRODUCTS[1].id, video_id: videos[1].id, videos: videos[1] }).filter((l) => l.videos)
        : table === 'folders' ? page.folders
        : table === 'channels' ? page.channels
        : table === 'tasks' ? page.tasks
        : [];
      return route.fulfill({ json: one ? (data[0] ?? null) : data });
    });
  }

  const browser = process.env.WEBKIT ? await webkit.launch() : await launch(); // WEBKIT=1: Safari's engine, as an iPhone runs it
  try {
    for (const [name, viewport, mobile, scheme] of [['phone', { width: 390, height: 844 }, true, 'light'], ['small-phone', { width: 360, height: 740 }, true, 'dark'], ['tablet', { width: 768, height: 1024 }, true, 'light'], ['desktop', { width: 1366, height: 725 }, false, 'light'], ['desktop-dark', { width: 1366, height: 900 }, false, 'dark']]
      .filter(([n]) => !process.env.ONLY || process.env.ONLY.split(',').includes(n))) {
      const ctx = await browser.newContext({ ...(process.env.WEBKIT && mobile ? { userAgent: devices['iPhone 15'].userAgent } : {}), viewport, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 1, serviceWorkers: 'block', colorScheme: scheme });
      await ctx.addInitScript(([sb, a, token, uid, e]) => {
        if (window.top !== window) return;
        // 0.11.0: a stand-in extension that works through its creators, one per question
        let job = null;
        const answer = (m) => { if (m.type === 'vl-job-start') { job = { kind: m.job.kind, links: m.job.links, at: 0, running: true, text: '12 of 240+ · 96 MB · 6.1 MB/s', results: [], asked: m.job }; window.__job = m.job; return m.job.links.length; }
          if (m.type === 'vl-job-status' && job?.running && job.seen) { job.results.push({ link: job.links[job.at], ok: job.at === 0, text: job.at ? 'No videos showed on this profile.' : 'Downloaded 240 videos' }); job.at++; if (job.asked.folder && job.at === 1 && !job.went) { job.running = false; job.paused = true; job.text = 'Paused: Chrome was closed'; } else if (job.at >= job.links.length) { job.running = false; job.text = 'Finished: 1 done, 1 failed'; } }
          if (m.type === 'vl-job-resume') { job.running = true; job.paused = false; job.went = true; }
          if (job) job.seen = true; return m.type === 'vl-ping' ? '0.11.0' : structuredClone(job); };
        window.chrome = { ...window.chrome, runtime: { sendMessage: (_id, m, cb) => setTimeout(() => cb({ ok: true, data: answer(m) }), 20) } };
        localStorage.setItem('vl-web-config', JSON.stringify({ supabaseUrl: sb, anonKey: a }));
        localStorage.setItem('sb-uscxrjuwvhhoufkdkpnf-auth-token', JSON.stringify({ access_token: token, refresh_token: 'made-up-refresh', expires_at: e, expires_in: 3600, token_type: 'bearer',
          user: { id: uid, email: 'alex.demo@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-12-01T00:00:00Z' } }));
      }, [SB, anon, jwt, UID, exp]);
      const page = await ctx.newPage();
      page.setDefaultTimeout(10000);       const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
      await stub(page);
      const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

      // Library sort
      await page.goto(`${APP}#/library`);
      await page.getByText('Mini blender for dorm smoothies').first().waitFor({ timeout: 15000 });
      const sort = page.getByLabel('Sort');
      const opts = await sort.locator('option').allInnerTexts();
      check(['Newest saves', 'Oldest saves', 'Most views', 'Fewest views', 'Most likes', 'Fewest likes', 'Most comments', 'Engagement % (calculated)', 'Outlier score', 'Views per day (rising fast)'].every((o) => opts.includes(o)), `${name}: Library sort menu has most/fewest views and likes, comments, engagement, outlier, oldest`);
      const titles = () => page.locator('.vcard-title').allInnerTexts();
      await sort.selectOption('views_asc');
      let t = await titles();
      check(t[0] === 'Knife sharpener' && t[t.length - 1] === 'Made-up toaster (no numbers yet)', `${name}: fewest views first, a video with no views last (${t.join(' | ')})`);
      check(await page.getByText(/1 has no view count, listed last/).isVisible(), `${name}: says how many have no view count`);
      await sort.selectOption('views');
      t = await titles();
      check(t[0] === 'Mini blender for dorm smoothies' && t[t.length - 1] === 'Made-up toaster (no numbers yet)', `${name}: most views first, unknown still last`);
      await sort.selectOption('engagement');
      t = await titles();
      check(t[0] === 'Knife sharpener', `${name}: engagement % (calculated) puts the most engaged first`);
      check(await page.locator('.vcard-stats').first().innerText().then((s) => /eng\./.test(s)), `${name}: cards show engagement`);
      await page.getByLabel('Platform').selectOption('shorts');
      t = await titles();
      check(t.length === 1 && t[0] === 'Made-up 30 second pasta', `${name}: YouTube Shorts filter`);
      await page.getByLabel('Platform').selectOption('');
      check(await fits(), `${name}: Library fits the width`);
      await page.screenshot({ path: join(out, `${name}-library-sort.png`) });

      // Competitors
      await page.goto(`${APP}#/accounts`);
      await page.locator('.creator-card').first().waitFor({ timeout: 10000 });
      check(await page.locator('.creator-card').count() === 3, `${name}: the creators you track come first`);
      await page.getByRole('tab', { name: /^All \(4\)/ }).click();
      check(await page.locator('.creator-card').count() === 4, `${name}: one card per creator`);
      const ttCard = page.locator('.creator-card').filter({ hasText: 'Made-up Kitchen' });
      check(/Followers\s*1\.23M/i.test(await ttCard.locator('.creator-stats').innerText()) && /Videos\s*456/i.test(await ttCard.locator('.creator-stats').innerText()) && /Total likes\s*98\.8M/i.test(await ttCard.locator('.creator-stats').innerText()),
        `${name}: TikTok card shows followers, videos uploaded and total likes`);
      check(/from the TikTok page \(extension\)/.test(await ttCard.innerText()), `${name}: and where they came from, with when`);
      const ytCard = page.locator('.creator-card').filter({ hasText: 'Made-up Chef' });
      check(/Subscribers\s*1\.23M/i.test(await ytCard.locator('.creator-stats').innerText()) && /Total views\s*98M/i.test(await ytCard.locator('.creator-stats').innerText()) && /YouTube Data API/.test(await ytCard.innerText()),
        `${name}: YouTube card shows subscribers, videos and total views from the YouTube Data API`);
      const igCard = page.locator('.creator-card').filter({ hasText: '@made.up.travel' });
      check(await igCard.locator('.creator-stats').count() === 0 && /No numbers yet/.test(await igCard.innerText()) && await igCard.getByRole('button', { name: 'Get stats' }).isVisible(), `${name}: a creator without numbers shows one line and Get stats, not empty boxes`);
      const topNames = await ttCard.locator('.top-list a').allInnerTexts();
      check(topNames[0] === 'Mini blender for dorm smoothies' && topNames.length === 3, `${name}: Top 5 by views (${topNames.join(' | ')})`);
      await ttCard.getByRole('tab', { name: 'Lowest 5' }).click();
      const lowNames = await ttCard.locator('.top-list a').allInnerTexts();
      check(lowNames[0] === 'Knife sharpener', `${name}: Lowest 5 toggle (${lowNames.join(' | ')})`);
      check(await fits(), `${name}: Competitors fits the width`);
      const small = await page.evaluate(() => Array.from(document.querySelectorAll('.creator-foot button, .creator-foot a, .creator-foot select, .segmented-sm button')).filter((e) => e.getBoundingClientRect().width > 0)
        .filter((e) => e.getBoundingClientRect().height < 32).length);
      check(!mobile || small === 0, `${name}: card buttons are big enough to tap (${small} small)`);
      await page.screenshot({ path: join(out, `${name}-competitors.png`), fullPage: true });

      // 0.11.0: download several creators, by the extension
      check(await igCard.getByRole('button', { name: /^Refresh/ }).count() === 1 && await ytCard.getByRole('button', { name: /^Download/ }).count() === 0, `${name}: Refresh on TikTok and Instagram cards, no Download on YouTube`);
      await page.getByRole('button', { name: 'Download creators' }).click();
      const many = page.getByRole('dialog', { name: 'Download creators’ videos' });
      check(await many.getByRole('button', { name: 'Download from 0 creators' }).isDisabled(), `${name}: nothing starts before a creator is picked`);
      await many.getByLabel(/Made-up Kitchen/).check(); await many.getByLabel('Or paste profile links').fill('instagram.com/made.up.extra'); await many.getByLabel(/^Folder in Downloads/).fill('Clients/Made up');
      await page.screenshot({ path: join(out, `${name}-download-creators.png`) });
      check(await fits(), `${name}: the dialog fits the width`);
      await many.getByRole('button', { name: 'Download from 2 creators' }).click();
      await many.getByText(/96 MB/).waitFor({ timeout: 4000 }); await page.screenshot({ path: join(out, `${name}-downloading.png`) });
      await many.getByText('Paused: Chrome was closed. 1 of 2 done').waitFor({ timeout: 9000 }); await page.screenshot({ path: join(out, `${name}-continue.png`) });
      await many.getByRole('button', { name: 'Continue' }).click(); check(true, `${name}: a stopped download offers Continue`);
      await many.getByText('Finished: 1 done, 1 failed').waitFor({ timeout: 9000 }); await page.screenshot({ path: join(out, `${name}-downloaded.png`) });
      const asked = await page.evaluate(() => window.__job);
      check(asked.links.length === 2 && asked.quality === null && asked.skip === true && asked.folder === 'Clients/Made up', `${name}: asks the extension for both creators, in the best quality, into the folder`);
      check(await many.getByRole('button', { name: 'Try 1 again' }).isVisible(), `${name}: the failed one can be tried again`);
      await many.getByRole('button', { name: 'Done' }).click();

      // 0.12.0: film and post an idea, from the pipeline
      await page.goto(`${APP}#/pipeline`);
      await page.locator('.kcard').first().click();
      const idea = page.getByRole('dialog', { name: 'Edit idea' });
      await idea.getByRole('button', { name: 'Film' }).click();
      const film = page.getByRole('dialog', { name: /^Film:/ }), words = film.locator('.film-words');
      check(/^Your knife is lying to you\n\nWatch this tomato.*\n\nLink is in the shop\.$/s.test(await words.textContent()), `${name}: Film shows the hook, the beats and the call to action, once each`);
      check(await film.evaluate((e) => { const b = [...e.querySelectorAll('button')].map((x) => x.getBoundingClientRect()); return b.every((r) => r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight); }), `${name}: every Film button is on the screen`);
      await film.getByRole('button', { name: 'Start' }).click(); await page.waitForTimeout(3600); const a1 = await words.evaluate((e) => e.scrollTop); await page.waitForTimeout(1500); const a2 = await words.evaluate((e) => e.scrollTop);
      check(a2 > a1 + 20, `${name}: after 3, 2, 1 the words move (${Math.round(a1)} to ${Math.round(a2)})`);
      await page.screenshot({ path: join(out, `${name}-film.png`) });
      await words.click(); const b1 = await words.evaluate((e) => e.scrollTop); await page.waitForTimeout(500);
      check(Math.abs(await words.evaluate((e) => e.scrollTop) - b1) < 2, `${name}: a tap pauses`);
      await film.getByRole('button', { name: 'Edit the words' }).click(); await film.getByLabel('What you will say').fill('My own made-up words'); await film.getByRole('button', { name: 'Save and use' }).click();
      await words.waitFor(); check(await words.textContent() === 'My own made-up words' && page.ideas[0].script.words === 'My own made-up words' && page.ideas[0].script.beats.length === 2, `${name}: own words are kept with the idea, beside the AI script`);
      await film.getByRole('button', { name: 'Close' }).click();
      await idea.getByRole('button', { name: 'Test the other 2 hooks' }).click(); await page.getByText('Added 2 ideas').waitFor();
      check(page.ideas.length === 3 && page.ideas[2].hook === 'One pull. Sharp.' && page.ideas[1].title.endsWith('hook 2'), `${name}: one new idea for each other hook`);
      await idea.getByRole('button', { name: 'Post it' }).click();
      const post = page.getByRole('dialog', { name: 'Post it' });
      check(await post.getByText(/Only the first 5 hashtags/).isVisible() && await fits(), `${name}: Post it fits, and says Instagram takes 5 hashtags`);
      await page.screenshot({ path: join(out, `${name}-post.png`) });
      await post.locator('textarea').fill('A new made-up caption'); await post.getByRole('button', { name: 'Save caption with the idea' }).click();
      await post.getByRole('button', { name: 'Save caption with the idea' }).waitFor({ state: 'detached' });
      for (let i = 0; i < 3; i++) { await post.getByLabel('Posted').nth(i).click(); await page.waitForFunction((n) => document.querySelectorAll('.post-list input:checked').length === n && !document.querySelector('.post-list input:disabled'), i + 1); }
      await page.getByText('Posted everywhere').waitFor();
      check(page.ideas[0].stage === 'posted' && page.ideas[0].script.caption === 'A new made-up caption' && page.ideas[0].script.words === 'My own made-up words', `${name}: posted on all three moves the idea to Posted, nothing lost`);
      await post.getByRole('button', { name: 'Close' }).click(); await idea.getByRole('button', { name: 'Save', exact: true }).click(); await idea.waitFor({ state: 'detached' });
      check(page.ideas[0].script.words === 'My own made-up words' && page.ideas[0].stage === 'posted', `${name}: saving the form afterwards keeps it all`);
      await page.goto(`${APP}#/calendar`); const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'To my calendar' }).click()]);
      check(file.suggestedFilename() === 'video-library-plan.ics', `${name}: the plan downloads as a calendar file`);

      // 0.13.0: many ideas at once, steps, shots, bulk changes and results
      await page.goto(`${APP}#/pipeline`); await page.getByRole('button', { name: 'Add many' }).click();
      const many2 = page.getByRole('dialog', { name: 'Add many ideas' });
      await many2.getByRole('radio', { name: 'Episodes' }).click(); await many2.getByLabel('Series name').fill('Made-up drama'); await many2.getByLabel('How many').fill('6');
      await many2.getByLabel('First day').fill('2027-01-01'); await many2.getByLabel('Videos a day').fill('2'); await many2.getByLabel(/Monday to Friday/).check();
      check(await many2.getByRole('status').innerText().then((t) => /1/.test(t) && /5/.test(t)) && await fits(), `${name}: Add many fits, and says from which day to which`);
      await page.screenshot({ path: join(out, `${name}-add-many.png`) });
      await many2.getByRole('button', { name: 'Add 6 ideas' }).click(); await page.getByText('6 ideas added').waitFor();
      const eps = () => page.ideas.filter((i) => i.series === 'Made-up drama');
      check(eps().length === 6 && eps().every((i) => i.kind === 'film') && eps()[5].title === 'Made-up drama · Ep 6' && eps()[5].due_date === '2027-01-05', `${name}: six episodes, two a day, no weekend (${eps()[5].due_date})`);
      await page.getByRole('button', { name: 'Add many' }).click(); await many2.getByRole('radio', { name: 'Ad versions' }).click(); await many2.getByLabel('Series or campaign').fill('Mug test');
      await many2.getByLabel(/^Hooks/).fill('Stop!\nWait.'); await many2.getByLabel(/^Angles/).fill('Students\nParents'); await many2.getByRole('button', { name: 'Add 4 ideas' }).click(); await page.getByText('4 ideas added').waitFor();
      check(page.ideas.filter((i) => i.series === 'Mug test' && i.kind === 'ad' && i.angle && i.hook).length === 4, `${name}: two hooks with two angles make four ads`);
      await page.waitForTimeout(300); check(await fits(), `${name}: the board with filters fits`); await page.screenshot({ path: join(out, `${name}-board.png`) });

      await page.getByLabel('Series or campaign').selectOption('Made-up drama'); await page.getByRole('radio', { name: 'Next step' }).click();
      const scripts = page.getByRole('region', { name: 'Hook and script' });
      check(await scripts.getByRole('listitem').count() === 6 && await page.locator('.next-group').count() === 1, `${name}: Next step shows the six episodes that need a script, and only that series`);
      await scripts.getByRole('button', { name: 'Hook and script done for Made-up drama · Ep 1' }).click(); await page.getByRole('region', { name: 'Characters and look' }).waitFor();
      check(eps()[0].work.done.join() === 'script' && eps()[0].stage === 'saved', `${name}: a ticked step moves the idea to the next job`);
      check(await fits(), `${name}: Next step fits`); await page.screenshot({ path: join(out, `${name}-next.png`) });
      await page.getByText('Made-up drama · Ep 1', { exact: true }).click(); await idea.getByRole('button', { name: /^Shots/ }).click();
      const shots = page.getByRole('dialog', { name: 'Shots' });
      await shots.getByLabel("The AI's answer").fill('LOOK: Mia, red coat, neon rain\nMia at a door | she knocks | "Open up!" | 4\nEmpty hall | slow pan | - | 3'); await shots.getByRole('button', { name: 'Use these 2 shots' }).click();
      await shots.getByLabel('Shot 1', { exact: true }).check(); check(await shots.getByText('1 of 2 made · 7 seconds').isVisible() && await fits(), `${name}: the AI's answer becomes shots, and fits`);
      await page.screenshot({ path: join(out, `${name}-shots.png`) });
      await shots.getByRole('button', { name: 'Use this look in all of Made-up drama' }).click(); await page.getByText(/The look is now in 5 more ideas/).waitFor();
      await page.keyboard.press('Escape'); await shots.waitFor({ state: 'detached' });
      check(eps().every((i) => i.work.look === 'Mia, red coat, neon rain') && eps()[0].work.shots.length === 2 && eps()[0].work.done.join() === 'script', `${name}: Escape keeps the shots, the whole series has the look, the steps stay`);
      await idea.getByLabel('Characters and look').check(); await idea.getByLabel('Shot list').check(); check(await idea.getByLabel('Stage').inputValue() === 'scripted', `${name}: all script steps ticked moves it to Scripted`);
      await page.screenshot({ path: join(out, `${name}-idea.png`) });
      await idea.getByRole('button', { name: 'Next episode' }).click(); await page.getByText('Added "Made-up drama · Ep 7"').waitFor();
      check(page.ideas.at(-1).work.look === 'Mia, red coat, neon rain' && !page.ideas.at(-1).work.shots, `${name}: the next episode keeps the look`);
      await idea.getByRole('button', { name: 'Save', exact: true }).click(); await idea.waitFor({ state: 'detached' });
      check(eps()[0].stage === 'scripted' && eps()[0].work.shots.length === 2, `${name}: saved with its shots`);

      await page.getByRole('radio', { name: 'Board' }).click(); await page.getByLabel('Series or campaign').selectOption('Mug test'); await page.getByRole('button', { name: 'Select', exact: true }).click(); await page.getByRole('button', { name: 'Select all 4' }).click();
      check(await fits(), `${name}: the bulk bar fits`); await page.screenshot({ path: join(out, `${name}-bulk.png`) });
      await page.getByLabel('Move to').selectOption('posted'); await page.getByText('4 ideas moved').waitFor();
      check(page.ideas.filter((i) => i.series === 'Mug test' && i.stage === 'posted').length === 4 && eps().every((i) => i.stage !== 'posted'), `${name}: only the selected ideas move`);
      await page.getByRole('button', { name: 'Done selecting' }).click();
      for (const [t, spend, sales] of [['angle 1, hook 1', '10', '15'], ['angle 2, hook 2', '10', '42']]) { await page.getByText(`Mug test · ${t}`).click(); await idea.getByLabel('Ad spend').fill(spend); await idea.getByLabel('Sales', { exact: true }).fill(sales); await idea.getByRole('button', { name: 'Save', exact: true }).click(); await idea.waitFor({ state: 'detached' }); }
      await page.getByRole('radio', { name: 'Results' }).click(); await page.locator('.result-table').waitFor();
      check(await page.locator('.result-table tbody tr').first().innerText().then((t) => /angle 2, hook 2/.test(t) && /4\.2×/.test(t)), `${name}: Results puts the ad that earned most for its spend first`);
      check(await fits(), `${name}: Results fits`); await page.screenshot({ path: join(out, `${name}-results.png`) });
      await page.getByRole('radio', { name: 'Board' }).click(); await page.getByRole('button', { name: 'Select', exact: true }).click(); await page.getByRole('button', { name: 'Select all 4' }).click(); await page.getByRole('button', { name: 'Delete', exact: true }).click();
      await page.getByRole('dialog', { name: 'Delete 4 ideas?' }).getByRole('button', { name: 'Delete' }).click(); await page.getByText('4 ideas deleted').waitFor();
      check(!page.ideas.some((i) => i.series === 'Mug test') && eps().length === 7, `${name}: deleting asks first and takes only the selected`);

      // 0.13.0: many channels of your own
      await page.getByRole('radio', { name: 'Channels' }).click(); await page.getByRole('button', { name: 'Add channels' }).click();
      const addCh = page.getByRole('dialog', { name: 'Add channels' });
      await addCh.getByLabel(/^Your channels/).fill('https://www.tiktok.com/@made.up.one\nhttps://www.tiktok.com/@made.up.two\nMade-up facts | https://www.youtube.com/@madeupfacts | 3');
      check(await addCh.getByRole('status').innerText() === '2 TikTok, 1 Shorts', `${name}: pasted links become channels on the right platform`);
      await addCh.getByRole('button', { name: 'Add 3 channels' }).click(); await page.locator('.channel-table tbody tr').nth(2).waitFor();
      check(page.channels[2].per_week === 3 && await fits(), `${name}: Channels fits`);
      await page.getByRole('button', { name: 'Add many' }).click(); await many2.getByLabel('Series or campaign').fill('Channel test'); await many2.getByLabel(/^Ideas, one/).fill('One\nTwo\nThree\nFour');
      await many2.getByRole('button', { name: 'All TikTok (2)' }).click(); await many2.getByLabel('First day').fill(new Date(now).toLocaleDateString('en-CA')); await page.screenshot({ path: join(out, `${name}-add-channels.png`) });
      check(await fits(), `${name}: Add many with channels fits`);
      await many2.getByRole('button', { name: 'Add 4 ideas' }).click(); await page.locator('.channel-table').getByText('2 of 7').first().waitFor();
      const ct = () => page.ideas.filter((i) => i.series === 'Channel test');
      check(ct().map((i) => Object.keys(i.work.channels)[0].slice(-1)).join() === '1,2,1,2' && ct()[0].due_date === ct()[1].due_date && ct()[2].due_date > ct()[1].due_date && ct()[0].platforms.join() === 'tiktok', `${name}: ideas are shared out, each channel with its own days`);
      await page.screenshot({ path: join(out, `${name}-channels.png`) });
      await page.getByRole('button', { name: /^@made.up.one/ }).click(); await page.locator('.kcard').first().waitFor();
      check(await page.locator('.kcard').count() === 2, `${name}: a channel opens its own ideas`);
      await page.locator('.kcard').filter({ hasText: /One/ }).click(); await idea.getByLabel('Add a channel').selectOption({ label: '@made.up.two (TikTok)' });
      await idea.getByRole('button', { name: 'Save', exact: true }).click(); await idea.waitFor({ state: 'detached' });
      await page.locator('.kcard').filter({ hasText: /One/ }).click(); await idea.getByRole('button', { name: 'Post it' }).click();
      await post.getByLabel('Posted on @made.up.one').click(); await page.waitForFunction(() => document.querySelectorAll('.post-list input:checked').length === 1 && !document.querySelector('.post-list input:disabled'));
      check(ct()[0].stage === 'saved' && !ct()[0].repurpose.tiktok, `${name}: posted on one of two channels is not posted yet`);
      await page.screenshot({ path: join(out, `${name}-post-channels.png`) });
      await post.getByLabel('Posted on @made.up.two').click(); await page.getByText('Posted everywhere').last().waitFor(); await page.waitForTimeout(200);
      check(ct()[0].stage === 'posted' && ct()[0].repurpose.tiktok === true && Object.values(ct()[0].work.channels).every(Boolean), `${name}: posted on both moves it to Posted`);
      await post.getByRole('button', { name: 'Close' }).click(); await page.keyboard.press('Escape'); await idea.waitFor({ state: 'detached' });

      // 0.12.0: folders, renamed and deleted
      await page.goto(`${APP}#/library`); await page.getByRole('button', { name: 'TEST folder' }).click();
      check(await fits(), `${name}: the folder's buttons fit`);
      await page.getByRole('button', { name: 'Rename', exact: true }).click(); await page.getByLabel('Folder name').fill('TEST renamed'); await page.getByRole('dialog').getByRole('button', { name: 'Rename' }).click();
      await page.getByRole('button', { name: 'TEST renamed' }).waitFor(); check(page.folders[0].name === 'TEST renamed', `${name}: a folder is renamed`);
      await page.getByRole('button', { name: 'Delete folder' }).click(); await page.getByRole('dialog').getByRole('button', { name: 'Delete folder' }).click();
      await page.locator('.folder-row').getByRole('button', { name: 'TEST renamed' }).waitFor({ state: 'detached' }); check(page.folders.length === 0 && await page.getByRole('button', { name: 'All folders' }).getAttribute('aria-pressed') === 'true', `${name}: a deleted folder is gone, all videos shown`);

      // Creator page (from the Competitors list again)
      await page.goto(`${APP}#/accounts`); await page.locator('.creator-card').first().waitFor();
      await ttCard.getByRole('link', { name: /All 6 videos/ }).click();
      await page.locator('.creator-table tbody tr').first().waitFor({ timeout: 10000 });
      const rowTitles = () => page.locator('.creator-table td.creator-video .ellipsis').allInnerTexts();
      let r = await rowTitles();
      check(r[0] === 'Mini blender for dorm smoothies' && r[r.length - 1] === 'Made-up toaster (no numbers yet)', `${name}: a creator's page lists their videos, most views first, unknown last`);
      await page.getByRole('tab', { name: 'Fewest first' }).click();
      r = await rowTitles();
      check(r[0] === 'Knife sharpener' && r[r.length - 1] === 'Made-up toaster (no numbers yet)', `${name}: fewest first, unknown still last`);
      await page.getByLabel('Sort by').selectOption('comments');
      await page.getByRole('tab', { name: 'Most first' }).click();
      r = await rowTitles();
      check(r[0] === 'Mini blender for dorm smoothies' && r[1] === 'Knife sharpener', `${name}: sort by comments`);
      check(await page.locator('.creator-table th').allInnerTexts().then((h) => /saves/i.test(h.join(' '))), `${name}: TikTok shows shares and saves columns`);
      check(await page.getByText(/calculated by Video Library/).first().isVisible(), `${name}: engagement is labelled as calculated by Video Library`);
      check(await fits(), `${name}: creator page fits the width (table scrolls inside its card)`);
      await page.screenshot({ path: join(out, `${name}-creator.png`), fullPage: true });
      await page.goto(`${APP}#/accounts/${ACC.yt}`);
      await page.locator('.creator-table tbody tr').first().waitFor({ timeout: 10000 });
      check(!/saves/i.test((await page.locator('.creator-table th').allInnerTexts()).join(' ')) && await page.getByText(/YouTube Data API/).first().isVisible(), `${name}: YouTube creator page: no shares/saves columns, YouTube Data API named`);
      await page.getByLabel('Format').selectOption('short');
      check((await rowTitles()).join() === 'Made-up 30 second pasta', `${name}: Shorts only on a channel`);
      // 0.13.0: similar channels
      await page.goto(`${APP}#/accounts`); await page.locator('.creator-card').first().waitFor();
      await page.locator('.creator-card').filter({ hasText: 'Made-up Kitchen' }).getByRole('button', { name: /^Find channels similar/ }).click();
      const sim = page.getByRole('dialog', { name: 'Find similar channels' });
      const asked2 = await sim.getByLabel('What the channels are about').inputValue();
      check(asked2.length > 2, `${name}: Find similar starts from the creator's own words (${asked2})`);
      await sim.getByRole('button', { name: 'Find', exact: true }).click(); await sim.getByText('2 channels').waitFor();
      check(await sim.getByRole('listitem').first().getByText('Tracked').isVisible() && await sim.getByText(/5\.4K subscribers/).isVisible() && !/monetiz/i.test(await sim.innerText()), `${name}: real numbers, says which one is tracked already, nothing guessed`);
      check(await fits() && await sim.evaluate((e) => [...e.querySelectorAll('button, a')].every((x) => x.getBoundingClientRect().right <= innerWidth + 1)), `${name}: similar channels fit`);
      await page.screenshot({ path: join(out, `${name}-similar.png`) }); await page.keyboard.press('Escape'); await sim.waitFor({ state: 'detached' });

      // 0.13.0: access per person
      await page.goto(`${APP}#/members`); await page.getByRole('button', { name: 'Change what Sam Demo can open' }).click();
      const acc = page.getByRole('dialog').last();
      await acc.getByText('Team member', { exact: true }).click(); await acc.getByLabel('Products').selectOption('add');
      check(await fits(), `${name}: Access fits`); await page.screenshot({ path: join(out, `${name}-access.png`) });
      await acc.locator('button.btn-primary').click(); await acc.waitFor({ state: 'detached' });
      check(page.members[1].areas.includes('products+') && !page.members[1].areas.includes('library'), `${name}: Sam can add products and open nothing else (${page.members[1].areas.join()})`);
      await page.getByRole('button', { name: 'Pause Sam Demo' }).click(); if (await page.getByRole('dialog').count()) await page.getByRole('dialog').locator('.btn-primary, .btn-danger').last().click();
      await page.getByRole('button', { name: 'Resume Sam Demo' }).waitFor(); check(page.members[1].paused === true, `${name}: Sam is paused, not removed`);
      await page.screenshot({ path: join(out, `${name}-members-team.png`) });
      await page.getByRole('button', { name: 'Resume Sam Demo' }).click(); await page.getByRole('button', { name: 'Pause Sam Demo' }).waitFor();

      // 0.13.0: give one step of an idea, hand it in, send it back, approve it
      page.ideas.splice(1); Object.assign(page.ideas[0], { stage: 'saved', kind: 'content', work: {} });
      await page.goto(`${APP}#/pipeline`); await page.reload(); await page.locator('.kcard').first().click(); await idea.getByRole('button', { name: 'Give task' }).click();
      const give = page.getByRole('dialog', { name: 'Give a task' });
      await give.getByLabel('What to do').selectOption('script'); await give.getByRole('button', { name: 'Alex Demo' }).click(); await give.getByRole('button', { name: 'Sam Demo' }).click(); if (await give.getByRole('button', { name: 'Alex Demo' }).getAttribute('aria-pressed') === 'true') await give.getByRole('button', { name: 'Sam Demo' }).click();
      await give.getByLabel('Instructions').fill('Made-up instructions'); check(await fits(), `${name}: Give task fits`); await page.screenshot({ path: join(out, `${name}-give.png`) });
      await give.locator('button.btn-primary').click(); await give.waitFor({ state: 'detached' });
      check(page.tasks.length === 1 && page.tasks[0].step === 'script' && page.tasks[0].assignee_id === UID && page.told.length === 1, `${name}: one task for one step, and the person is told`);
      // 0.13.1: alerts are offered here, but only once the server can send them
      await page.goto(`${APP}#/work`); await page.getByRole('button', { name: /Made-up knife test/ }).first().waitFor();
      check(await page.getByLabel('Task alerts').count() === 0, `${name}: no alert offer without server keys`);
      page.alertKey = 'made-up'; await page.goto(`${APP}#/settings`); await page.locator('main h1').first().waitFor(); await page.goto(`${APP}#/work`);
      await page.getByLabel('Task alerts').waitFor(); check(await fits(), `${name}: the alert offer fits`); await page.screenshot({ path: join(out, `${name}-task-alerts.png`) }); page.alertKey = null;
      await page.getByRole('button', { name: /Made-up knife test/ }).first().click();
      const sheet = page.getByRole('dialog').last();
      await sheet.getByText('Made-up instructions').waitFor(); await sheet.getByLabel('Link to your work').fill('https://drive.example.com/made-up'); check(await fits(), `${name}: a task fits`); await page.screenshot({ path: join(out, `${name}-task.png`) });
      await sheet.getByRole('button', { name: 'Hand in' }).click(); await page.getByRole('radio', { name: 'To approve (1)' }).click();
      await page.getByRole('button', { name: /Made-up knife test/ }).first().click(); await sheet.getByLabel('Comment').fill('Faster start'); await sheet.getByRole('button', { name: 'Send back' }).click();
      await page.getByRole('radio', { name: /^Mine/ }).click(); await page.getByRole('region', { name: 'Sent back to you' }).waitFor();
      check(page.tasks[0].status === 'changes' && page.ideas[0].stage === 'saved', `${name}: sent back shows first, the idea has not moved`); await page.screenshot({ path: join(out, `${name}-work-mine.png`) });
      await page.getByRole('button', { name: /Made-up knife test/ }).first().click(); check(await sheet.getByText('Faster start').isVisible(), `${name}: with what to change`);
      await sheet.getByRole('button', { name: 'Hand in' }).click(); await page.getByRole('radio', { name: 'To approve (1)' }).click(); await page.getByRole('button', { name: /Made-up knife test/ }).first().click();
      page.ideas[0].work = { done: ['script', 'words'] }; await sheet.getByRole('button', { name: 'Approve' }).click(); await sheet.waitFor({ state: 'detached' });
      await page.getByRole('radio', { name: 'Results' }).click(); await page.locator('.result-table tbody tr').first().waitFor(); check(page.tasks[0].status === 'done' && await fits(), `${name}: approved, and Results fits`); await page.screenshot({ path: join(out, `${name}-team-results.png`) });

      // 0.13.0: what a team member with only Products sees, and a paused one
      page.me = { role: 'viewer', areas: ['products', 'products+'] }; await page.goto(`${APP}#/library`); await page.reload();
      await page.waitForFunction(() => location.hash === '#/work'); await page.locator('main h1').first().waitFor();
      const menu = await page.evaluate(() => [...document.querySelectorAll('.sidebar a, .tabbar a')].filter((a) => a.getBoundingClientRect().width > 0).map((a) => a.getAttribute('href')));
      check(!menu.some((h) => ['#/library', '#/pipeline', '#/accounts', '#/save'].includes(h)) && menu.includes('#/work') && await page.getByRole('button', { name: 'New task' }).count() === 0, `${name}: a team member lands on Work, closed parts are not in the menu (${menu.join(' ')})`);
      await page.screenshot({ path: join(out, `${name}-limited.png`) });
      await page.goto(`${APP}#/pipeline`); check(await page.getByText('This part isn’t open to you').waitFor().then(() => true, () => false), `${name}: a closed page says so`);
      await page.goto(`${APP}#/products`); check(await page.locator('main h1').first().innerText().then((t) => /Products/.test(t)) && await fits(), `${name}: Products is open`);
      page.me = { role: 'viewer', areas: null, paused: true }; await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (/librar/i.test(k)) localStorage.removeItem(k); }); await page.reload();
      check(await page.getByText(/access to a shared library is paused/).waitFor().then(() => true, () => false), `${name}: a paused person is told why`); await page.screenshot({ path: join(out, `${name}-paused.png`) });
      page.me = undefined; await page.reload();
      // 0.14.0: growth, compare, what works, saved filters, product money
      page.v14 = true;
      await page.goto(`${APP}#/accounts`); await page.reload(); await page.locator('.creator-card').first().waitFor();
      check(await page.getByText(/daily YouTube check has not read one channel since/).isVisible(), `${name}: a daily check that stopped is said out loud`);
      check(/\+\S+ subscribers in 7 days/.test((await ytCard.innerText()).replace(/\s+/g, ' ')) && !/in \d+ days?/.test(await ttCard.innerText()), `${name}: a card shows what they gained, and nothing for one reading`);
      await page.getByLabel('Sort creators').selectOption('growth'); check(/Made-up Chef/.test(await page.locator('.creator-card').first().innerText()), `${name}: fastest growing first`);
      await page.getByLabel('Search creators').fill('kitchen'); check(await page.locator('.creator-card').count() === 1, `${name}: search creators`); await page.getByLabel('Search creators').fill('');
      check(await fits(), `${name}: Competitors toolbar fits`); await page.screenshot({ path: join(out, `${name}-competitors-v14.png`) });
      await page.getByRole('button', { name: 'Compare', exact: true }).click();
      const cmp = page.getByRole('dialog', { name: 'Compare creators' }); await cmp.getByRole('button', { name: 'Made-up Chef' }).waitFor();
      if (await cmp.getByRole('button', { name: 'Made-up Chef' }).getAttribute('aria-pressed') !== 'true') await cmp.getByRole('button', { name: 'Made-up Chef' }).click();
      await cmp.getByText(/Is this made-up pan|I tested every/).first().waitFor();
      check(await cmp.locator('tbody tr').count() === 12 && /Asks a question/.test(await cmp.locator('table').innerText()) && await fits(), `${name}: creators side by side`);
      await page.screenshot({ path: join(out, `${name}-compare.png`) }); await page.keyboard.press('Escape');
      await page.goto(`${APP}#/accounts/${ACC.yt}`); await page.locator('.growth-plot').first().waitFor();
      check(await page.locator('.growth-line').count() === 2, `${name}: two lines, subscribers and total views`);
      const g1 = page.locator('.growth').first(); const lastSaid = await g1.locator('figcaption').innerText(); await g1.locator('.growth-plot').focus(); await page.keyboard.press('ArrowLeft');
      check(await g1.locator('figcaption').innerText() !== lastSaid, `${name}: the chart reads another day by keyboard`);
      const ww = page.getByRole('region', { name: 'What works for them' });
      check(/Asks a question/.test(await ww.innerText()) && /Under 5 minutes/.test(await ww.innerText()) && /10 to 20 minutes/.test(await ww.innerText()), `${name}: what works names the opening and the length`);
      check(await fits(), `${name}: growth page fits`); await page.screenshot({ path: join(out, `${name}-growth.png`), fullPage: true });
      await page.goto(`${APP}#/products`); await page.locator('.product-card').first().waitFor();
      const blend = page.locator('.product-card').filter({ hasText: 'mini blender' });
      await blend.getByText(/ROAS 3\.7/).first().waitFor();
      const bt = (await blend.innerText()).replace(/\s+/g, ' ');
      check(/14\.91/.test(bt) && /Ads can cost up to/.test(bt) && /break-even ROAS 2\.0/.test(bt), `${name}: profit for one sale and the most an ad may cost`);
      check(/2 with results/.test(bt) && /49K views/.test(bt) && /Smoothies in ten seconds/.test(bt) && /74\.01? left|74\.\d+ left/.test(bt), `${name}: results of our own videos, what is left, and the best one`);
      check(/2 suppliers/.test(bt) && /cheaper than you/.test(bt), `${name}: supplier and shop prices`);
      check(!/\+0/.test(bt) && /—/.test(bt), `${name}: views read once show no gain, not +0`);
      const egg = await page.locator('.product-card').filter({ hasText: 'egg cooker' }).innerText(); check(/3\.00/.test(egg) && /\+900/.test(egg) && /4\.2M/.test(bt), `${name}: an affiliate product still shows its commission, and real gains`);
      await blend.getByLabel(/^Stage of/).selectOption('winner'); await page.getByRole('button', { name: 'Winner (1)' }).click();
      check(await page.locator('.product-card').count() === 1, `${name}: a product moves to Winner, and the stage filters`);
      check(await fits(), `${name}: product cards fit`); await page.screenshot({ path: join(out, `${name}-products-v14.png`), fullPage: true });
      await blend.getByRole('button', { name: /edit/i }).first().click(); const pf = page.getByRole('dialog'); await pf.getByLabel('Your cost').fill('28');
      check(/-|−/.test(await pf.getByText(/for one sale before ads/).innerText()) && await pf.getByLabel('Name 3', { exact: true }).inputValue() === 'Other made-up shop' && await fits(), `${name}: the form works out the profit as you type`);
      await page.screenshot({ path: join(out, `${name}-product-form.png`) }); await page.keyboard.press('Escape');
      await page.goto(`${APP}#/library`); await page.getByLabel('Sort').selectOption('per_day'); await page.getByRole('button', { name: 'Save these filters' }).click();
      await page.getByRole('dialog').getByLabel('Name').fill('Rising'); await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
      await page.getByRole('button', { name: 'Rising', exact: true }).click(); const off = await page.getByLabel('Sort').inputValue(); await page.getByRole('button', { name: 'Rising', exact: true }).click();
      check(off === 'newest' && await page.getByLabel('Sort').inputValue() === 'per_day' && await fits(), `${name}: saved filters switch on and off`); await page.screenshot({ path: join(out, `${name}-saved-filters.png`) });
      await page.getByRole('button', { name: 'Remove saved filters Rising' }).click(); await page.getByLabel('Sort').selectOption('newest'); page.v14 = false;

      // Every page fits, and the menu has a name for each link (0.9.2: tablets had icons only; the filters widened the page)
      for (const route of ['save', 'inbox', 'library', 'digest', 'hooks', 'alerts', 'week', 'pipeline', 'calendar', 'products', 'activity', 'import', 'members', 'work', 'settings', 'phone-setup', 'more']) {
        await page.goto(`${APP}#/${route}`);
        await page.locator('main h1').first().waitFor({ timeout: 10000 }).catch(() => undefined);
        await page.waitForTimeout(250);
        check(await fits(), `${name}: ${route} fits the width`);
        await page.screenshot({ path: join(out, `${name}-${route}.png`) });
      }
      check(await page.evaluate(() => Array.from(document.querySelectorAll('.sidebar a, .tabbar a')).filter((a) => a.getBoundingClientRect().width > 0).every((a) => a.innerText.trim())), `${name}: every menu link shows its name`);
      if (!mobile) check(await page.evaluate(() => document.querySelector('.saving-to').getBoundingClientRect().bottom <= innerHeight), `${name}: the account stays in view in a short window`);
      // Questions open in the app's own dialog; Escape closes them and nothing is sent
      await page.goto(`${APP}#/library`);
      await page.getByRole('button', { name: 'New folder' }).click();
      const dlg = page.getByRole('dialog', { name: 'New folder' });
      check(await dlg.isVisible() && await dlg.getByLabel('Folder name').evaluate((e) => e === document.activeElement), `${name}: New folder asks in the app, ready to type`);
      await page.screenshot({ path: join(out, `${name}-dialog.png`) });
      await page.keyboard.press('Escape');
      check(await dlg.count() === 0, `${name}: Escape closes it`);
      check(errors.length === 0, `${name}: no page errors ${errors[0] ?? ''}`);
      await ctx.close();
    }
  } finally { await browser.close(); server.close(); }
}

const failed = results.filter((x) => !x).length;
console.log(failed ? `${failed} OF ${results.length} RENDER CHECKS FAILED` : `ALL ${results.length} RENDER CHECKS PASSED`);
process.exit(failed ? 1 : 0);
