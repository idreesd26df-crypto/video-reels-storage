import { useEffect, useState } from 'react';
import { ShoppingBag, RefreshCw, Plus } from 'lucide-react';
import { orFallback, type ProductRead, type ReadResult } from '@vl/core';
import type { ProductsOutcome, ProductsSaveRequest } from '../../lib/messages';
import { byHandProduct, NO_PRODUCTS, productInput, productMeta, productsButtonLabel, productsResultText } from '../../lib/product-page';
import { ask } from './api';
import { Notice } from './ui';

/** Asks the page script what products the page shows now (an older page script that doesn't know the question: none). */
async function readProducts(tabId: number | undefined): Promise<ProductRead[]> {
  if (tabId == null) return [];
  const res = await orFallback(Promise.resolve(chrome.tabs.sendMessage(tabId, { type: 'read-products' })).catch(() => null), 2500, null) as { ok?: boolean; data?: unknown } | null;
  return res?.ok && Array.isArray(res.data) ? (res.data as ProductRead[]) : [];
}

/**
 * "Products (N)" in the popup, under the video: the products the page shows (YouTube's product list and shop links in
 * its description, Instagram's tags once their list is open, TikTok Shop links), each with a tick, saved to Products
 * and linked to the video. With none shown: how to show them, Look again, and Add product by hand.
 */
export function ProductsCard({ tabId, read, libraryId, viewer }: { tabId: number | undefined; read: ReadResult; libraryId: string; viewer: boolean }) {
  const [list, setList] = useState<ProductRead[] | null>(null);
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [hand, setHand] = useState(false);
  const [f, setF] = useState({ name: '', url: '', price: '' });
  const [handResult, setHandResult] = useState<{ ok: boolean; text: string } | null>(null);
  const look = () => readProducts(tabId).then((l) => { setList(l); setPicked(new Set(l.map((p) => p.id))); });
  useEffect(() => { void look(); }, [tabId, read.platform_id]);

  const save = async (inputs: ProductsSaveRequest['products']) => {
    let out: ProductsOutcome;
    try { out = await ask<ProductsOutcome>({ type: 'save-products', request: { products: inputs, read, library_id: libraryId || undefined } }); }
    catch (e) { out = { ok: false, error: (e as Error).message }; }
    return productsResultText(out);
  };

  if (list === null) return null;
  const n = list.length;
  return (
    <section className="products-card stack-sm" aria-label="Products on this video">
      <button type="button" className="btn btn-secondary btn-sm products-toggle" aria-expanded={open} onClick={() => { setOpen(!open); if (!n) setHand(true); }}>
        <ShoppingBag aria-hidden /> {productsButtonLabel(list)}
      </button>
      {open && (
        <div className="stack-sm">
          {n === 0 ? (
            <>
              <p className="small muted">{NO_PRODUCTS}</p>
              <button type="button" className="link-btn small row" onClick={() => void look()}><RefreshCw size={13} aria-hidden /> Look again</button>
            </>
          ) : (
            <>
              <ul className="plist">
                {list.map((p) => (
                  <li key={p.id}>
                    <label className="check small">
                      <input type="checkbox" checked={picked.has(p.id)} onChange={(e) => { const s = new Set(picked); if (e.target.checked) s.add(p.id); else s.delete(p.id); setPicked(s); }} />
                      <span className="stack-xs" style={{ minWidth: 0 }}><strong className="ellipsis" title={p.name}>{p.name}</strong>{productMeta(p) && <span className="faint">{productMeta(p)}</span>}</span>
                    </label>
                  </li>
                ))}
              </ul>
              <button type="button" className="btn btn-primary btn-sm" disabled={busy || viewer || picked.size === 0} onClick={async () => {
                setBusy(true); setResult(null);
                setResult(await save(list.filter((p) => picked.has(p.id)).map(productInput)));
                setBusy(false);
              }}>{busy ? <span className="spinner" /> : null} {picked.size ? `Save ${picked.size} product${picked.size === 1 ? '' : 's'}` : 'Tick a product'}</button>
              {result && <Notice kind={result.ok ? 'success' : 'error'}>{result.text}</Notice>}
            </>
          )}
          {!hand && <button type="button" className="link-btn small row" onClick={() => setHand(true)}><Plus size={13} aria-hidden /> Add product by hand</button>}
          {hand && (
            <form className="stack-sm" aria-label="Add product by hand" onSubmit={async (e) => {
              e.preventDefault(); setHandResult(null);
              const p = byHandProduct(f);
              if ('error' in p) { setHandResult({ ok: false, text: p.error }); return; }
              setBusy(true);
              const r = await save([p]);
              setHandResult(r); setBusy(false);
              if (r.ok) setF({ name: '', url: '', price: '' });
            }}>
              <input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Product name" aria-label="Product name" maxLength={200} />
              <input className="input" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="Product link (optional)" aria-label="Product link" inputMode="url" />
              <input className="input" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} placeholder="Price (optional)" aria-label="Price as shown" maxLength={40} />
              <label className="field"><span className="label">Found in</span><input className="input" value={read.url} readOnly aria-label="Video the product is in" /></label>
              <button className="btn btn-secondary btn-sm" type="submit" disabled={busy || viewer}>Save product</button>
              {handResult && <Notice kind={handResult.ok ? 'success' : 'error'}>{handResult.text}</Notice>}
            </form>
          )}
          <p className="faint small">Saved to Products, linked to this video. Only what the page shows is read; no link is opened.</p>
        </div>
      )}
    </section>
  );
}
