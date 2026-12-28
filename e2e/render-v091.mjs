// v0.9.1 render check, in headless Chromium with every request stubbed (made-up TEST pages only), using the built
// extension (apps/extension/.output/chrome-mv3, chrome.* stubbed):
// 1. A TikTok video page with the Comments / Creator videos panel open on the right: the Save and "+ Tag & note"
//    buttons sit left of the panel (no overlap); with the panel closed they go back to the bottom-right corner.
// 2. An Instagram reel shown in a centered window with its comments column: not a side panel, so the buttons stay in
//    the bottom-right corner exactly as in 0.9.0.
// 3. An Instagram profile with the 2026 header (no list items): the stats panel shows posts, followers and following.
// Usage: CHROME=/path/to/chrome [ICU_DATA=…] node e2e/render-v091.mjs   (needs `npm run build -w apps/extension` first)
import { readFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const here = dirname(fileURLToPath(import.meta.url));
const extDir = join(here, '..', 'apps', 'extension', '.output', 'chrome-mv3');
const fixtures = join(here, '..', 'packages', 'core', 'test', 'fixtures');
const out = join(here, 'out', 'v091'); mkdirSync(out, { recursive: true });
const results = [];
const check = (ok, what) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}: ${what}`); };
const videoJs = readFileSync(join(extDir, 'content-scripts', 'video.js'), 'utf8');
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--no-zygote', ...(process.env.CHROME_SUBPROCESS ? [`--browser-subprocess-path=${process.env.CHROME_SUBPROCESS}`] : [])] });

async function open({ url, html, viewport, inLibrary = false }) {
  const ctx = await browser.newContext({ viewport, serviceWorkers: 'block' });
  await ctx.addInitScript(([known]) => {
    const answers = { 'get-prefs': { badge: 'both', quickPanel: true, trackButton: true, productButton: true }, 'account-status': null, lookup: known };
    window.chrome = {
      runtime: { id: 'madeupextensionid', getManifest: () => ({ version: '0.9.1' }), getURL: (p) => `chrome-extension://madeupextensionid/${p}`,
        sendMessage: async (m) => ({ ok: true, data: answers[m.type] ?? null }), onMessage: { addListener() {}, removeListener() {} } },
      storage: { onChanged: { addListener() {}, removeListener() {} }, local: { get: async () => ({}) } },
    };
    window.browser = window.chrome;
  }, [inLibrary ? { videoId: '00000000-0000-4000-8000-000000000191', libraryId: '00000000-0000-4000-8000-0000000000aa', libraryName: 'TEST library', status: 'saved' } : null]);
  await ctx.route('**/*', (route) => route.request().url().startsWith(url) ? route.fulfill({ contentType: 'text/html', body: html }) : route.fulfill({ status: 404, body: '' }));
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(url);
  await page.addScriptTag({ content: videoJs });
  await page.waitForFunction(() => !!document.querySelector('[data-vl-version]'), null, { timeout: 8000 }).catch(() => undefined);
  await page.waitForTimeout(1600);
  return { ctx, page, errors };
}
/** The shown page buttons' boxes. */
const buttons = (page) => page.evaluate(() => {
  const root = document.querySelector('[data-vl-version]')?.shadowRoot;
  return Array.from(root?.querySelectorAll('button') ?? []).filter((b) => getComputedStyle(b).display !== 'none' && b.getBoundingClientRect().width > 0)
    .map((b) => { const r = b.getBoundingClientRect(); return { cls: b.className || 'save', left: r.left, right: r.right, top: r.top, bottom: r.bottom }; });
});
const boxOf = (page, sel) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }; }, sel);
const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

const ttVideo = (panel) => `<!doctype html><html><head><title>TEST made-up video | TikTok</title><style>
  body { margin: 0; font: 14px sans-serif; background: #111; color: #eee; }
  #app { display: flex; height: 100vh; }
  #player { flex: 1; display: grid; place-items: center; } #player div { width: 56vh; height: 92vh; background: #333; border-radius: 12px; }
  #side { width: 400px; flex: none; background: #fff; color: #111; overflow: auto; padding: 12px; box-sizing: border-box; }
</style></head><body><div id="app"><div id="player"><div data-e2e="browse-video">TEST video</div></div>${panel ? `<div id="side"><div role="tablist"><span>Comments</span> <span>Creator videos</span></div>
  <div data-e2e="comment-list">${Array.from({ length: 30 }, (_, i) => `<div data-e2e="comment-level-1"><b>TEST user ${i}</b><p>Made-up comment number ${i}</p></div>`).join('')}</div>
  <div data-e2e="comment-input"><input placeholder="Add comment..."></div></div>` : ''}</div></body></html>`;

for (const vp of [{ width: 1280, height: 800 }, { width: 1000, height: 700 }]) {
  const tag = `${vp.width}px`;
  const tt = await open({ url: 'https://www.tiktok.com/@made.up.kitchen/video/7400000000000000901', html: ttVideo(true), viewport: vp, inLibrary: true });
  const side = await boxOf(tt.page, '#side');
  let shown = await buttons(tt.page);
  check(shown.some((b) => b.cls === 'save') && shown.some((b) => b.cls === 'tagbtn'), `tiktok ${tag}: Save and "+ Tag & note" show ${JSON.stringify(shown.map((b) => b.cls))}`);
  check(shown.every((b) => !overlaps(b, side)), `tiktok ${tag}: no button covers the comments panel ${JSON.stringify(shown.map((b) => [b.cls, Math.round(b.left), Math.round(b.right)]))} vs panel from ${side.left}`);
  check(shown.every((b) => b.left >= 0 && b.right <= vp.width && b.bottom <= vp.height), `tiktok ${tag}: every button inside the window`);
  await tt.page.screenshot({ path: join(out, `tiktok-${vp.width}-comments-open.png`) });
  // Close the panel: the buttons go back to the corner
  await tt.page.evaluate(() => document.getElementById('side').remove());
  await tt.page.waitForTimeout(1300);
  shown = await buttons(tt.page);
  check(shown.some((b) => b.cls === 'save' && vp.width - b.right <= 21), `tiktok ${tag}: with the panel closed the Save button is back at the right edge`);
  await tt.page.screenshot({ path: join(out, `tiktok-${vp.width}-comments-closed.png`) });
  check(tt.errors.length === 0, `tiktok ${tag}: no page errors ${tt.errors[0] ?? ''}`);
  await tt.ctx.close();

  // Instagram reel in a centered window
  const igHtml = `<!doctype html><html><head><title>TEST reel • Instagram</title><style>body{margin:0;background:#000}
    [role=dialog]{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);width:min(900px,80vw);height:86vh;display:flex;background:#fff}
    #vid{flex:1;background:#222} #cm{width:42%;padding:12px;box-sizing:border-box;font:14px sans-serif;overflow:auto}</style></head>
    <body><main></main><div role="dialog" aria-modal="true"><div id="vid"></div><div id="cm">${Array.from({ length: 20 }, (_, i) => `<p>TEST comment ${i}</p>`).join('')}</div></div></body></html>`;
  const ig = await open({ url: 'https://www.instagram.com/reel/CmAdEuP0091/', html: igHtml, viewport: vp, inLibrary: true });
  const dialog = await boxOf(ig.page, '[role=dialog]');
  shown = await buttons(ig.page);
  check(shown.some((b) => b.cls === 'save'), `instagram ${tag}: Save shows on a reel`);
  // A centered reel window is not a side panel: the buttons keep their 0.9.0 place in the corner, inside the window
  // (0.10.0: Download and Auto scroll share one row; its last button is the one in the corner)
  check(shown.filter((b, i) => b.cls !== 'run' && !(b.cls === 'more' && shown[i + 1]?.cls === 'run')).every((b) => vp.width - b.right <= 21 && vp.width - b.right >= 19), `instagram ${tag}: the buttons stay in the bottom-right corner as before ${JSON.stringify(shown.map((b) => [b.cls, Math.round(b.left), Math.round(b.right)]))} (reel window ${Math.round(dialog.left)}–${Math.round(dialog.right)})`);
  check(shown.every((b) => b.left >= 0 && b.right <= vp.width && b.bottom <= vp.height), `instagram ${tag}: every button inside the window`);
  await ig.page.screenshot({ path: join(out, `instagram-${vp.width}-reel.png`) });
  check(ig.errors.length === 0, `instagram ${tag}: no page errors ${ig.errors[0] ?? ''}`);
  await ig.ctx.close();
}

// Instagram profile with the 2026 header: the stats panel's numbers
const igp = await open({ url: 'https://www.instagram.com/made.up.geo/reels/', html: readFileSync(join(fixtures, 'instagram-profile-2026.html'), 'utf8'), viewport: { width: 1280, height: 800 } });
await igp.page.evaluate(() => document.querySelector('[data-vl-version]').shadowRoot.querySelector('.statsbtn')?.click());
await igp.page.waitForTimeout(2600);
const kpi = await igp.page.evaluate(() => Array.from(document.querySelector('[data-vl-version]').shadowRoot.querySelectorAll('.cpanel .kpi dd')).map((d) => d.textContent));
check(JSON.stringify(kpi.slice(0, 3)) === JSON.stringify(['267M', '195', '32.3K']), `instagram profile: followers, following and posts all read from the 2026 header (${kpi})`);
await igp.page.screenshot({ path: join(out, 'instagram-profile-2026-panel.png') });
await igp.ctx.close();

await browser.close();
const failed = results.filter((r) => !r).length;
console.log(failed ? `${failed} of ${results.length} checks FAILED` : `ALL ${results.length} CHECKS PASSED`);
process.exit(failed ? 1 : 0);
