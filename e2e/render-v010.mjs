// v0.10.0 render check in a headless Chrome with every request stubbed (made-up TEST pages and files), using the built
// extension's page scripts: Download (one tap, a chosen quality, Instagram's joined 1080p, the cover) and Auto scroll
// through a feed that snaps to each video, as TikTok's and Instagram's do. The files are made with ffmpeg.
// Usage: CHROME=/path/to/google-chrome node e2e/render-v010.mjs   (needs `npm run build -w apps/extension` and ffmpeg)
import { execFileSync } from 'node:child_process';
import { readFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const here = dirname(fileURLToPath(import.meta.url));
const ext = join(here, '..', 'apps', 'extension', '.output', 'chrome-mv3');
const out = join(here, 'out', 'v010'); mkdirSync(out, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), 'vl-v010-'));
const results = [];
const check = (ok, what) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}: ${what}`); };
const ff = (name, ...a) => { execFileSync('ffmpeg', ['-v', 'error', '-y', ...a, join(tmp, name)]); return readFileSync(join(tmp, name)); };
const pic = (s) => ['-f', 'lavfi', '-i', `testsrc=s=${s}:r=30:d=3`], tone = ['-f', 'lavfi', '-i', 'sine=440:d=3'], frag = ['-movflags', '+frag_keyframe+empty_moov+default_base_moof'];
const FILES = {
  'whole.mp4': ff('whole.mp4', ...pic('720x1280'), ...tone, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart'),
  'v1080.mp4': ff('v1080.mp4', ...pic('1080x1920'), '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-b:v', '1M', ...frag),
  'sound.mp4': ff('sound.mp4', ...tone, '-c:a', 'aac', ...frag),
  'cover.webp': ff('cover.webp', '-f', 'lavfi', '-i', 'testsrc=s=600x900', '-frames:v', '1'),
};
const probe = (file) => JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file], { encoding: 'utf8' }));
const videoJs = readFileSync(join(ext, 'content-scripts', 'video.js'), 'utf8'), joinerJs = readFileSync(join(ext, 'joiner.js'), 'utf8');
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });

async function open(url, html, viewport, settings) {
  const ctx = await browser.newContext({ viewport, serviceWorkers: 'block', acceptDownloads: true });
  await ctx.addInitScript(([joiner, saved]) => {
    window.chrome = {
      runtime: { id: 'madeupextensionid', getManifest: () => ({ version: '0.12.0' }), getURL: (p) => p, onMessage: { addListener() {}, removeListener() {} },
        sendMessage: async (m) => { if (m.type === 'load-joiner') (0, eval)(joiner);
          // As the background does for files with a folder: takes the page's own blob (Chrome drops a page's downloads after ten)
          if (m.type === 'save-file' && m.name.includes('/')) { const b = await (await fetch(m.url)).blob(); (window.__saved ??= []).push([m.name, b.size]); return { ok: true, data: 1 }; } return { ok: true, data: m.type === 'get-prefs' ? { badge: 'both', quickPanel: true, trackButton: true } : null }; } },
      storage: { onChanged: { addListener() {}, removeListener() {} }, local: { get: async () => ({ 'vl-tools': saved }), set: async () => undefined } },
    };
    window.browser = window.chrome;
  }, [joinerJs, settings]);
  const asked = [];
  await ctx.route('**/*', (route) => {
    const u = new URL(route.request().url()), name = u.pathname.split('/').pop();
    if (route.request().url() === url) return route.fulfill({ contentType: 'text/html', body: html });
    if (!FILES[name]) return route.fulfill({ status: 404, body: '' });
    if (route.request().resourceType() === 'fetch') asked.push(name);
    return route.fulfill({ body: FILES[name], headers: { 'content-type': name === 'sound.mp4' ? 'audio/mp4' : name.endsWith('webp') ? 'image/webp' : 'video/mp4', 'access-control-allow-origin': new URL(url).origin, 'access-control-allow-credentials': 'true' } });
  });
  const page = await ctx.newPage(); const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(url); await page.addScriptTag({ content: videoJs });
  await page.waitForFunction(() => !!document.querySelector('[data-vl-version]')); await page.waitForTimeout(1300);
  return { ctx, page, errors, asked };
}
const css = 'body{margin:0;background:#111;color:#eee;font:14px sans-serif}#feed{height:100vh;overflow-y:hidden;scroll-behavior:smooth;scroll-snap-type:y mandatory}article{height:100vh;scroll-snap-align:start;scroll-snap-stop:always;display:grid;place-items:center;overflow:hidden}video{height:96vh;aspect-ratio:9/16;background:#333}';
const id = (i) => `740000000000000090${i}`;
const feedHtml = (files) => `<!doctype html><title>TEST</title><style>${css}</style><div id="feed">${[0, 1, 2, 3].map((i) => `<article><div id="xgwrapper-0-${id(i)}"><video src="https://v16-webapp-prime.tiktok.com/whole.mp4" autoplay muted loop></video></div></article>`).join('')}</div>
  <script>addEventListener('message',(e)=>e.data?.source==='vl-feed-ready-v1'&&postMessage({source:'vl-feed-v1',platform:'tiktok',items:${JSON.stringify([0, 1, 2, 3].map((i) => ({ platform: 'tiktok', platform_id: id(i), handle: 'made.up.kitchen', caption: `TEST video ${i}`, thumbnail_url: 'https://p16-common-sign.tiktokcdn.com/cover.webp', files })))}},location.origin))</script>`;
const TT = 'https://v16-webapp-prime.tiktok.com/';
const press = (page, sel) => page.locator(sel).click();
async function take(page, act) {
  const said = () => page.evaluate(() => document.querySelector('[data-vl-version]').shadowRoot.querySelector('[data-tool=download] .label').textContent);
  const [d] = await Promise.all([page.waitForEvent('download', { timeout: 8000 }).catch(async () => { throw new Error(`No download; the button says "${await said()}"`); }), act()]); const p = join(tmp, `got-${Date.now()}`); await d.saveAs(p);
  return { name: d.suggestedFilename(), path: p }; }
const at = (page) => page.evaluate(() => { const f = document.getElementById('feed'); return f.scrollTop / f.clientHeight; });

await Promise.all([
  (async () => {
    const t = await open('https://www.tiktok.com/foryou', feedHtml([{ quality: 1080, urls: [`${TT}v1080.mp4`], codec: 'h265', bytes: 4e6 }, { quality: 720, urls: [`${TT}gone.mp4`, `${TT}whole.mp4`], codec: 'h264', bytes: 2e6 }]), { width: 1225, height: 636 });
    let d = await take(t.page, () => press(t.page, '[data-tool=download] .run'));
    check(d.name.endsWith(`${id(0)}-1080p.mp4`), `for you: one tap saves the best quality (${d.name})`);
    await press(t.page, '[data-tool=download] .more'); d = await take(t.page, () => t.page.locator('.toolmenu button', { hasText: '720p' }).click());
    check(d.name.endsWith(`${id(0)}-720p.mp4`) && probe(d.path).streams.length === 2, `for you: 720p, by its second address (${d.name})`);
    await press(t.page, '[data-tool=download] .more'); await t.page.screenshot({ path: join(out, 'download-menu.png') });
    d = await take(t.page, () => t.page.locator('.toolmenu button', { hasText: 'Cover' }).click());
    const c = probe(d.path).streams[0]; check(d.name.endsWith('cover.jpg') && c.codec_name === 'mjpeg' && c.width === 600, `for you: the cover is a full-size JPEG (${c.width}x${c.height})`);
    await press(t.page, '[data-tool=scroll] .more'); await t.page.screenshot({ path: join(out, 'scroll-menu.png') });
    await t.page.locator('.toolmenu button', { hasText: 'My own times' }).click(); await t.page.screenshot({ path: join(out, 'scroll-own.png') });
    check((await t.page.locator('.toolmenu .times input').count()) === 4, 'for you: your own waiting times show, one box for each video');
    check(t.errors.length === 0, `for you: no page errors ${t.errors[0] ?? ''}`); await t.ctx.close();
  })(),
  (async () => {
    const t = await open('https://www.tiktok.com/foryou', feedHtml([]), { width: 1225, height: 636 }, { scroll: { speed: 'normal', wait: 1, finish: false } });
    const trail = t.page.evaluate(() => new Promise((done) => { const f = document.getElementById('feed'), a = [], t0 = performance.now(); const s = () => { a.push(f.scrollTop / f.clientHeight); if (performance.now() - t0 < 3300) requestAnimationFrame(s); else done(a); }; s(); }));
    await press(t.page, '[data-tool=scroll] .run');
    const a = await trail, between = a.filter((v) => v > 0.02 && v < 0.98).length;
    check(between >= 12 && a.every((v, i) => !i || v >= a[i - 1] - 0.005), `scroll: glides through ${between} in-between positions, never jumping back`);
    check(await at(t.page) >= 1, `scroll: the next video is in place (${await at(t.page)})`);
    await t.page.screenshot({ path: join(out, 'scrolling.png') });
    await t.page.keyboard.press('Escape'); const p = Math.round(await at(t.page)); await t.page.waitForTimeout(2500);
    check(Math.abs(await at(t.page) - p) < 0.01, 'scroll: Escape stops it'); check(t.errors.length === 0, `scroll: no page errors ${t.errors[0] ?? ''}`); await t.ctx.close();
  })(),
  (async () => {
    const t = await open('https://www.tiktok.com/foryou', feedHtml([]), { width: 390, height: 700 }, { scroll: { speed: 'fast', wait: 0, finish: true } });
    await t.page.evaluate(() => document.querySelectorAll('video').forEach((v) => { v.currentTime = 0; }));
    await press(t.page, '[data-tool=scroll] .run'); await t.page.waitForTimeout(700); const early = await at(t.page);
    await t.page.waitForFunction(() => { const f = document.getElementById('feed'); return f.scrollTop >= f.clientHeight * 0.99; }, null, { timeout: 9000 }).catch(() => undefined);
    check(early === 0 && await at(t.page) >= 0.99, 'scroll: waits for the video to end, also when it plays in a loop');
    const w = await t.page.evaluate(() => { const r = document.querySelector('[data-vl-version]').shadowRoot.querySelector('.tools').getBoundingClientRect(); return [r.left, r.right]; });
    check(w[0] >= 0 && w[1] <= 390, `narrow window: the buttons fit (${w.map(Math.round)})`); await t.ctx.close();
  })(),
  (async () => {
    const cdn = 'https://scontent-abc1-1.cdninstagram.com/', xml = (q, codec, n, mime) => `<Representation mimeType="${mime}" codecs="${codec}" width="1080" height="1920" FBQualityLabel="${q}" FBContentLength="400000"><BaseURL>${cdn}${n}</BaseURL></Representation>`;
    const media = { code: 'MadeUp12345', media_type: 2, like_count: 1, user: { username: 'made.up.kitchen' }, video_versions: [{ width: 720, height: 1280, url: `${cdn}whole.mp4` }], video_dash_manifest: xml('1080p', 'vp09.00.40.08', 'v1080.mp4', 'video/mp4') + xml('', 'mp4a.40.2', 'sound.mp4', 'audio/mp4') };
    const t = await open('https://www.instagram.com/reel/MadeUp12345/', `<!doctype html><title>TEST</title><style>${css}</style><main><article><video src="${cdn}whole.mp4" muted></video></article></main><script type="application/json">${JSON.stringify({ a: { b: [media] } })}</script>`, { width: 1225, height: 636 });
    await press(t.page, '[data-tool=download] .more'); await t.page.screenshot({ path: join(out, 'instagram-menu.png') });
    const d = await take(t.page, () => t.page.locator('.toolmenu button', { hasText: '1080p' }).click());
    const p = probe(d.path), v = p.streams.find((s) => s.codec_type === 'video'), a = p.streams.find((s) => s.codec_type === 'audio');
    check(v?.width === 1080 && !!a && Math.abs(p.format.duration - 3) < 0.15 && Math.abs(v.start_time - a.start_time) < 0.05, `instagram: 1080p picture and sound joined into one file (${v?.codec_name} + ${a?.codec_name}, ${p.format.duration}s)`);
    execFileSync('ffmpeg', ['-v', 'error', '-xerror', '-i', d.path, '-f', 'null', '-']); check(true, 'instagram: the joined file plays through without an error');
    const save = await t.page.evaluate(() => { const r = document.querySelector('[data-vl-version]').shadowRoot; const b = (e) => e.getBoundingClientRect(); return b(r.querySelector('.tools')).bottom <= b(r.querySelector('button')).top; });
    check(await t.page.locator('[data-tool=scroll]').isHidden(), 'instagram: no Auto scroll on a single Reel');
    check(save, 'instagram: the new buttons sit above Save, not over it'); check(t.errors.length === 0, `instagram: no page errors ${t.errors[0] ?? ''}`); await t.ctx.close();
  })(),
  // 0.11.0: all videos of a creator, from the profile, in two loads
  ...[['tiktok', 'https://www.tiktok.com/@made.up.kitchen'], ['instagram', 'https://www.instagram.com/made.up.kitchen/reels/']].map(async ([site, url]) => {
    const cdn = site === 'tiktok' ? TT : 'https://scontent-abc1-1.cdninstagram.com/', vid = (i) => (site === 'tiktok' ? `74000000000000000${10 + i}` : `MadeUp123${10 + i}`);
    const items = Array.from({ length: 12 }, (_, i) => ({ platform: site, platform_id: vid(i), handle: 'made.up.kitchen', published_at: `2026-01-${28 - i}T00:00:00.000Z`, files: [{ quality: 1080, urls: [`${cdn}whole.mp4`], codec: 'h265', bytes: 2e6 }, { quality: 720, urls: [`${cdn}gone.mp4`], codec: 'h264' }] }));
    const html = `<!doctype html><title>TEST</title><style>body{margin:0;background:#111}a{display:inline-block;width:30%;height:300px;background:#333;margin:1%}</style><main><nav><a href="/made.up.kitchen/" style="height:30px">Posts</a></nav><div id="g"></div></main><script>
      const items=${JSON.stringify(items)}, site='${site}', ready=()=>site==='tiktok'||location.pathname==='/made.up.kitchen/'; let n=0, busy=false;
      const load=()=>{ if(busy||!ready()||n>=items.length)return; busy=true; setTimeout(()=>{ const part=items.slice(n,n+6); n+=6; g.insertAdjacentHTML('beforeend',part.map(i=>site==='tiktok'?'<div data-e2e="user-post-item"><a href="/@made.up.kitchen/video/'+i.platform_id+'">1</a></div>':'<a href="/reel/'+i.platform_id+'/">1</a>').join('')); postMessage({source:'vl-feed-v1',platform:site,items:part},location.origin); busy=false; },300); };
      document.querySelector('nav a').onclick=(e)=>{e.preventDefault();history.pushState(0,'','/made.up.kitchen/');load();};
      addEventListener('message',(e)=>e.data?.source==='vl-feed-ready-v1'&&load()); addEventListener('scroll',()=>innerHeight+scrollY>=document.documentElement.scrollHeight-5&&load());</script>`;
    const t = await open(url, html, { width: 1225, height: 636 });     const label = () => t.page.evaluate(() => document.querySelector('[data-vl-version]').shadowRoot.querySelector('[data-tool=download] .label').textContent);
    await press(t.page, '[data-tool=download] .run'); await t.page.screenshot({ path: join(out, `creator-${site}.png`) });
    await t.page.locator('.toolmenu .go').click();
    for (let i = 0; i < 100 && !/^Downloaded/.test(await label()); i++) await t.page.waitForTimeout(300);
    const saved = await t.page.evaluate(() => window.__saved ?? []), names = saved.map((s) => s[0]);
    check(new Set(names).size === 12 && saved.every(([n, size]) => n.startsWith(`Video Library/${site} @made.up.kitchen/`) && n.endsWith('1080p.mp4') && size === FILES['whole.mp4'].length), `${site}: all 12 videos of the creator saved once, in the best quality (${names.length}; "${await label()}")`);
    // 0.15.0: the sorted panel's own quality, folder and one-video button, and the button on the page's tiles
    const inRoot = (f, a) => t.page.evaluate(`(${f})(document.querySelector('[data-vl-version]').shadowRoot, ${JSON.stringify(a ?? null)})`);
    await t.page.evaluate(() => scrollTo(0, 0)); await t.page.waitForTimeout(400);
    await t.page.locator('#g a').first().hover(); check(await t.page.locator('.tiledl').isVisible(), `${site}: a tile under the mouse has its own Download`); await t.page.screenshot({ path: join(out, `tile-${site}.png`) });
    await t.page.locator('.tiledl').click(); await t.page.waitForTimeout(1500);
    check((await t.page.evaluate(() => window.__saved.length)) === 13, `${site}: and it downloads that one video`);
    await t.page.locator('.statsbtn').click(); await t.page.waitForTimeout(1500);
    const opts = await inRoot((r) => [...r.querySelectorAll('.dls option')].map((o) => o.textContent));
    check(opts.length === 5 && /^Best/.test(opts[0]) && /1080p/.test(opts[0]), `${site}: the panel offers a quality with its size (${opts.join(' | ')})`);
    await t.page.locator('.dls input').fill('Clients/Kitchen'); await t.page.locator('.dls input').press('Tab');
    await t.page.locator('.cpanel .dl1').first().click(); await t.page.waitForTimeout(1500);
    const last = await t.page.evaluate(() => window.__saved.at(-1)[0]); check(last.startsWith('Clients/Kitchen/') && (await t.page.evaluate(() => window.__saved.length)) === 14, `${site}: one video from the panel, into the folder you typed (${last})`);
    await t.page.screenshot({ path: join(out, `panel-${site}.png`) });
    const fit = await inRoot((r) => { const p = r.querySelector('.cpanel'); return p.scrollWidth <= p.clientWidth + 1; }); check(fit, `${site}: the panel's download row fits`);
    check(t.errors.length === 0, `${site} creator: no page errors ${t.errors[0] ?? ''}`); await t.ctx.close();
  }),
]);
await browser.close();
console.log(`${results.filter(Boolean).length}/${results.length} passed`);
process.exit(results.every(Boolean) ? 0 : 1);
