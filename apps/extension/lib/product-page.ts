// "Save product" / "Products (N)": the products the page itself shows (a TikTok Shop link on a video or a product
// page; YouTube's product list and shop links in its description; Instagram's product tags once their list is open).
// Plain DOM in the page button's shadow root; every text from the page goes in through textContent, never as HTML.
import { cleanProductUrl, parsePrice, productNameFromUrl, type ProductRead } from '@vl/core';
import type { ProductInput, ProductsOutcome } from './messages';

export const PRODUCT_CSS = `
  .prodbtn { all: initial; box-sizing: border-box; position: fixed; right: 20px; bottom: 144px; z-index: 2147483647; display: inline-flex; align-items: center; gap: 6px;
    height: 32px; padding: 0 12px; max-width: 320px; font: 600 12px/1 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #9a3412; background: #fff;
    border-radius: 999px; cursor: pointer; box-shadow: 0 6px 18px rgba(0,0,0,.18), inset 0 0 0 1.5px #fdba74; }
  .prodbtn span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .prodbtn:hover { background: #fff7ed; }
  .prodbtn:focus-visible, .ppanel button:focus-visible { outline: 3px solid #fdba74; outline-offset: 2px; }
  .ppanel .prow { display: grid; grid-template-columns: 1fr auto; gap: 4px 8px; align-items: center; padding: 8px 0; border-top: 1px solid #eee; }
  .ppanel .prow:first-of-type { border-top: 0; }
  .ppanel .pname { font-weight: 600; overflow-wrap: anywhere; }
  .ppanel .pprice { color: #6b6b80; font-size: 12px; }
  .ppanel .psave { all: unset; cursor: pointer; padding: 6px 12px; border-radius: 999px; background: #ea580c; color: #fff; font-weight: 700; font-size: 12px; text-align: center; }
  .ppanel .psave[disabled] { opacity: .6; cursor: progress; }
  .ppanel .pres { grid-column: 1 / -1; font-size: 12px; color: #15803d; }
  .ppanel .pres.err { color: #c42b2b; }
  .ppanel .fine { color: #8a8a9c; font-size: 11px; margin-top: 6px; }
  .ppanel .pick { display: grid; grid-template-columns: auto 1fr; gap: 2px 8px; align-items: start; padding: 8px 0; border-top: 1px solid #eee; cursor: pointer; }
  .ppanel .pick:first-of-type { border-top: 0; }
  .ppanel .pick input { width: 16px; height: 16px; margin: 2px 0 0; accent-color: #ea580c; }
  .ppanel .pmeta { color: #6b6b80; font-size: 12px; overflow-wrap: anywhere; }
  .ppanel .ptag { display: inline-block; margin-left: 4px; padding: 0 6px; border-radius: 999px; background: #fff7ed; color: #9a3412; font-size: 11px; }
  .ppanel .empty { color: #444; margin: 4px 0 8px; }
  .ppanel .row2 { display: flex; gap: 8px; align-items: center; justify-content: space-between; margin-top: 10px; flex-wrap: wrap; }
  .ppanel .hand { margin-top: 10px; padding-top: 8px; border-top: 1px dashed #ddd; display: grid; gap: 6px; }
  .ppanel .hand input { width: 100%; border: 1px solid #d9d9e3; border-radius: 8px; padding: 6px 8px; background: #fff; color: #1c1c28; }
  .ppanel .found { font-size: 11px; color: #6b6b80; overflow-wrap: anywhere; }
  .ppanel .link2 { all: unset; cursor: pointer; color: #c2410c; font-weight: 600; font-size: 12px; }
  @media (prefers-color-scheme: dark) { .prodbtn { background: #1c1c24; color: #fdba74; } .prodbtn:hover { background: #33231a; } .ppanel .prow, .ppanel .pick { border-color: #2a2a35; }
    .ppanel .empty { color: #ccc; } .ppanel .hand input { background: #14141a; color: #ececf1; border-color: #3a3a48; } .ppanel .ptag { background: #3b2412; color: #fdba74; } }
`;

const BAG = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/></svg>';
export const BAG_ICON = BAG;

/** The words on the "Save product" button: the one product's name, or how many there are. */
export function productButtonLabel(list: Pick<ProductRead, 'name'>[]): string {
  if (!list.length) return '';
  if (list.length > 1) return `Save a product (${list.length} on this video)`;
  const n = list[0]!.name;
  return `Save product: ${n.length > 28 ? `${n.slice(0, 27).trimEnd()}…` : n}`;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

/**
 * A small panel listing the products the page shows, each with Save. `save` answers a line to show (null text means
 * nothing to add) and whether it worked. Esc or ✕ closes it.
 */
export function openProductPanel(root: ShadowRoot, products: ProductRead[], save: (p: ProductRead) => Promise<{ ok: boolean; text: string }>, onVideo: boolean): HTMLElement {
  root.querySelector('.panel')?.remove();
  const panel = el('div', 'panel ppanel');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Save a product');
  const head = el('div', 'head');
  head.append(el('strong', undefined, products.length > 1 ? 'Products on this video' : 'Save this product'));
  const x = el('button', 'x', '✕');
  x.type = 'button'; x.setAttribute('aria-label', 'Close');
  x.addEventListener('click', () => panel.remove());
  head.append(x);
  panel.append(head);
  for (const p of products) {
    const row = el('div', 'prow');
    const info = el('div');
    info.append(el('div', 'pname', p.name));
    if (p.price) info.append(el('div', 'pprice', p.price.text));
    const btn = el('button', 'psave', 'Save');
    btn.type = 'button';
    const res = el('div', 'pres');
    res.setAttribute('aria-live', 'polite');
    btn.addEventListener('click', async () => {
      btn.disabled = true; btn.textContent = 'Saving…'; res.textContent = ''; res.classList.remove('err');
      const r = await save(p);
      btn.disabled = false; btn.textContent = r.ok ? 'Saved' : 'Retry';
      res.textContent = r.text; res.classList.toggle('err', !r.ok);
    });
    row.append(info, btn, res);
    panel.append(row);
  }
  panel.append(el('div', 'fine', onVideo ? 'Saved to Products and linked to this video (the video is saved too if it isn\'t yet). Only what this page shows is read.' : 'Saved to Products. Only what this page shows is read.'));
  panel.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') panel.remove(); });
  root.append(panel);
  (panel.querySelector('.psave') as HTMLButtonElement | null)?.focus();
  return panel;
}

/** One line for the result of a product save. */
export function productResultText(r: { ok: true; created: boolean; linked: boolean; libraryName: string; note?: string } | { ok: false; error: string }): string {
  if (!r.ok) return `Couldn't save: ${r.error}`;
  const what = r.created ? `Saved to Products in ${r.libraryName}` : `Already in Products in ${r.libraryName}`;
  return `${what}${r.linked ? ', linked to this video' : ''}${r.note ? `. ${r.note}` : ''}`;
}

/* ---------------- 0.8.4: "Products (N)" on YouTube and Instagram (and TikTok videos with several) ---------------- */

/** The words when nothing is found on the page. */
export const NO_PRODUCTS = 'No tagged products shown on this page. Open the video\'s product list and try again.';

/** "Products (3)" for the page button and the popup. */
export function productsButtonLabel(list: unknown[]): string {
  return `Products (${list.length})`;
}

/** What save_product gets for a product read from the page. */
export function productInput(p: ProductRead): ProductInput & { source?: ProductRead['source'] } {
  return { name: p.name, url: p.url || null, price_text: p.price?.text ?? null, price: p.price?.price ?? null, currency: p.price?.currency ?? null,
    shop_name: p.merchant ?? null, source: p.source };
}

/** One line under a product: price · shop, and where it was read when that isn't the product list itself. */
export function productMeta(p: ProductRead): string {
  return [p.price?.text, p.merchant, p.source === 'youtube_description' ? 'link in the description' : null].filter(Boolean).join(' · ');
}

/**
 * A product typed by hand: a name (typed, else the link's words), an optional link (cleaned) and price as written.
 * Answers an error line when it can't be saved.
 */
export function byHandProduct(input: { name: string; url: string; price: string }): (ProductInput & { source: 'by_hand' }) | { error: string } {
  const rawUrl = input.url.trim();
  const url = rawUrl ? cleanProductUrl(/^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`) : null;
  if (rawUrl && !url) return { error: 'The product link should start with https://' };
  const name = (input.name.replace(/\s+/g, ' ').trim() || (url ? productNameFromUrl(url) : null) || '').slice(0, 200);
  if (!name) return { error: url ? 'Type the product\'s name (the link has no words to use)' : 'Type the product\'s name' };
  const priceRaw = input.price.trim();
  const price = priceRaw ? parsePrice(priceRaw) ?? (/^\d+([.,]\d{1,2})?$/.test(priceRaw) ? { price: Number(priceRaw.replace(',', '.')), currency: null, text: priceRaw } : null) : null;
  if (priceRaw && !price) return { error: 'The price should look like $19.99 or 19.99' };
  return { name, url, price_text: price?.text ?? null, price: price?.price ?? null, currency: price?.currency ?? null, shop_name: null, source: 'by_hand' };
}

/** One line for saving several products at once. */
export function productsResultText(r: ProductsOutcome): { ok: boolean; text: string } {
  if (!r.ok) return { ok: false, text: `Couldn't save: ${r.error}` };
  const made = r.results.filter((x) => x.ok && x.created).length;
  const had = r.results.filter((x) => x.ok && !x.created).length;
  const failed = r.results.filter((x): x is { ok: false; error: string } => !x.ok);
  const parts: string[] = [];
  if (made) parts.push(`Saved ${made} product${made === 1 ? '' : 's'}`);
  if (had) parts.push(`${had} already in Products`);
  if (failed.length) parts.push(`${failed.length} couldn't be saved (${failed[0]!.error})`);
  const where = made || had ? ` in ${r.libraryName}${r.linked ? ', linked to this video' : ''}` : '';
  return { ok: failed.length === 0, text: `${parts.join(', ')}${where}${r.note ? `. ${r.note}` : ''}` };
}

export interface PickPanelDeps {
  /** Saves the ticked products (or one typed by hand) and links them to the video on the page. */
  save(products: (ProductInput & { source?: ProductRead['source'] })[]): Promise<ProductsOutcome>;
  /** Reads the page again (after the person opened its product list). */
  rescan(): ProductRead[];
  /** The video's own link, shown in the by-hand form ("Found in"). */
  videoUrl: string;
}

/**
 * The "Products (N)" panel: every product the page shows with a tick (all ticked), Save N, and "Add product by hand"
 * with the video's link filled in. With nothing found it says how to show the product list, with Look again.
 */
export function openPickPanel(root: ShadowRoot, products: ProductRead[], deps: PickPanelDeps): HTMLElement {
  root.querySelector('.panel')?.remove();
  const panel = el('div', 'panel ppanel');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Products on this video');
  const head = el('div', 'head');
  const title = el('strong', undefined, productsButtonLabel(products));
  const x = el('button', 'x', '✕');
  x.type = 'button'; x.setAttribute('aria-label', 'Close');
  x.addEventListener('click', () => panel.remove());
  head.append(title, x);
  const list = el('div');
  const res = el('div', 'pres');
  res.setAttribute('aria-live', 'polite');
  const saveBtn = el('button', 'psave');
  saveBtn.type = 'button';
  const again = el('button', 'link2', 'Look again');
  again.type = 'button';
  const handToggle = el('button', 'link2', 'Add product by hand');
  handToggle.type = 'button';
  let current = products;

  const ticked = () => Array.from(list.querySelectorAll<HTMLInputElement>('input[type=checkbox]')).map((c, i) => (c.checked ? current[i] : null)).filter((p): p is ProductRead => !!p);
  const syncSave = () => { const n = ticked().length; saveBtn.textContent = n ? `Save ${n} product${n === 1 ? '' : 's'}` : 'Tick a product'; saveBtn.disabled = n === 0; };
  const render = () => {
    title.textContent = productsButtonLabel(current);
    list.replaceChildren();
    if (!current.length) {
      list.append(el('p', 'empty', NO_PRODUCTS));
      saveBtn.hidden = true;
      return;
    }
    saveBtn.hidden = false;
    for (const p of current) {
      const row = el('label', 'pick');
      const box = el('input'); box.type = 'checkbox'; box.checked = true;
      box.addEventListener('change', syncSave);
      const info = el('div');
      const name = el('div', 'pname', p.name);
      info.append(name);
      const meta = productMeta(p);
      if (meta) info.append(el('div', 'pmeta', meta));
      row.append(box, info);
      list.append(row);
    }
    syncSave();
  };
  saveBtn.addEventListener('click', async () => {
    const picked = ticked();
    if (!picked.length) return;
    saveBtn.disabled = true; saveBtn.textContent = 'Saving…'; res.textContent = ''; res.classList.remove('err');
    const r = productsResultText(await deps.save(picked.map(productInput)));
    res.textContent = r.text; res.classList.toggle('err', !r.ok);
    syncSave();
  });
  again.addEventListener('click', () => { current = deps.rescan(); render(); res.textContent = current.length ? '' : 'Still none shown. Open the product list on the page (View products, the shopping bag), then Look again.'; });

  // Add product by hand: name, link, price; the video's link is filled in
  const hand = el('form', 'hand');
  hand.hidden = true;
  const nameIn = el('input'); nameIn.placeholder = 'Product name'; nameIn.maxLength = 200; nameIn.setAttribute('aria-label', 'Product name');
  const urlIn = el('input'); urlIn.placeholder = 'Product link (optional)'; urlIn.inputMode = 'url'; urlIn.setAttribute('aria-label', 'Product link');
  const priceIn = el('input'); priceIn.placeholder = 'Price (optional)'; priceIn.maxLength = 40; priceIn.setAttribute('aria-label', 'Price as shown');
  const found = el('div', 'found', `Found in: ${deps.videoUrl}`);
  const handSave = el('button', 'psave', 'Save product'); handSave.type = 'submit';
  const handRes = el('div', 'pres'); handRes.setAttribute('aria-live', 'polite');
  hand.append(nameIn, urlIn, priceIn, found, handSave, handRes);
  hand.addEventListener('submit', async (e) => {
    e.preventDefault();
    const p = byHandProduct({ name: nameIn.value, url: urlIn.value, price: priceIn.value });
    handRes.classList.remove('err');
    if ('error' in p) { handRes.textContent = p.error; handRes.classList.add('err'); return; }
    handSave.disabled = true; handSave.textContent = 'Saving…';
    const r = productsResultText(await deps.save([p]));
    handSave.disabled = false; handSave.textContent = 'Save product';
    handRes.textContent = r.text; handRes.classList.toggle('err', !r.ok);
    if (r.ok) { nameIn.value = ''; urlIn.value = ''; priceIn.value = ''; }
  });
  handToggle.addEventListener('click', () => { hand.hidden = !hand.hidden; if (!hand.hidden) nameIn.focus(); });

  const foot = el('div', 'row2');
  foot.append(saveBtn, again, handToggle);
  panel.append(head, list, foot, res, hand,
    el('div', 'fine', 'Saved to Products and linked to this video (the video is saved too if it isn\'t yet). Only what this page shows is read; no link is opened.'));
  panel.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') panel.remove(); });
  render();
  if (!current.length) hand.hidden = false;
  root.append(panel);
  ((current.length ? saveBtn : nameIn) as HTMLElement).focus({ preventScroll: true });
  return panel;
}
