// v0.16.0 check in a headless Chrome with every request stubbed (made-up TEST site and files, made with ffmpeg): the built
// popup on a page of any site finds its video, and the built page script downloads it as a file or puts its stream together.
// Usage: CHROME=/path/to/google-chrome node e2e/render-v016.mjs   (needs `npm run build -w apps/extension` and ffmpeg)
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const here = dirname(fileURLToPath(import.meta.url)), ext = join(here, '..', 'apps', 'extension', '.output', 'chrome-mv3');
const out = join(here, 'out', 'v016'); mkdirSync(out, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), 'vl-v016-'));
const results = [], check = (ok, what) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}: ${what}`); };
const ff = (...a) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a], { cwd: tmp });
const src = (s) => ['-f', 'lavfi', '-i', `testsrc=s=${s}:r=30:d=4`, '-f', 'lavfi', '-i', 'sine=440:d=4', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '30', '-pix_fmt', 'yuv420p', '-c:a', 'aac'];
ff(...src('1280x720'), '-movflags', '+faststart', 'clip_720p.mp4');
for (const [n, s] of [['low', '640x360'], ['high', '1920x1080']]) ff(...src(s), '-hls_time', '1', '-hls_playlist_type', 'vod', `${n}.m3u8`);
writeFileSync(join(tmp, 'master.m3u8'), '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=500000,RESOLUTION=640x360\nlow.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=2000000,RESOLUTION=1920x1080\nhigh.m3u8\n');
writeFileSync(join(tmp, 'locked.m3u8'), readFileSync(join(tmp, 'low.m3u8'), 'utf8').replace('#EXTINF', '#EXT-X-KEY:METHOD=SAMPLE-AES,URI="skd://made-up"\n#EXTINF'));
writeFileSync(join(tmp, 'live.m3u8'), readFileSync(join(tmp, 'low.m3u8'), 'utf8').replace('#EXT-X-ENDLIST', ''));
const probe = (f) => { const p = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', f], { encoding: 'utf8' })); return `${p.streams.map((s) => s.height ?? s.codec_name).join('+')} ${Math.round(p.format.duration)}s`; };
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.mp4': 'video/mp4', '.m3u8': 'application/vnd.apple.mpegurl', '.ts': 'video/mp2t', '.png': 'image/png', '.svg': 'image/svg+xml' };
const browser = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox'] });

/** The made-up site in one page, the popup in another; what the popup runs "in the tab" really runs in the site's page. */
async function open(body, { refuse = false, scheme = 'light', tab = 'https://watch.example/v/made-up-1', helper = 'none' } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 700 }, serviceWorkers: 'block', acceptDownloads: true, bypassCSP: true, colorScheme: scheme });
  await ctx.route('**/*', (r) => {
    const u = new URL(r.request().url()), name = u.pathname.slice(1);
    if (u.host === 'watch.example') return r.fulfill({ contentType: 'text/html', body: `<!doctype html><title>Made-up blender test</title><body style="margin:0;background:#222">${body}` });
    const file = join(u.host === 'popup.example' ? ext : tmp, name);
    return existsSync(file) ? r.fulfill({ body: readFileSync(file), headers: { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'access-control-allow-origin': '*' } }) : r.fulfill({ status: 404, body: '' });
  });
  const errors = [], saved = []; const site = await ctx.newPage(); site.on('pageerror', (e) => errors.push(String(e)));
  await site.exposeFunction('__ask', async (m, bytes) => {
    if (m.type === 'save-link') { if (refuse) return { ok: false, error: 'Refused' }; saved.push([m.type, m.name, m.url]); return { ok: true, data: 1 }; }
    const f = join(tmp, `got${saved.length}.mp4`); writeFileSync(f, Buffer.from(bytes, 'base64')); saved.push([m.type, m.name, probe(f)]); return { ok: true, data: 1 };
  });
  await site.goto('https://watch.example/v/made-up-1');
  await site.evaluate(() => { window.chrome = { runtime: { id: 'x', sendMessage: async (m) => { let b = ''; if (m.type === 'save-file') b = await new Promise(async (y) => { const r = new FileReader(); r.onload = () => y(r.result.split(',')[1]); r.readAsDataURL(await (await fetch(m.url)).blob()); }); return window.__ask(m, b); } } }; });
  await site.waitForTimeout(400);
  const popup = await ctx.newPage(); popup.on('pageerror', (e) => errors.push(String(e))); await popup.setViewportSize({ width: 380, height: 640 });
  await popup.exposeFunction('__run', async (o) => { if (o.file) { await site.addScriptTag({ content: readFileSync(join(ext, o.file), 'utf8') }); return null; } return site.evaluate(([f, a]) => (0, eval)(`(${f})`)(...a), [o.func, o.args]); });
  await popup.addInitScript(([tab, helper]) => {
    const LIB = '11111111-1111-4111-8111-111111111111';
    const answers = { state: { configured: true, signedIn: true, email: 'alex.demo@example.com', userId: 'u', displayName: 'Alex Demo', provider: 'google', defaultLibraryId: LIB, webAppUrl: 'https://example.com', queue: { pending: 0, failed: 0, held: 0 } }, libraries: [{ id: LIB, name: 'Kitchen gadgets swipe file', role: 'owner' }], 'library-extras': { folders: [], tags: [] }, alerts: [], recent: [], 'inbox-count': 0, 'helper-ping': { state: helper, version: '2026.12.06', ffmpeg: true }, 'helper-list': [] };
    window.__got = [];
    window.chrome = { runtime: { id: 'x', getManifest: () => ({ version: '0', content_scripts: [] }), sendMessage: async (m) => { if (m.type === 'helper-get') { window.__got.push(m); answers['helper-list'] = [{ id: 1, url: m.url, title: 'Made-up desk setup tour', status: 'running', text: 'Downloading 41.0% · 3.00MiB/s' }]; } return { ok: true, data: answers[m.type] ?? null }; } }, storage: { onChanged: { addListener() {}, removeListener() {} } },
      tabs: { query: async () => [{ id: 1, url: tab }], create: async () => ({}), sendMessage: async () => null },
      scripting: { executeScript: async (o) => [{ result: await window.__run(o.files ? { file: o.files[0] } : { func: o.func.toString(), args: o.args ?? [] }) }] } };
    window.browser = window.chrome;
  }, [tab, helper]);
  await popup.goto('https://popup.example/popup.html');
  const line = async () => { await site.waitForFunction(() => /Downloaded|Chrome is|This /.test(document.querySelector('[data-vl-anywhere]')?.shadowRoot.querySelector('span').textContent ?? ''), null, { timeout: 15000 }).catch(() => undefined); return site.evaluate(() => document.querySelector('[data-vl-anywhere]')?.shadowRoot.querySelector('span').textContent); };
  const card = popup.getByRole('region', { name: 'Download from this page' });
  return { ctx, site, popup, card, saved, errors, line, go: () => card.getByRole('button', { name: 'Download', exact: true }).click() };
}
const player = (attrs) => `<video ${attrs} muted autoplay loop style="width:900px;height:600px"></video>`;
const stream = (name) => `${player('')}<script>fetch('https://cdn.example/${name}')</script>`;

await Promise.all([
  (async () => {
    const t = await open(player('src="https://cdn.example/clip_720p.mp4"')); await t.card.waitFor({ timeout: 8000 });
    check(await t.card.getByText('Best (720p)').count() === 1, 'file: the popup shows the video and its quality');
    await t.popup.screenshot({ path: join(out, 'popup.png') }); await t.go(); const said = await t.line();
    check(t.saved[0]?.[0] === 'save-link' && t.saved[0][1] === 'Video Library/watch.example/Made up blender test-made-up-1-720p.mp4', `file: goes to Chrome's downloads, in a folder for the site (${t.saved[0]?.[1]})`);
    check(/^720p: Chrome is downloading/.test(said), 'file: the page says so'); await t.site.screenshot({ path: join(out, 'page.png') });
    check(!(await t.popup.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)) && !t.errors.length, `file: the popup fits, no errors ${t.errors}`); await t.ctx.close();
  })(),
  (async () => {
    const t = await open(player('src="https://cdn.example/clip_720p.mp4"'), { refuse: true, scheme: 'dark' }); await t.card.waitFor(); await t.popup.screenshot({ path: join(out, 'popup-dark.png') }); await t.go(); await t.line();
    check(t.saved[0]?.[0] === 'save-file' && t.saved[0][2] === '720+aac 4s', `refused by Chrome alone: the page fetches it (${t.saved[0]?.[2]})`); await t.ctx.close();
  })(),
  (async () => {
    const t = await open(stream('master.m3u8')); await t.card.waitFor(); await t.go(); const said = await t.line();
    check(t.saved[0]?.[2] === '1080+aac 4s' && /1080p/.test(said), `stream: best quality with sound as one MP4 (${t.saved[0]?.[2]})`); await t.ctx.close();
  })(),
  (async () => {
    const t = await open(stream('master.m3u8')); await t.card.waitFor(); await t.card.getByLabel('Quality').selectOption('720'); await t.go(); await t.line();
    check(t.saved[0]?.[2] === '360+aac 4s' && /-360p\.mp4$/.test(t.saved[0][1]), `stream: never above the picked quality, and the name says the real one (${t.saved[0]?.[2]})`); await t.ctx.close();
  })(),
  ...['light', 'dark'].map(async (scheme) => {
    const t = await open('', { scheme, tab: 'https://www.youtube.com/watch?v=mAdEuPvid01', helper: 'ready' }); const c = t.popup.getByRole('region', { name: 'Download with yt-dlp' }); await c.waitFor();
    await c.getByLabel('Quality for yt-dlp').selectOption('1080'); await c.getByRole('button', { name: 'Download', exact: true }).click(); await c.getByText('Downloading 41.0%').waitFor();
    const m = await t.popup.evaluate(() => window.__got); await t.popup.screenshot({ path: join(out, `youtube-${scheme}.png`) });
    check(m.length === 1 && m[0].quality === 1080 && m[0].folder === 'Video Library/youtube' && /mAdEuPvid01/.test(m[0].url) && !t.errors.length, `YouTube (${scheme}): asks yt-dlp for the picked quality and shows progress`);
    check(await t.card.count() === 0 && !(await t.popup.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)), `YouTube (${scheme}): one download card, and it fits`); await t.ctx.close();
  }),
  (async () => { const t = await open('', { tab: 'https://www.youtube.com/watch?v=mAdEuPvid01' }); check(await t.popup.getByText('install.bat').waitFor({ timeout: 8000 }).then(() => true, () => false), 'YouTube without the helper: says how to set it up'); await t.popup.screenshot({ path: join(out, 'youtube-setup.png') }); await t.ctx.close(); })(),
  ...[['locked.m3u8', /copy-protected/], ['live.m3u8', /live stream/]].map(async ([name, say]) => {
    const t = await open(stream(name)); await t.card.waitFor(); await t.go(); const said = await t.line();
    check(say.test(said) && !t.saved.length, `${name}: left alone, and says why`); await t.ctx.close();
  }),
]);
await browser.close();
console.log(`${results.filter(Boolean).length}/${results.length} passed`); process.exit(results.every(Boolean) ? 0 : 1);
