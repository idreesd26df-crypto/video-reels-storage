// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://www.youtube.com/watch?v=mAdEuPvid01"}
// 0.8.4 page button: "Products (N)" on YouTube (product shelf, shop links in the description), the popup's Products
// section asking the page, and Add product by hand. chrome.* faked; made-up products and links only.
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
  history.replaceState({}, '', '/watch?v=mAdEuPvid01');
  document.body.innerHTML = '';
  window.setInterval = ((h: TimerHandler, ms?: number) => { const id = realSetInterval(h, ms); started.push(id); return id; }) as typeof window.setInterval;
});
afterEach(() => { vi.useRealTimers(); started.forEach((id) => window.clearInterval(id)); started = []; window.setInterval = realSetInterval as typeof window.setInterval; vi.unstubAllGlobals(); });




const SHELF = `<ytd-watch-flexy video-id="mAdEuPvid01"><ytd-watch-metadata><div id="title"><h1>Made-up desk tour</h1></div>
  <ytd-merch-shelf-renderer><ytd-merch-shelf-item-renderer><a href="https://www.youtube.com/redirect?q=https%3A%2F%2Fmade-up-store.myshopify.com%2Fproducts%2Fwalnut-riser">
    <div class="product-item-title">Walnut Riser</div><div class="product-item-price">$49.99</div><div class="product-item-description">Made-up Store</div></a></ytd-merch-shelf-item-renderer></ytd-merch-shelf-renderer>
  <div id="description"><ytd-text-inline-expander><span>Lamp I use: <a href="https://www.youtube.com/redirect?q=https%3A%2F%2Famzn.to%2F3MaDeUp">https://amzn.to/3MaDeUp</a></span></ytd-text-inline-expander></div>
</ytd-watch-metadata></ytd-watch-flexy>`;
const MANY = { ok: true, data: { ok: true, libraryName: 'yt viral', linked: true, results: [{ ok: true, productId: 'p-1', created: true }, { ok: true, productId: 'p-2', created: false }] } };
const sentOf = (t: { runtime: any }, type: string) => t.runtime.sendMessage.mock.calls.map((c: any[]) => c[0]).filter((m: any) => m.type === type);

describe('Products (N) on a YouTube video', () => {
  it('shows the products the page shows and saves the ticked ones with the video', async () => {
    document.body.innerHTML = SHELF;
    const t = await start((m) => Promise.resolve(m.type === 'save-products' ? MANY : { ok: true, data: null }));
    const root = t.btn.getRootNode() as ShadowRoot;
    await tick(5);
    const prod = root.querySelector<HTMLButtonElement>('.prodbtn')!;
    expect(prod.hidden).toBe(false);
    expect(prod.textContent).toBe('Products (2)');
    prod.click();
    const rows = root.querySelectorAll('.ppanel .pick');
    expect(Array.from(rows).map((r) => r.querySelector('.pname')!.textContent)).toEqual(['Walnut Riser', 'Lamp I use']);
    expect(rows[0]!.querySelector('.pmeta')!.textContent).toBe('$49.99 · Made-up Store');
    expect(rows[1]!.querySelector('.pmeta')!.textContent).toBe('Amazon · link in the description');
    root.querySelector<HTMLButtonElement>('.ppanel .psave')!.click();
    await tick(5);
    const [sent] = sentOf(t, 'save-products');
    expect(sent.request.products).toEqual([
      { name: 'Walnut Riser', url: 'https://made-up-store.myshopify.com/products/walnut-riser', price_text: '$49.99', price: 49.99, currency: null, shop_name: 'Made-up Store', source: 'youtube_page' },
      { name: 'Lamp I use', url: 'https://amzn.to/3MaDeUp', price_text: null, price: null, currency: null, shop_name: 'Amazon', source: 'youtube_description' },
    ]);
    expect(sent.request.read).toMatchObject({ platform: 'youtube', platform_id: 'mAdEuPvid01' });
    expect(root.querySelector('.ppanel .pres')!.textContent).toBe('Saved 1 product, 1 already in Products in yt viral, linked to this video');
  });

  it('with nothing shown: no button on the page; the popup opens the panel with how to show them and Add product by hand', async () => {
    document.body.innerHTML = '<ytd-watch-flexy video-id="mAdEuPvid01"><h1>Made-up video</h1></ytd-watch-flexy>';
    const one = { ok: true, data: { ok: true, libraryName: 'yt viral', linked: true, results: [{ ok: true, productId: 'p-9', created: true }] } };
    const t = await start((m) => Promise.resolve(m.type === 'save-products' ? one : { ok: true, data: null }));
    const root = t.btn.getRootNode() as ShadowRoot;
    await tick(5);
    expect(root.querySelector<HTMLButtonElement>('.prodbtn')!.hidden).toBe(true);
    // The popup asks what the page shows, then opens the panel there
    let answer: any;
    t.listeners.forEach((l) => l({ type: 'read-products' }, {}, (r) => { answer = r; }));
    expect(answer).toEqual({ ok: true, data: [] });
    t.listeners.forEach((l) => l({ type: 'open-products' }, {}, (r) => { answer = r; }));
    expect(answer).toEqual({ ok: true });
    const panel = root.querySelector('.ppanel')!;
    expect(panel.querySelector('.empty')!.textContent).toBe("No tagged products shown on this page. Open the video's product list and try again.");
    const form = panel.querySelector<HTMLFormElement>('form.hand')!;
    expect(form.hidden).toBe(false);
    expect(form.querySelector('.found')!.textContent).toBe('Found in: https://www.youtube.com/watch?v=mAdEuPvid01');
    const [name, link, price] = Array.from(form.querySelectorAll('input'));
    name!.value = 'Made-up Ring Light'; link!.value = 'shop.example.com/products/made-up-ring-light?utm_source=yt'; price!.value = '$35';
    form.requestSubmit();
    await tick(5);
    const [sent] = sentOf(t, 'save-products');
    expect(sent.request.products).toEqual([{ name: 'Made-up Ring Light', url: 'https://shop.example.com/products/made-up-ring-light', price_text: '$35', price: 35, currency: null, shop_name: null, source: 'by_hand' }]);
    expect(form.querySelector('.pres')!.textContent).toBe('Saved 1 product in yt viral, linked to this video');
    // The page's list opened later: Look again finds it
    document.body.insertAdjacentHTML('beforeend', '<ytd-engagement-panel-section-list-renderer target-id="shopping"><yt-product-list-item-view-model><a href="https://www.etsy.com/listing/1/made-up-mug"><span>Made-up Mug</span><span>$12</span></a></yt-product-list-item-view-model></ytd-engagement-panel-section-list-renderer>');
    Array.from(panel.querySelectorAll<HTMLButtonElement>('.link2')).find((b) => b.textContent === 'Look again')!.click();
    expect(panel.querySelector('strong')!.textContent).toBe('Products (1)');
    expect(panel.querySelector('.pick .pname')!.textContent).toBe('Made-up Mug');
  });
});
