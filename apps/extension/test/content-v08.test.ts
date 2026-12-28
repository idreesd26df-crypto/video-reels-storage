// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://www.tiktok.com/@madeupcreator/video/7300000000000000001"}
// v0.8 page button: Save product on TikTok videos and product pages, and settings that apply without a reload. chrome.* faked; made-up data.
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
  history.replaceState({}, '', '/@madeupcreator/video/7300000000000000001');
  document.body.innerHTML = '';
  window.setInterval = ((h: TimerHandler, ms?: number) => { const id = realSetInterval(h, ms); started.push(id); return id; }) as typeof window.setInterval;
});
afterEach(() => { vi.useRealTimers(); started.forEach((id) => window.clearInterval(id)); started = []; window.setInterval = realSetInterval as typeof window.setInterval; vi.unstubAllGlobals(); });



const PRODUCT_LINK = '<div><a href="https://www.tiktok.com/view/product/1729384756123456789?region=US&utm_source=copy"><span>Made-up Mini Blender Bottle</span><span>$19.99</span></a></div>';
const PRODUCT_SAVED = { ok: true, data: { ok: true, productId: '44444444-4444-4444-8444-444444444444', created: true, linked: true, libraryName: 'Made Up Library' } };

describe('Save product on a TikTok video', () => {
  it('shows "Save product" when the video shows a TikTok Shop product, and saves it with the video', async () => {
    document.body.innerHTML = PRODUCT_LINK;
    const t = await start((m) => Promise.resolve(m.type === 'save-product' ? PRODUCT_SAVED : { ok: true, data: null }));
    const root = t.btn.getRootNode() as ShadowRoot;
    const prod = root.querySelector<HTMLButtonElement>('.prodbtn')!;
    await tick(5);
    expect(prod.hidden).toBe(false);
    expect(prod.textContent).toBe('Save product: Made-up Mini Blender Bottle');
    prod.click();
    await tick(5);
    const sent = t.runtime.sendMessage.mock.calls.map((c: any[]) => c[0]).find((m: any) => m.type === 'save-product');
    expect(sent.request.product).toEqual({ name: 'Made-up Mini Blender Bottle', url: 'https://www.tiktok.com/view/product/1729384756123456789', price_text: '$19.99', price: 19.99, currency: null, shop_name: null });
    expect(sent.request.source).toBe('tiktok_page');
    expect(sent.request.read).toMatchObject({ platform: 'tiktok', platform_id: '7300000000000000001' }); // the video is saved with it
    expect(prod.textContent).toMatch(/Saved to Products in Made Up Library, linked to this video/);
  });
  it('shows nothing extra on a video with no product, and finds one that appears a moment later', async () => {
    const t = await start(() => Promise.resolve({ ok: true, data: null }));
    const prod = (t.btn.getRootNode() as ShadowRoot).querySelector<HTMLButtonElement>('.prodbtn')!;
    await tick(5);
    expect(prod.hidden).toBe(true);
    document.body.innerHTML = PRODUCT_LINK; // TikTok fills the page in after it opens
    await tick(1100);
    expect(prod.hidden).toBe(false);
  });
  it('lets you tick which ones to save when the video shows several products (0.8.4: Products (N))', async () => {
    document.body.innerHTML = PRODUCT_LINK + '<a href="/view/product/2222222222222222222">Made-up Desk Fan <b>A$24.95</b></a>';
    const many = { ok: true, data: { ok: true, libraryName: 'Made Up Library', linked: true, results: [{ ok: true, productId: 'p-2', created: true }] } };
    const t = await start((m) => Promise.resolve(m.type === 'save-products' ? many : { ok: true, data: null }));
    const root = t.btn.getRootNode() as ShadowRoot;
    await tick(5);
    const prod = root.querySelector<HTMLButtonElement>('.prodbtn')!;
    expect(prod.textContent).toBe('Products (2)');
    prod.click();
    const rows = root.querySelectorAll<HTMLLabelElement>('.ppanel .pick');
    expect(rows).toHaveLength(2);
    expect(rows[1]!.textContent).toContain('A$24.95');
    rows[0]!.querySelector<HTMLInputElement>('input')!.click(); // untick the first
    const save = root.querySelector<HTMLButtonElement>('.ppanel .psave')!;
    expect(save.textContent).toBe('Save 1 product');
    save.click();
    await tick(5);
    const sent = t.runtime.sendMessage.mock.calls.map((c: any[]) => c[0]).find((m: any) => m.type === 'save-products');
    expect(sent.request.products).toHaveLength(1);
    expect(sent.request.products[0]).toMatchObject({ name: 'Made-up Desk Fan', currency: 'AUD', price: 24.95, source: 'tiktok_page' });
    expect(sent.request.read).toMatchObject({ platform: 'tiktok' });
    expect(root.querySelector('.ppanel .pres')!.textContent).toBe('Saved 1 product in Made Up Library, linked to this video');
  });
  it('turns off in Settings, in open tabs too, without a reload', async () => {
    document.body.innerHTML = PRODUCT_LINK;
    const t = await start(() => Promise.resolve({ ok: true, data: null }));
    const prod = (t.btn.getRootNode() as ShadowRoot).querySelector<HTMLButtonElement>('.prodbtn')!;
    await tick(5);
    expect(prod.hidden).toBe(false);
    t.storageListeners.forEach((l) => l({ 'vl-prefs': { newValue: JSON.stringify({ badge: 'both', quickPanel: true, trackButton: true, productButton: false }) } }, 'local'));
    await tick(5);
    expect(prod.hidden).toBe(true);
  });
});

describe('Save product on a TikTok product page', () => {
  it('the main button saves the product the page shows, on its own', async () => {
    history.replaceState({}, '', '/view/product/1729384756123456789?region=US');
    document.body.innerHTML = '<main><h1>Made-up Portable Juicer Cup</h1><span>$24.95</span><s>$39.99</s></main>';
    const t = await start((m) => Promise.resolve(m.type === 'save-product' ? { ok: true, data: { ...PRODUCT_SAVED.data, linked: false } } : { ok: true, data: null }));
    await tick(5);
    expect(t.btn.dataset.mode).toBe('product');
    expect(t.label()).toBe('Save product: Made-up Portable Juicer Cup');
    t.btn.click();
    await tick(5);
    const sent = t.runtime.sendMessage.mock.calls.map((c: any[]) => c[0]).find((m: any) => m.type === 'save-product');
    expect(sent.request).toMatchObject({ product: { name: 'Made-up Portable Juicer Cup', url: 'https://www.tiktok.com/view/product/1729384756123456789', price_text: '$24.95' } });
    expect(sent.request.read).toBeUndefined();
    expect(sent.request.video_id).toBeUndefined();
    expect(t.btn.dataset.state).toBe('ok');
    expect(t.label()).toBe('Saved to Products in Made Up Library');
  });
});
