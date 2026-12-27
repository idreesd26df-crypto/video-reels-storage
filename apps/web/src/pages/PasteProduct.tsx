import { useState } from 'react';
import { ClipboardPaste, Plus } from 'lucide-react';
import { pastedProduct, saveProduct } from '../lib/products';
import { Notice, useToast } from '../ui/kit';

/**
 * Paste a product by its link (and name): saved through save_product, so the same link twice is one product, and
 * linked to the video when one is open. Nothing is fetched from the link.
 */
export function PasteProduct({ libraryId, videoId, compact, onSaved }: { libraryId: string; videoId?: string; compact?: boolean; onSaved: () => void }) {
  const toast = useToast();
  const [open, setOpen] = useState(!compact);
  const [url, setUrl] = useState(''); const [name, setName] = useState(''); const [price, setPrice] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const guess = url.trim() ? pastedProduct({ name: '', url }) : null;
  const placeholder = guess && !('error' in guess) ? guess.name : 'Mini blender bottle';
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError('');
    const p = pastedProduct({ name, url, price });
    if ('error' in p) return setError(p.error);
    setBusy(true);
    try {
      const r = await saveProduct(libraryId, p, videoId);
      toast(`${r.created ? 'Product saved' : 'Already in Products'}${videoId ? ' and linked to this video' : ''}`);
      setUrl(''); setName(''); setPrice(''); if (compact) setOpen(false);
      onSaved();
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }
  async function pasteLink() {
    try { const t = (await navigator.clipboard.readText()).trim(); if (t) setUrl(t.split(/\s+/).find((w) => /^https?:\/\//i.test(w)) ?? t); }
    catch { toast('Allow clipboard access, or long-press the box and paste', 'error'); }
  }
  if (!open) return <button type="button" className="link-btn small row" onClick={() => setOpen(true)}><ClipboardPaste size={14} /> Paste a product link</button>;
  return (
    <form className={`paste-product ${compact ? '' : 'card'}`} onSubmit={submit} aria-label="Paste a product">
      {!compact && <h2 className="section-title row"><ClipboardPaste /> Paste a product</h2>}
      <div className="paste-product-row">
        <div className="input-with-btn">
          <input className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Product link (TikTok Shop, Amazon, a shop)" aria-label="Product link" inputMode="url" />
          <button type="button" className="btn btn-ghost btn-sm" onClick={pasteLink}>Paste</button>
        </div>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={placeholder} aria-label="Product name" maxLength={200} />
        <input className="input paste-price" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="Price" aria-label="Price as shown, e.g. $19.99" maxLength={40} />
        <button className="btn btn-primary" disabled={busy || (!url.trim() && !name.trim())}>{busy ? <span className="spinner" /> : <Plus />} Save product</button>
      </div>
      {error && <Notice>{error}</Notice>}
      <p className="faint small">Only what you paste is saved; the link isn't opened. The same link again is the same product.</p>
    </form>
  );
}
