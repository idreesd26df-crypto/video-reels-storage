// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://www.tiktok.com/@made.up.kitchen/video/7400000000000000901"}
// 0.9.1: the page buttons move left of TikTok's open comments panel instead of covering it, and stay put on an
// Instagram reel modal. chrome.* faked; made-up pages (TEST) only.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { HOST_ID, OWNER_ATTR } from '../lib/runtime';
import { avoidSidePanel, CORNER_STACK, looksLikeSideColumn, sidePanels, type Box } from '../lib/placement';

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



const VP = { width: 1024, height: 768 };
const box = (left: number, top: number, right: number, bottom: number): Box => ({ left, top, right, bottom, width: right - left, height: bottom - top });
const rectOf = (b: Box) => ({ ...b, x: b.left, y: b.top, toJSON: () => b }) as DOMRect;
function at(el: Element, b: Box) { Object.defineProperty(el, 'getBoundingClientRect', { value: () => rectOf(b), configurable: true }); }

describe('avoidSidePanel (pure)', () => {
  it('leaves the corner alone when nothing overlaps it', () => {
    expect(avoidSidePanel([], VP)).toBeNull();
    expect(avoidSidePanel([box(0, 0, 300, 768)], VP)).toBeNull();          // a left-side column
    expect(avoidSidePanel([box(640, 0, 1024, 300)], VP)).toBeNull();       // ends above the buttons
  });
  it('moves the stack just left of a right-side panel that covers the corner', () => {
    expect(avoidSidePanel([box(640, 60, 1024, 768)], VP)).toEqual({ right: 1024 - 640 + 16 });
    // the leftmost of two overlapping panels wins
    expect(avoidSidePanel([box(700, 60, 1024, 768), box(600, 400, 1024, 768)], VP)).toEqual({ right: 440 });
  });
  it('also clears what is beside that panel (TikTok’s like and share buttons)', () => {
    expect(avoidSidePanel([box(700, 60, 1024, 768), box(640, 560, 676, 600)], VP, { ...CORNER_STACK, width: 180 })).toEqual({ right: 1024 - 640 + 16 });
  });
  it('goes to the left edge when there is no room beside the panel', () => {
    expect(avoidSidePanel([box(200, 0, 1024, 768)], VP)).toEqual({ left: 16 });
  });
  it('a narrower button stack needs less room', () => {
    expect(avoidSidePanel([box(250, 0, 1024, 768)], VP, { ...CORNER_STACK, width: 180 })).toEqual({ right: 1024 - 250 + 16 });
  });
  it('knows a side column from the video or the whole page', () => {
    expect(looksLikeSideColumn(box(640, 60, 1024, 768), VP)).toBe(true);
    expect(looksLikeSideColumn(box(0, 0, 1024, 768), VP)).toBe(false);     // the whole page
    expect(looksLikeSideColumn(box(300, 60, 700, 768), VP)).toBe(false);   // the video in the middle
    expect(looksLikeSideColumn(box(112, 40, 912, 728), VP)).toBe(false);   // an Instagram modal, away from the edge
    expect(looksLikeSideColumn(box(640, 60, 1024, 200), VP)).toBe(false);  // a short box
  });
});

describe('sidePanels (DOM)', () => {
  it('finds TikTok\'s comments column by its data-e2e names and by what is under the corner', () => {
    document.body.innerHTML = '<div id="page"><div id="video"></div><div id="col"><div data-e2e="comment-list"><div data-e2e="comment-level-1">TEST comment</div></div></div></div>';
    const col = document.getElementById('col')!;
    at(document.getElementById('page')!, box(0, 0, 1024, 768));
    at(document.getElementById('video')!, box(100, 60, 620, 768));
    at(col, box(640, 60, 1024, 768));
    for (const e of Array.from(col.querySelectorAll("div"))) at(e, box(650, 80, 900, 140));
    expect(sidePanels(document, VP, null)).toEqual([box(640, 60, 1024, 768)]);
    // Without data-e2e names: what is under the corner (elementsFromPoint), skipping the extension's own element
    document.body.innerHTML = '<div id="col2"><p id="inner">TEST</p></div><div id="mine"></div>';
    at(document.getElementById('col2')!, box(600, 0, 1024, 768));
    at(document.getElementById('inner')!, box(610, 600, 1000, 700));
    const mine = document.getElementById('mine')!;
    (document as any).elementsFromPoint = () => [mine, document.getElementById('inner')!, document.body];
    expect(sidePanels(document, VP, mine)).toEqual([box(600, 0, 1024, 768)]);
    delete (document as any).elementsFromPoint;
  });
});

describe('TikTok video page with the comments panel open', () => {
  beforeEach(() => {
    document.documentElement.removeAttribute(OWNER_ATTR); document.querySelectorAll(`[id="${HOST_ID}"]`).forEach((e) => e.remove());
    document.body.innerHTML = '';
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('puts the Save and Tag buttons left of the panel, and back in the corner once it closes', async () => {
    history.replaceState({}, '', '/@made.up.kitchen/video/7400000000000000901');
    document.body.innerHTML = '<div id="col"><div data-e2e="comment-list"></div></div>';
    const col = document.getElementById('col')!;
    at(col, box(640, 60, 1024, 768));
    const t = await start(() => Promise.resolve({ ok: true, data: null }));
    await tick(5);
    const host = t.btn.getRootNode() as ShadowRoot;
    const el = host.host as HTMLElement;
    expect(el.style.getPropertyValue('--vl-right')).toBe('400px');
    // The tag button, panels and product button follow the same variables
    const css = host.querySelector('style')!.textContent!;
    expect(css).toMatch(/\.tagbtn \{ top: var\(--vl-tag-top, auto\); left: var\(--vl-left, auto\); right: var\(--vl-right, 20px\)/);
    // Panel closed: the corner again (checked every second; run the check now)
    col.remove();
    window.dispatchEvent(new Event('resize'));
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    await tick(5);
    expect(el.style.getPropertyValue('--vl-right')).toBe('');
    t.ctx.invalidate();
  });
});
