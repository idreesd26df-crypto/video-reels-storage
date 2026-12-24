import { useState } from 'react';
import { ShoppingBag, Plus, ExternalLink, Pencil, Trash2 } from 'lucide-react';
import { sb } from '../lib/client';
import { useLive, must } from '../lib/data';
import { canEdit, useSession } from '../lib/session';
import { Empty, Field, Modal, Notice, useToast } from '../ui/kit';

interface Product {
  id: string; name: string; url: string | null; price: number | null; currency: string | null; commission_pct: number | null; shop_name: string | null; notes: string | null;
  video_products: { count: number }[];
}

export function money(n: number | null, cur: string | null) {
  if (n == null) return '—';
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: (cur || 'USD').toUpperCase() }).format(n); } catch { return `${n} ${cur ?? ''}`.trim(); }
}
export function perSale(p: Pick<Product, 'price' | 'commission_pct'>): number | null {
  return p.price != null && p.commission_pct != null ? Math.round(p.price * p.commission_pct) / 100 : null;
}

export function ProductsPage() {
  const { library } = useSession();
  const lib = library!;
  const edit = canEdit(lib);
  const toast = useToast();
  const list = useLive(async () => must(sb().from('products').select('id, name, url, price, currency, commission_pct, shop_name, notes, video_products(count)')
    .eq('library_id', lib.id).order('name')) as Promise<Product[]>, ['products', 'video_products'], lib.id);
  const [open, setOpen] = useState<Product | 'new' | null>(null);

  async function remove(p: Product) {
    if (!confirm(`Delete ${p.name}? It will be unlinked from ${p.video_products[0]?.count ?? 0} videos.`)) return;
    const { error } = await sb().from('products').delete().eq('id', p.id);
    if (error) toast(error.message, 'error'); else void list.reload();
  }

  return (
    <div className="page">
      <header className="page-head">
        <div><h1>Products</h1><p className="muted">TikTok Shop and affiliate products you are watching, with what each sale pays you.</p></div>
        {edit && <button className="btn btn-primary" onClick={() => setOpen('new')}><Plus /> Add product</button>}
      </header>
      {list.error && <Notice>{list.error}</Notice>}
      {list.data?.length === 0 ? (
        <Empty icon={<ShoppingBag />} title="No products yet">Add a product, then link it to the videos that sell it. You can filter the library by product.</Empty>
      ) : (
        <div className="card table-card">
          <table className="table">
            <thead><tr><th>Product</th><th className="num">Price</th><th className="num">Commission</th><th className="num">You earn per sale</th><th className="num">Videos</th><th /></tr></thead>
            <tbody>
              {list.data?.map((p) => (
                <tr key={p.id}>
                  <td><strong>{p.name}</strong>{p.shop_name && <div className="faint small">{p.shop_name}</div>}{p.notes && <div className="muted small ellipsis" style={{ maxWidth: 320 }}>{p.notes}</div>}</td>
                  <td className="num tabular">{money(p.price, p.currency)}</td>
                  <td className="num tabular">{p.commission_pct != null ? `${p.commission_pct}%` : '—'}</td>
                  <td className="num tabular"><strong>{money(perSale(p), p.currency)}</strong></td>
                  <td className="num tabular">{p.video_products[0]?.count ?? 0}</td>
                  <td className="actions">
                    {p.url && <a className="btn btn-ghost btn-icon btn-sm" href={p.url} target="_blank" rel="noreferrer noopener" aria-label="Open product page"><ExternalLink /></a>}
                    {edit && <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setOpen(p)} aria-label={`Edit ${p.name}`}><Pencil /></button>}
                    {edit && <button className="btn btn-ghost btn-icon btn-sm" onClick={() => remove(p)} aria-label={`Delete ${p.name}`}><Trash2 /></button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {open && <ProductForm product={open === 'new' ? null : open} libraryId={lib.id} onClose={() => setOpen(null)} onSaved={() => void list.reload()} />}
    </div>
  );
}

function ProductForm({ product, libraryId, onClose, onSaved }: { product: Product | null; libraryId: string; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({
    name: product?.name ?? '', url: product?.url ?? '', price: product?.price?.toString() ?? '', currency: product?.currency ?? 'USD',
    commission_pct: product?.commission_pct?.toString() ?? '', shop_name: product?.shop_name ?? '', notes: product?.notes ?? '',
  });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const urlBad = f.url.trim() !== '' && !/^https?:\/\//i.test(f.url.trim());
  const num = (s: string) => (s.trim() === '' ? null : Number(s));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const row = { library_id: libraryId, name: f.name.trim().slice(0, 120), url: f.url.trim() || null, price: num(f.price), currency: f.currency.trim().toUpperCase().slice(0, 3) || null,
      commission_pct: num(f.commission_pct), shop_name: f.shop_name.trim() || null, notes: f.notes.trim().slice(0, 2000) || null, updated_at: new Date().toISOString() };
    const { error } = product ? await sb().from('products').update(row).eq('id', product.id) : await sb().from('products').insert(row);
    if (error) toast(error.message, 'error'); else { toast('Saved'); onSaved(); onClose(); }
  }

  return (
    <Modal title={product ? 'Edit product' : 'Add product'} onClose={onClose}>
      <form className="stack" onSubmit={save}>
        <Field label="Name"><input className="input" value={f.name} onChange={set('name')} required maxLength={120} autoFocus placeholder="Mini blender bottle" /></Field>
        <Field label="Product link" hint={urlBad ? 'Start the link with https://' : 'Optional'}><input className="input" value={f.url} onChange={set('url')} placeholder="https://" /></Field>
        <div className="grid-3">
          <Field label="Price"><input className="input" type="number" min="0" step="0.01" value={f.price} onChange={set('price')} /></Field>
          <Field label="Currency"><input className="input" value={f.currency} onChange={set('currency')} maxLength={3} /></Field>
          <Field label="Commission %"><input className="input" type="number" min="0" max="100" step="0.1" value={f.commission_pct} onChange={set('commission_pct')} /></Field>
        </div>
        <Field label="Shop" hint="Optional"><input className="input" value={f.shop_name} onChange={set('shop_name')} maxLength={80} /></Field>
        <Field label="Notes" hint="Optional"><textarea className="textarea" rows={3} value={f.notes} onChange={set('notes')} maxLength={2000} /></Field>
        <div className="row-end"><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={!f.name.trim() || urlBad}>Save</button></div>
      </form>
    </Modal>
  );
}
