import { useState } from 'react';
import { ClipboardPaste, Plus } from 'lucide-react';
import { findSavedVideo, pastedProduct, saveProduct, splitPasted } from '../lib/products';
import { Notice, useToast } from '../ui/kit';

/**
 * Paste a product by its link (and name): saved through save_product, so the same link twice is one product, and
 * linked to the video when one is open. Nothing is fetched from the link. YouTube and Instagram redirect links are
 * read from their own address; a YouTube, Instagram or TikTok video link goes under "Found in video" and links the
 * product to that saved video (0.8.4).
 */
export function PasteProduct({ libraryId, videoId, compact, onSaved }: { libraryId: string; videoId?: string; compact?: boolean; onSaved: () => void }) {
  const toast = useToast();
  const [open, setOpen] = useState(!compact);
  const [url, setUrl] = useState(''); const [name, setName] = useState(''); const [price, setPrice] = useState('');
  const [videoText, setVideoText] = useState('');
  /** A pasted description with both links: the product link stays here and the video link moves to "Found in video". */
  const takeUrl = (text: string) => {
    const sp = splitPasted(text);
    if (!videoId && sp.productUrl && sp.video) { setUrl(sp.productUrl); setVideoText(sp.video.url); }
    else setUrl(text);
  };
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const guess = url.trim() ? pastedProduct({ name: '', url }) : null;
  const placeholder = guess && !('error' in guess) ? guess.name : 'Mini blender bottle';
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError('');
    const p = pastedProduct({ name, url, price });
    if ('error' in p) return setError(p.error);
    const source = !videoId && videoText.trim() ? splitPasted(videoText).video : null;
    if (!videoId && videoText.trim() && !source) return setError('"Found in video" needs a YouTube, Instagram or TikTok video link (or leave it empty).');
    setBusy(true);
    try {
      let linkTo = videoId;
      let title: string | null = null;
      if (source) {
        const found = await findSavedVideo(libraryId, source);
        if (!found) { setBusy(false); return setError('That video isn\'t in this library yet. Save it on the Save page first, or leave "Found in video" empty.'); }
        linkTo = found.id; title = found.title;
      }
      const r = await saveProduct(libraryId, p, linkTo, 'pasted');
      toast(`${r.created ? 'Product saved' : 'Already in Products'}${videoId ? ' and linked to this video' : linkTo ? ` and linked to ${title ? `“${title.length > 40 ? `${title.slice(0, 39)}…` : title}”` : 'the video'}` : ''}`);
      setUrl(''); setName(''); setPrice(''); setVideoText(''); if (compact) setOpen(false);
      onSaved();
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }
  async function pasteLink() {
    try { const t = (await navigator.clipboard.readText()).trim(); if (t) takeUrl(splitPasted(t).productUrl && splitPasted(t).video ? t : t.split(/\s+/).find((w) => /^https?:\/\//i.test(w)) ?? t); }
    catch { toast('Allow clipboard access, or long-press the box and paste', 'error'); }
  }
  if (!open) return <button type="button" className="link-btn small row" onClick={() => setOpen(true)}><ClipboardPaste size={14} /> Paste a product link</button>;
  return (
    <form className={`paste-product ${compact ? '' : 'card'}`} onSubmit={submit} aria-label="Paste a product">
      {!compact && <h2 className="section-title row"><ClipboardPaste /> Paste a product</h2>}
      <div className="paste-product-row">
        <div className="input-with-btn">
          <input className="input" value={url} onChange={(e) => takeUrl(e.target.value)} placeholder="Product link (TikTok Shop, Amazon, any shop)" aria-label="Product link" inputMode="url" />
          <button type="button" className="btn btn-ghost btn-sm" onClick={pasteLink}>Paste</button>
        </div>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={placeholder} aria-label="Product name" maxLength={200} />
        <input className="input paste-price" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="Price" aria-label="Price as shown, e.g. $19.99" maxLength={40} />
        {!videoId && <input className="input" value={videoText} onChange={(e) => setVideoText(e.target.value)} placeholder="Found in video (optional): YouTube, Instagram or TikTok link" aria-label="Found in video" inputMode="url" />}
        <button className="btn btn-primary" disabled={busy || (!url.trim() && !name.trim())}>{busy ? <span className="spinner" /> : <Plus />} Save product</button>
      </div>
      {error && <Notice>{error}</Notice>}
      <p className="faint small">Only what you paste is saved; no link is opened. The same link again is the same product. A video under "Found in video" must already be in this library.</p>
    </form>
  );
}
