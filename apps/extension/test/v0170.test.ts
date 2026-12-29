import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { allowedSender } from '../lib/account';
import { createHelper, pageAddress, why, type HelperJob } from '../lib/helper';

/** A made-up helper process. */
function port() {
  const on: ((m: unknown) => void)[] = [], off: (() => void)[] = [], sent: unknown[] = [];
  return { sent, say: (m: unknown) => on.forEach((f) => f(m)), die: () => off.forEach((f) => f()), disconnect: vi.fn(), postMessage: (m: unknown) => { sent.push(m); }, onMessage: { addListener: (f: (m: unknown) => void) => { on.push(f); } }, onDisconnect: { addListener: (f: () => void) => { off.push(f); } } };
}
const setup = () => { const ports: ReturnType<typeof port>[] = [], done: HelperJob[] = []; return { ports, done, h: createHelper({ connect: () => { const p = port(); ports.push(p); return p; }, finished: (j) => { done.push({ ...j }); } }) }; };
const V = 'https://www.youtube.com/watch?v=mAdEuPvid0';

describe('yt-dlp on this computer', () => {
  it('sends one address, shows how far it is and where the file went', () => {
    const { h, ports, done } = setup(); h.get(`${V}1`, 720, 'Video Library/youtube', 'Made up');
    expect(ports[0]!.sent).toEqual([{ cmd: 'get', url: `${V}1`, quality: 720, folder: 'Video Library/youtube' }]);
    ports[0]!.say({ type: 'progress', percent: '41.0%', speed: '3.00MiB/s', sound: false }); expect(h.list()[0]!.text).toBe('Downloading 41.0% · 3.00MiB/s');
    ports[0]!.say({ type: 'done', lines: '720', file: 'x.mp4' }); ports[0]!.die();
    expect(done).toEqual([expect.objectContaining({ status: 'done', text: 'Downloaded in 720p, in Downloads › Video Library › youtube' })]);
  });
  it('runs two at once, the same video once, and the next when one ends', () => {
    const { h, ports } = setup(); for (const n of [1, 2, 3, 3]) h.get(`${V}${n}`, null, 'a', '');
    expect(ports).toHaveLength(2); expect(h.list().map((j) => j.status)).toEqual(['running', 'running', 'waiting']);
    ports[0]!.die(); expect(ports).toHaveLength(3); expect(h.list()[0]!.status).toBe('failed');
  });
  it('stops when asked', () => {
    const { h, ports, done } = setup(); const j = h.get(`${V}1`, null, 'a', ''); h.stop(j.id); expect(ports[0]!.sent[1]).toEqual({ cmd: 'stop' });
    ports[0]!.say({ type: 'stopped' }); expect([h.list()[0]!.status, done.length]).toEqual(['stopped', 0]);
  });
  it('says whether it is set up', async () => {
    const { h, ports } = setup(); const a = h.ping(); ports[0]!.die(); expect(await a).toEqual({ state: 'none' });
    const b = h.ping(); ports[1]!.say({ type: 'missing' }); expect(await b).toEqual({ state: 'missing' });
    const c = h.ping(); ports[2]!.say({ type: 'ready', version: '2026.12.06', ffmpeg: true }); expect(await c).toEqual({ state: 'ready', version: '2026.12.06', ffmpeg: true });
  });
  it('takes only https pages, and only from our own popup', () => {
    expect(pageAddress(`${V}1`)).toBe(`${V}1`);
    for (const u of ['file:///c:/x', 'https://me:pw@a.example/', 4]) expect(pageAddress(u)).toBeNull();
    for (const t of ['helper-get', 'helper-ping', 'helper-list', 'helper-stop']) expect(allowedSender(t, { id: 'x', tab: {}, url: 'https://www.youtube.com/' }, 'x')).toBe(false);
    expect(JSON.parse(readFileSync('public/helper/host.json', 'utf8')).allowed_origins).toEqual(['chrome-extension://aimilfijkimeccbcamhalplfhclaeehb/']);
  });
  it('gives reasons in plain words', () => {
    expect(why('[youtube] x: Sign in to confirm you’re not a bot. Use --cookies')).toMatch(/not a robot/); expect(why('This video is DRM protected')).toMatch(/copy-protected/);
    expect(why('Private video. Sign in if')).toMatch(/sign-in/); expect(why('Unsupported URL: x')).toMatch(/No video/); expect(why('')).toMatch(/goes on/);
  });
});
