// "Save product" on TikTok pages: the products the page itself shows (a TikTok Shop link on a video, or a product page).
// Plain DOM in the page button's shadow root; every text from the page goes in through textContent, never as HTML.
import type { ProductRead } from '@vl/core';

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
  @media (prefers-color-scheme: dark) { .prodbtn { background: #1c1c24; color: #fdba74; } .ppanel .prow { border-color: #2a2a35; } }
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
