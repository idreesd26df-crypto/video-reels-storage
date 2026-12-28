// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://www.youtube.com/watch?v=nowVIDEO222"}
// v0.8.1 page button on a YouTube watch page reached without a reload: it saves the video in the address (never one
// in the Up next list), shows its title, sits on the player, and says which library the save went to. chrome.* faked;
// made-up titles and ids only.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { HOST_ID, OWNER_ATTR } from '../lib/runtime';

type Listener = (msg: any, sender: unknown, reply: (r: unknown) => void) => unknown;
const LIB = '33333333-3333-4333-8333-333333333333';
const VID = '22222222-2222-4222-8222-222222222222';

function fakeCtx(runtime: { id?: string }) {
  const onInv: (() => void)[] = [];
  let aborted = false;
  const ctx = {
    get isInvalid() { if (!runtime.id && !aborted) { aborted = true; onInv.forEach((f) => f()); } return aborted; },
    get isValid() { return !ctx.isInvalid; },
    onInvalidated: (cb: () => void) => { onInv.push(cb); return () => undefined; },
    setInterval: (h: () => void, ms: number) => { const id = window.setInterval(() => { if (ctx.isValid) h(); }, ms); onInv.push(() => window.clearInterval(id)); return id; },
    setTimeout: (h: () => void, ms: number) => { const id = setTimeout(() => { if (ctx.isValid) h(); }, ms); onInv.push(() => clearTimeout(id)); return id; },
    addEventListener: (t: EventTarget, type: string, h: EventListener) => t.addEventListener(type, h),
  };
  return ctx;
}

async function start(sendMessage: (m: any) => unknown) {
  const listeners: Listener[] = [];
  const runtime: any = {
    id: 'madeupextensionid', getManifest: () => ({ version: '0.8.1' }), sendMessage: vi.fn(sendMessage),
    onMessage: { addListener: (l: Listener) => listeners.push(l), removeListener: vi.fn() },
  };
  vi.stubGlobal('chrome', { runtime });
  vi.stubGlobal('defineContentScript', (def: unknown) => def);
  vi.resetModules();
  const def = (await import('../entrypoints/video.content')).default as unknown as { main(ctx: unknown): void };
  def.main(fakeCtx(runtime));
  const host = Array.from(document.querySelectorAll<HTMLElement>(`[id="${HOST_ID}"]`)).find((h) => h.getAttribute(OWNER_ATTR) === document.documentElement.getAttribute(OWNER_ATTR))!;
  const btn = host.shadowRoot!.querySelector('button')!;
  return { runtime, host, btn, label: () => btn.querySelector('.label')?.textContent ?? '' };
}
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

/** The page as YouTube leaves it after moving from oldVIDEO111 to nowVIDEO222 without a reload. */
function youtubeAfterMove() {
  document.head.innerHTML = `<title>Made-up Part 3 - YouTube</title><link rel="canonical" href="https://www.youtube.com/watch?v=oldVIDEO111">
    <script>var ytInitialPlayerResponse = {"videoDetails":{"videoId":"oldVIDEO111","title":"Made-up first video","author":"Old Channel"}};</script>`;
  document.body.innerHTML = `<ytd-watch-flexy video-id="nowVIDEO222">
    <div id="movie_player"></div>
    <ytd-watch-metadata><h1><yt-formatted-string>Made-up Part 3: the long title that goes on and on</yt-formatted-string></h1>
      <ytd-channel-name><a href="/@madeup">Made-up Channel</a></ytd-channel-name></ytd-watch-metadata>
    <div id="secondary"><ytd-compact-video-renderer><a id="thumbnail" href="/watch?v=sideVIDEO33"><span id="video-title">Made-up Part 1</span></a></ytd-compact-video-renderer></div>
  </ytd-watch-flexy>`;
  const player = document.getElementById('movie_player')!;
  player.getBoundingClientRect = () => ({ top: 80, left: 100, right: 1100, bottom: 650, width: 1000, height: 570, x: 100, y: 80, toJSON: () => ({}) });
}

const realSetInterval = window.setInterval.bind(window);
let started: number[] = [];
beforeEach(() => {
  document.documentElement.removeAttribute(OWNER_ATTR); document.querySelectorAll(`[id="${HOST_ID}"]`).forEach((e) => e.remove());
  history.replaceState({}, '', '/watch?v=nowVIDEO222');
  youtubeAfterMove();
  window.setInterval = ((h: TimerHandler, ms?: number) => { const id = realSetInterval(h, ms); started.push(id); return id; }) as typeof window.setInterval;
});
afterEach(() => { started.forEach((id) => window.clearInterval(id)); started = []; window.setInterval = realSetInterval as typeof window.setInterval; vi.unstubAllGlobals(); });

const saved = { ok: true, data: { ok: true, status: 'saved', libraryName: 'yt viral', videoId: VID, libraryId: LIB, canEdit: true } };

describe('page Save button on YouTube (it seemed to save a video from the list beside the player)', () => {
  it('saves the video in the address with its title, even after hovering a video in the Up next list', async () => {
    const t = await start((m) => Promise.resolve(m.type === 'save' ? saved : { ok: true, data: null }));
    document.querySelector('ytd-compact-video-renderer a')!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    t.btn.click();
    await tick(5);
    const sent = t.runtime.sendMessage.mock.calls.find((c: any[]) => c[0].type === 'save')![0];
    expect(sent.request.read).toMatchObject({ platform: 'youtube', platform_id: 'nowVIDEO222', title: 'Made-up Part 3: the long title that goes on and on', author_handle: 'Made-up Channel' });
    expect(JSON.stringify(sent)).not.toMatch(/sideVIDEO33|Part 1|oldVIDEO111/);
  });

  it('names the video being watched on the button and in its tooltip', async () => {
    const t = await start(() => Promise.resolve({ ok: true, data: null }));
    expect(t.label()).toBe('Save “Made-up Part 3: the long…”');
    expect(t.btn.title).toContain('Made-up Part 3: the long title that goes on and on');
    expect(t.btn.title).not.toContain('Part 1');
  });

  it('after saving, says which library it went to and opens the video there', async () => {
    const t = await start((m) => Promise.resolve(m.type === 'save' ? saved : { ok: true, data: null }));
    t.btn.click();
    await tick(5);
    expect(t.btn.dataset.state).toBe('ok');
    expect(t.label()).toBe('Saved to yt viral · Open');
    expect(t.btn.title).toContain('Made-up Part 3');
    t.btn.click(); // a second click opens it instead of saving again
    await tick(5);
    expect(t.runtime.sendMessage.mock.calls.filter((c: any[]) => c[0].type === 'save')).toHaveLength(1);
    expect(t.runtime.sendMessage.mock.calls.find((c: any[]) => c[0].type === 'open-video')![0]).toMatchObject({ video_id: VID, library_id: LIB });
  });

  it('a video already in the library names the library, and opens there', async () => {
    const known = { videoId: VID, libraryId: LIB, libraryName: 'yt viral', savedBy: null, savedAt: '2026-12-28T00:00:00Z', mine: true };
    const t = await start((m) => Promise.resolve(m.type === 'lookup' ? { ok: true, data: known } : { ok: true, data: null }));
    await tick(5);
    expect(t.label()).toBe('Saved by you · yt viral');
    t.btn.click();
    await tick(5);
    expect(t.runtime.sendMessage.mock.calls.find((c: any[]) => c[0].type === 'open-video')![0]).toMatchObject({ video_id: VID, library_id: LIB });
  });

  it('sits on the player, not over the list on the right', async () => {
    const t = await start(() => Promise.resolve({ ok: true, data: null }));
    expect(t.host.style.getPropertyValue('--vl-top')).toBe('92px');
    expect(t.host.style.getPropertyValue('--vl-left')).toBe('112px');
    expect(t.host.style.getPropertyValue('--vl-right')).toBe('auto');
  });
});
