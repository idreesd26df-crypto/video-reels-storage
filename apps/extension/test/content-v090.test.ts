// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://www.tiktok.com/@made.up.kitchen"}
// 0.9.0 page button on a TikTok profile: only the Track pill and "Creator stats & sort" (the hidden Tag & note button
// really is hidden now), the Sort panel with the page's own numbers, sorting with unknown values last, and its buttons.
// chrome.* faked; made-up creator and numbers only.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { HOST_ID, NO_ANSWER, OWNER_ATTR, UPDATED } from '../lib/runtime';

type Listener = (msg: any, sender: unknown, reply: (r: unknown) => void) => unknown;

function fakeCtx(runtime: { id?: string }) {
  const onInv: (() => void)[] = [];
  let aborted = false;
  const invalidate = () => { if (!aborted) { aborted = true; onInv.forEach((f) => f()); } };
  const ctx = {
    get isInvalid() { if (!runtime.id) invalidate(); return aborted; },
    get isValid() { return !ctx.isInvalid; },
    onInvalidated: (cb: () => void) => { onInv.push(cb); return () => undefined; },
    setInterval: (h: () => void, ms: number) => { const id = window.setInterval(() => { if (ctx.isValid) h(); }, ms); onInv.push(() => window.clearInterval(id)); return id; },
    setTimeout: (h: () => void, ms: number) => { const id = setTimeout(() => { if (ctx.isValid) h(); }, ms); onInv.push(() => clearTimeout(id)); return id; },
    addEventListener: (t: EventTarget, type: string, h: EventListener) => t.addEventListener(type, h),
    invalidate,
  };
  return ctx;
}

async function start(sendMessage: (m: any) => unknown) {
  const listeners: Listener[] = [];
  const runtime: any = {
    id: 'madeupextensionid',
    getManifest: () => ({ version: '0.8.0' }),
    sendMessage: vi.fn(sendMessage),
    onMessage: { addListener: (l: Listener) => listeners.push(l), removeListener: vi.fn() },
  };
  const storageListeners: ((c: Record<string, { newValue?: unknown }>, area: string) => void)[] = [];
  vi.stubGlobal('chrome', { runtime, storage: { onChanged: { addListener: (l: any) => storageListeners.push(l), removeListener: vi.fn() } } });
  vi.stubGlobal('defineContentScript', (def: unknown) => def);
  vi.resetModules();
  const def = (await import('../entrypoints/video.content')).default as unknown as { main(ctx: unknown): void };
  const ctx = fakeCtx(runtime);
  def.main(ctx);
  const hosts = () => Array.from(document.querySelectorAll(`[id="${HOST_ID}"]`));
  const host = hosts().find((h) => h.getAttribute(OWNER_ATTR) === document.documentElement.getAttribute(OWNER_ATTR))!;
  const btn = host.shadowRoot!.querySelector('button')!;
  return { runtime, ctx, btn, hosts, listeners, storageListeners, label: () => btn.querySelector('.label')?.textContent ?? '' };
}
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

// Each test starts copies of the script; their timers must not run on into the next test
const realSetInterval = window.setInterval.bind(window);
let started: number[] = [];
beforeEach(() => {
  document.documentElement.removeAttribute(OWNER_ATTR); document.querySelectorAll(`[id="${HOST_ID}"]`).forEach((e) => e.remove());
  history.replaceState({}, '', '/@made.up.kitchen');
  document.body.innerHTML = '';
  window.setInterval = ((h: TimerHandler, ms?: number) => { const id = realSetInterval(h, ms); started.push(id); return id; }) as typeof window.setInterval;
});
afterEach(() => { vi.useRealTimers(); started.forEach((id) => window.clearInterval(id)); started = []; window.setInterval = realSetInterval as typeof window.setInterval; vi.unstubAllGlobals(); });


import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { FEED_SOURCE } from '../lib/feed-hook';
const fixture = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../../../packages/core/test/fixtures/tiktok-profile-stats.html'), 'utf8');
const sentOf = (t: { runtime: any }, type: string) => t.runtime.sendMessage.mock.calls.map((c: any[]) => c[0]).filter((m: any) => m.type === type);
const OK = { ok: true, data: { ok: true, libraryName: 'viral', accountId: 'acc-1', videos: 3, saved: 2, already: 1, tracked: false } };

function load() {
  const doc = new DOMParser().parseFromString(fixture, 'text/html');
  document.head.innerHTML = doc.head.innerHTML;
  document.body.innerHTML = doc.body.innerHTML;
}

describe('TikTok profile: Creator stats & sort', () => {
  it('shows only the Track pill and the stats button; hidden buttons stay hidden', async () => {
    load();
    const t = await start((m) => Promise.resolve(m.type === 'account-status' ? { ok: true, data: { platform: 'tiktok', handle: 'made.up.kitchen', accountId: null, tracked: false, lastError: null } } : { ok: true, data: null }));
    await tick(5);
    const root = t.btn.getRootNode() as ShadowRoot;
    expect(t.label()).toBe('Track @made.up.kitchen');
    expect(root.querySelector<HTMLButtonElement>('.statsbtn')!.hidden).toBe(false);
    expect(root.querySelector<HTMLButtonElement>('.tagbtn')!.hidden).toBe(true);
    expect(root.querySelector<HTMLButtonElement>('.prodbtn')!.hidden).toBe(true);
    // The hidden attribute must win over the buttons' own display (the 0.8 "+ Tag & note" cut off on profiles)
    expect(root.querySelector('style')!.textContent).toMatch(/\[hidden\] \{ display: none !important; \}/);
    expect(root.querySelector('style')!.textContent).toMatch(/max-width: min\(320px, calc\(100vw - 40px\)\)/);
  });

  it('lists the loaded videos with the page’s numbers, sorts them, and saves the top ones', async () => {
    load();
    const t = await start((m) => Promise.resolve(m.type === 'creator-send' ? OK : { ok: true, data: null }));
    await tick(5);
    const root = t.btn.getRootNode() as ShadowRoot;
    root.querySelector<HTMLButtonElement>('.statsbtn')!.click();
    await tick(5);
    const panel = root.querySelector('.cpanel')!;
    expect(panel.querySelector('.ttl strong')!.textContent).toBe('Made-up Kitchen');
    expect(Array.from(panel.querySelectorAll('.kpi dd')).map((d) => d.textContent)).toEqual(['1.23M', '321', '98.8M', '456']);
    expect(panel.querySelector('.loaded')!.textContent).toMatch(/^3 videos loaded — keep scrolling to load more/);
    // Opens as a grid of covers, most views first; the list has every number
    const names = () => Array.from(panel.querySelectorAll('.grid .ct')).map((e) => e.textContent);
    expect(names()).toEqual(['Mini blender for dorm smoothies', 'Egg cooker test', 'Knife sharpener']);
    const chip = (k: string) => panel.querySelector<HTMLButtonElement>(`.chip[data-key="${k}"]`)!;
    const card = panel.querySelector('.grid li');
    // A video that leaves the page (Instagram removes rows as you scroll) stays in the sorted grid
    document.querySelector('a[href*="7400000000000000003"]')!.closest('[data-e2e="user-post-item"]')!.remove();
    chip('views').click();
    await tick(1100);
    expect(names()).toEqual(['Knife sharpener', 'Egg cooker test', 'Mini blender for dorm smoothies']);
    expect(panel.querySelector('.grid li:last-child')).toBe(card); // moved, not drawn again
    chip('views').click();
    chip('list').click();
    const caps = () => Array.from(panel.querySelectorAll('tbody td.cap')).map((td) => td.textContent);
    expect(caps()).toEqual(['Mini blender for dorm smoothies', 'Egg cooker test', 'Knife sharpener']);
    // Likes aren't on the tiles: "—" with a reason, never 0
    const likeCell = panel.querySelector('tbody tr td:nth-child(5)')!;
    expect(likeCell.textContent).toBe('—');
    expect((likeCell as HTMLElement).title).toMatch(/Not loaded yet/);
    // The page's own list arrives (read by the page-world script): likes and the rest fill in
    // (as Chrome delivers it to the page script: from this same window)
    window.dispatchEvent(new MessageEvent('message', { source: window, origin: location.origin, data: { source: FEED_SOURCE, platform: 'tiktok', items: [
      { platform_id: '7400000000000000003', handle: 'made.up.kitchen', views: 987, likes: 900, comments: 50, shares: 10, saves: 40 },
      { platform_id: '7400000000000000002', handle: 'made.up.kitchen', views: 12300, likes: 100, comments: 2, shares: 1, saves: 0 },
    ] } }));
    // A message from another window (an ad frame) is ignored
    window.dispatchEvent(new MessageEvent('message', { source: null, data: { source: FEED_SOURCE, platform: 'tiktok', items: [{ platform_id: '7400000000000000001', handle: 'made.up.kitchen', likes: 999999999 }] } }));
    // Sort by likes, most first; unknown likes go last
    chip('likes').click();
    await tick(2100);
    expect(caps()).toEqual(['Knife sharpener', 'Egg cooker test', 'Mini blender for dorm smoothies']);
    chip('likes').click();
    expect(caps()).toEqual(['Egg cooker test', 'Knife sharpener', 'Mini blender for dorm smoothies']);
    // Min views hides small ones
    const min = panel.querySelector<HTMLInputElement>('input[type="number"]')!;
    min.value = '10000'; min.dispatchEvent(new Event('input'));
    expect(caps()).toEqual(['Egg cooker test', 'Mini blender for dorm smoothies']);
    min.value = ''; min.dispatchEvent(new Event('input'));
    // Save top 10 by views
    chip('views').click();
    Array.from(panel.querySelectorAll<HTMLButtonElement>('.act')).find((b) => b.textContent === 'Save top 10')!.click();
    await tick(5);
    const [sent] = sentOf(t, 'creator-send');
    expect(sent.request).toMatchObject({ platform: 'tiktok', handle: 'made.up.kitchen', track: false, stats: { followers: 1234567, following: 321, total_likes: 98765432, video_count: 456 } });
    expect(sent.request.save_ids).toEqual(['7400000000000000001', '7400000000000000002', '7400000000000000003']);
    expect(sent.request.items.find((i: any) => i.platform_id === '7400000000000000003')).toMatchObject({ views: 987, likes: 900, saves: 40 });
    expect(panel.querySelector('.msg')!.textContent).toBe('Saved 2 to the Inbox in viral (1 was already in the library).');
    // Send stats to Competitors tracks the creator
    Array.from(panel.querySelectorAll<HTMLButtonElement>('.act')).find((b) => b.textContent === 'Send stats to Competitors')!.click();
    await tick(5);
    expect(sentOf(t, 'creator-send')[1].request).toMatchObject({ track: true, save_ids: [] });
    expect(panel.querySelector('.msg')!.textContent).toBe('Sent @made.up.kitchen’s numbers and 3 videos to Competitors in viral.');
    expect(t.label()).toBe('Tracked in Competitors');
  }, 10000);

  it('answers the popup with what the page shows', async () => {
    load();
    const t = await start(() => Promise.resolve({ ok: true, data: null }));
    await tick(5);
    let answer: any;
    t.listeners.forEach((l) => l({ type: 'read-creator' }, {}, (r) => { answer = r; }));
    expect(answer.data).toMatchObject({ platform: 'tiktok', handle: 'made.up.kitchen', loaded: 3, stats: { followers: 1234567 } });
    t.listeners.forEach((l) => l({ type: 'open-creator-panel' }, {}, (r) => { answer = r; }));
    expect(answer).toEqual({ ok: true });
    expect((t.btn.getRootNode() as ShadowRoot).querySelector('.cpanel')).not.toBeNull();
  });
});
