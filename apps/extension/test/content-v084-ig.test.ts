// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://www.instagram.com/reel/CmAdEuP0001/"}
// 0.8.4 page button on Instagram: product tags are read only once their list is open. Made-up products only.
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
  history.replaceState({}, '', '/reel/CmAdEuP0001/');
  document.body.innerHTML = '';
  window.setInterval = ((h: TimerHandler, ms?: number) => { const id = realSetInterval(h, ms); started.push(id); return id; }) as typeof window.setInterval;
});
afterEach(() => { vi.useRealTimers(); started.forEach((id) => window.clearInterval(id)); started = []; window.setInterval = realSetInterval as typeof window.setInterval; vi.unstubAllGlobals(); });





const PANEL = `<div role="dialog" aria-label="Products"><ul>
  <li><a href="/shopping/product/7300000000000001/"><span>Made-up Glow Serum</span><span>Made Up Beauty</span><span>$24.00</span></a></li>
  <li><a href="https://l.instagram.com/?u=https%3A%2F%2Fmade-up-beauty.example.shop%2Fproducts%2Fnight-cream&e=AT0"><span>Made-up Night Cream</span><span>A$31.50</span></a></li>
</ul></div>`;

describe('Products (N) on an Instagram Reel', () => {
  it('shows nothing while the product list is closed, then Products (2) once it is open', async () => {
    document.body.innerHTML = '<main><article>Made-up reel</article></main>';
    const t = await start(() => Promise.resolve({ ok: true, data: null }));
    const root = t.btn.getRootNode() as ShadowRoot;
    await tick(5);
    const prod = root.querySelector<HTMLButtonElement>('.prodbtn')!;
    expect(prod.hidden).toBe(true);
    document.body.insertAdjacentHTML('beforeend', PANEL); // the person taps View products
    await tick(1100);
    expect(prod.hidden).toBe(false);
    expect(prod.textContent).toBe('Products (2)');
    let answer: any;
    t.listeners.forEach((l) => l({ type: 'read-products' }, {}, (r) => { answer = r; }));
    expect(answer.data.map((p: any) => [p.name, p.url, p.price?.text, p.merchant, p.source])).toEqual([
      ['Made-up Glow Serum', 'https://www.instagram.com/shopping/product/7300000000000001/', '$24.00', 'Made Up Beauty', 'instagram_page'],
      ['Made-up Night Cream', 'https://made-up-beauty.example.shop/products/night-cream', 'A$31.50', 'Example', 'instagram_page'],
    ]);
  });
});
