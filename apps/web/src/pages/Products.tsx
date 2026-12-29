import { useMemo, useState } from 'react';
import { ShoppingBag, Plus, ExternalLink, Pencil, Trash2, TrendingUp, Copy, Users, Eye, Film, X } from 'lucide-react';
import { sb } from '../lib/client';
import { useLive, must } from '../lib/data';
import { bestStats, formatCount, type VideoRow } from '../lib/model';
import { productBoard, sortBoard, type BoardSort, type ResearchProduct, type ResearchVideo } from '../lib/research';
import { canEdit, useSession } from '../lib/session';
import { go } from '../lib/router';
import { Empty, Field, Modal, Notice, PlatformBadge, SkeletonRows, Thumb, useDialog, useToast } from '../ui/kit';
import { AddedBy } from '../ui/added-by';
import { PasteProduct } from './PasteProduct';
import { sourceLabel } from '../lib/products';
import { copyText } from './Assist';
import { cleanOffers, priceRange, PRODUCT_STAGES, productResults, profit, type Offer, type ProductStage } from '../lib/shop';
import { loadItems } from '../lib/pipeline';
import { canSee } from '../lib/team';

export { perSale } from '../lib/research';

export function money(n: number | null, cur: string | null) {
  if (n == null) return '—';
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency: (cur || 'USD').toUpperCase() }).format(n); } catch { return `${n} ${cur ?? ''}`.trim(); }
}

type LinkRow = { product_id: string; videos: (Pick<VideoRow, 'id' | 'title' | 'caption' | 'platform' | 'account_id' | 'url' | 'thumbnail_url' | 'video_stats' | 'video_tags' | 'breakdowns'> & { archived_at: string | null; format: 'long' | 'short' }) | null };

/** Product research for TikTok Shop and affiliate products: what each one earns, the videos selling it, momentum and the angle that works. */
export function ProductsPage() {
  const { library, userId } = useSession();
  const lib = library!;
  const edit = canEdit(lib, 'products');
  const toast = useToast();
  const dialog = useDialog();
  const products = useLive(async () => {
    const q = (cols: string) => sb().from('products').select(cols).eq('library_id', lib.id).order('name');
    const COLS = 'id, name, url, price, currency, price_text, commission_pct, shop_name, notes, winning_angle, source_video_id, source, added_by, added_at';
    let first = await q(`${COLS}, cost, shipping, fee_pct, stage, offers`);
    // Before the 0.14 database update there are no costs or stages
    if (first.error && /cost|shipping|fee_pct|stage|offers/.test(first.error.message)) first = await q(COLS);
    // Before the 0.8.4 database update there is no source column, before 0.8 no price_text; the board still loads
    if (first.error && /source/.test(first.error.message)) return must(q('id, name, url, price, currency, price_text, commission_pct, shop_name, notes, winning_angle')) as unknown as Promise<ResearchProduct[]>;
    if (first.error && /price_text/.test(first.error.message)) return must(q('id, name, url, price, currency, commission_pct, shop_name, notes, winning_angle')) as unknown as Promise<ResearchProduct[]>;
    if (first.error) throw new Error(first.error.message);
    return (first.data ?? []) as unknown as ResearchProduct[];
  }, ['products'], lib.id);
  const links = useLive(async () => must(sb().from('video_products')
    .select('product_id, videos(id, title, caption, platform, format, account_id, url, thumbnail_url, archived_at, breakdowns(hook), video_tags(tags(kind, name)), video_stats(views, likes, comments, taken_at))')
    .eq('library_id', lib.id).order('taken_at', { referencedTable: 'videos.video_stats', ascending: false }).limit(3, { referencedTable: 'videos.video_stats' })) as Promise<LinkRow[]>,
    ['video_products', 'video_stats'], lib.id);
  // Views gained in the last 7 days per video; an older database without the v0.6 update just shows no momentum
  const momentum = useLive(async () => {
    const { data, error } = await sb().rpc('video_momentum', { lib: lib.id, window_days: 7 });
    return error ? null : new Map((data as { video_id: string; views: number; gained: number }[]).map((r) => [r.video_id, r]));
  }, [], lib.id);
  const [open, setOpen] = useState<ResearchProduct | 'new' | null>(null);
  const [sort, setSort] = useState<BoardSort>('momentum');
  const [stage, setStage] = useState<ProductStage | ''>('');
  // What the videos made for each product brought in, from the results typed in the Pipeline
  const made = useLive(() => (canSee(lib, 'pipeline') ? loadItems(lib.id) : Promise.resolve([])), ['pipeline_items'], lib.id);
  const results = useMemo(() => productResults(made.data ?? [], products.data ?? []), [made.data, products.data]);
  const staged = products.data?.some((p) => p.stage) ?? false;

  const board = useMemo(() => {
    if (!products.data || !links.data) return null;
    const m = momentum.data;
    const research = links.data.flatMap((l) => {
      const v = l.videos;
      if (!v || v.archived_at) return [];
      const hookTag = v.video_tags.find((t) => t.tags?.kind === 'hook')?.tags?.name ?? null;
      const b = Array.isArray(v.breakdowns) ? v.breakdowns[0] : v.breakdowns;
      const mv = m?.get(v.id);
      const video: ResearchVideo = {
        id: v.id, title: v.title, caption: v.caption, platform: v.platform, format: v.format, account_id: v.account_id, url: v.url, thumbnail_url: v.thumbnail_url,
        hook: b?.hook?.trim() || null, hookTag, views: mv?.views != null ? Number(mv.views) : bestStats(v).views, gained: mv?.gained != null ? Number(mv.gained) : null,
      };
      return [{ product_id: l.product_id, video }];
    });
    return sortBoard(productBoard(products.data, research), sort);
  }, [products.data, links.data, momentum.data, sort]);

  async function remove(p: ResearchProduct, linked: number) {
    if (!(await dialog.confirm({ title: 'Delete this product?', text: `${p.name} will be unlinked from ${linked} video${linked === 1 ? '' : 's'}.`, ok: 'Delete', danger: true }))) return;
    const { error } = await sb().from('products').delete().eq('id', p.id);
    if (error) toast(error.message, 'error'); else { toast(`${p.name} deleted`); void products.reload(); }
  }
  async function move(p: ResearchProduct, to: ProductStage) {
    const { error } = await sb().from('products').update({ stage: to, updated_at: new Date().toISOString() }).eq('id', p.id);
    if (error) toast(error.message, 'error'); else { toast(`${p.name}: ${PRODUCT_STAGES.find((s) => s.id === to)!.label}`); void products.reload(); }
  }
  async function saveAngle(p: ResearchProduct, text: string) {
    const v = text.trim().slice(0, 1000) || null;
    if (v === (p.winning_angle ?? null)) return;
    const { error } = await sb().from('products').update({ winning_angle: v, updated_at: new Date().toISOString() }).eq('id', p.id);
    if (error) toast(error.message, 'error'); else { toast('Winning angle saved'); void products.reload(); }
  }

  return (
    <div className="page">
      <header className="page-head">
        <div><h1>Products</h1><p className="muted">What each product earns you, the videos selling it, which are picking up views, and how your own videos for it did.</p></div>
        <div className="row wrap">
          <select className="select w-auto" value={sort} onChange={(e) => setSort(e.target.value as BoardSort)} aria-label="Sort products">
            <option value="momentum">Momentum (views gained, 7 days)</option><option value="views">Total views</option><option value="earn">Earn per sale</option>
            <option value="videos">Most videos</option><option value="name">Name</option>
          </select>
          {edit && <button className="btn btn-primary" onClick={() => setOpen('new')}><Plus /> Add product</button>}
        </div>
      </header>
      {edit && <PasteProduct libraryId={lib.id} onSaved={() => void products.reload()} />}
      {(products.error || links.error) && <Notice>{products.error || links.error}</Notice>}
      {momentum.data === null && <Notice kind="info">Momentum shows once the v0.6 database update is in.</Notice>}
      {staged && board && board.length > 1 && <div className="row wrap" role="group" aria-label="Product stage">
        <button className="chip chip-toggle" aria-pressed={stage === ''} onClick={() => setStage('')}>All ({board.length})</button>
        {PRODUCT_STAGES.map((s) => <button key={s.id} className="chip chip-toggle" aria-pressed={stage === s.id} onClick={() => setStage(stage === s.id ? '' : s.id)}>{s.label} ({board.filter((r) => r.product.stage === s.id).length})</button>)}
      </div>}
      {!board ? <SkeletonRows rows={4} height={120} /> : board.length === 0 ? (
        <Empty icon={<ShoppingBag />} title="No products yet" action={edit ? <button className="btn btn-primary" onClick={() => setOpen('new')}><Plus /> Add product</button> : undefined}>
          Add a product you might sell, then link it to the videos selling it (open a video, Products). You'll see total views, momentum, the best hook and what each sale pays.
        </Empty>
      ) : (
        <ul className="product-board">
          {board.filter((r) => !stage || r.product.stage === stage).map((r) => { const m = profit(r.product), res = results.get(r.product.id); return (
            <li key={r.product.id} className="card product-card">
              <div className="row-between">
                <div className="stack-xs" style={{ minWidth: 0 }}>
                  <h2 className="ellipsis">{r.product.name}</h2>
                  <span className="faint small">{[r.product.shop_name, r.product.price != null ? (r.product.currency ? money(r.product.price, r.product.currency) : r.product.price_text ?? money(r.product.price, null)) : r.product.price_text ?? null, r.product.commission_pct != null ? `${r.product.commission_pct}% commission` : null].filter(Boolean).join(' · ') || 'No price yet'}</span>
                </div>
                <div className="row-xs">
                  {r.product.url && /^https?:\/\//i.test(r.product.url) && <a className="btn btn-ghost btn-icon btn-sm" href={r.product.url} target="_blank" rel="noreferrer noopener" aria-label={`Open ${r.product.name} page`}><ExternalLink /></a>}
                  {edit && <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setOpen(r.product)} aria-label={`Edit ${r.product.name}`}><Pencil /></button>}
                  {edit && (!lib.areas || r.product.added_by === userId) && <button className="btn btn-ghost btn-icon btn-sm" onClick={() => remove(r.product, r.videos.length)} aria-label={`Delete ${r.product.name}`}><Trash2 /></button>}
                </div>
              </div>
              {r.product.stage && <select className={`select select-sm w-auto stage-${r.product.stage}`} value={r.product.stage} disabled={!edit} onChange={(e) => void move(r.product, e.target.value as ProductStage)} aria-label={`Stage of ${r.product.name}`}>
                {PRODUCT_STAGES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select>}
              <dl className="stats stats-4">
                <div title={m?.own ? 'Price minus cost, shipping and fees, before ads' : 'The commission for one sale'}><dt>{m?.own ? 'Profit' : 'Per sale'}</dt><dd className={`tabular ${m && m.perSale < 0 ? 'danger-text' : ''}`}>{money(r.perSale, r.product.currency)}</dd>{m?.own && <span className="faint small">{Math.round(m.margin * 100)}% of price</span>}</div>
                <div><dt><Film aria-hidden /> Videos</dt><dd className="tabular">{r.videos.length}</dd></div>
                <div><dt><Eye aria-hidden /> Views</dt><dd className="tabular">{formatCount(r.total)}</dd><span className="faint small">avg {formatCount(r.avg)}</span></div>
                <div><dt><TrendingUp aria-hidden /> 7 days</dt><dd className={`tabular ${r.gained ? 'success-text' : ''}`}>{r.gained != null ? `+${formatCount(r.gained)}` : '—'}</dd><span className="faint small"><Users aria-hidden className="inline-icon" /> {r.creators} creator{r.creators === 1 ? '' : 's'}</span></div>
              </dl>
              {m && (m.perSale > 0
                ? <p className="small muted">Ads can cost up to <strong className="tabular">{money(m.perSale, r.product.currency)}</strong> a sale before you lose money{m.breakEven ? <> (break-even ROAS {m.breakEven.toFixed(1)})</> : ''}.</p>
                : <p className="small danger-text">You lose money on every sale at this price.</p>)}
              {res && <div className="best-hook product-result"><span className="label">Your videos</span>
                <p className="small tabular">{[`${res.videos} with results`, res.views ? `${formatCount(res.views)} views` : '', res.spend ? `${money(res.spend, r.product.currency)} spent` : '', res.sales ? `${money(res.sales, r.product.currency)} sales` : '', res.roas != null ? `ROAS ${res.roas.toFixed(1)}` : ''].filter(Boolean).join(' · ')}</p>
                {res.left != null && <p className={`small ${res.left < 0 ? 'danger-text' : 'success-text'}`}><strong className="tabular">{money(res.left, r.product.currency)}</strong> left after {m?.own ? 'costs and ads' : 'ads'}</p>}
                {res.best && res.videos > 1 && <p className="small">Best: “{res.best.title}”{res.best.roas != null ? ` · ROAS ${res.best.roas.toFixed(1)}` : res.best.views != null ? ` · ${formatCount(res.best.views)} views` : ''}</p>}</div>}
              <Offers list={r.product.offers} currency={r.product.currency} price={r.product.price} />
              {r.bestHook && (
                <div className="best-hook">
                  <span className="label">Best hook</span>
                  <p>"{r.bestHook.text}" <span className="faint small">{formatCount(r.bestHook.views)} views</span></p>
                  <button className="btn btn-ghost btn-sm" onClick={async () => toast((await copyText(r.bestHook!.text)) ? 'Hook copied' : 'Copy failed', 'info')}><Copy /> Copy</button>
                </div>
              )}
              <Field label="Winning angle" hint={edit ? 'What makes this product sell: the problem, the moment, the comparison. Saved when you click away.' : undefined}>
                <textarea className="textarea" rows={2} defaultValue={r.product.winning_angle ?? ''} disabled={!edit} maxLength={1000} key={`${r.product.id}:${r.product.winning_angle ?? ''}`}
                  placeholder={edit ? 'e.g. "Replaces a $300 blender for students in dorms"' : 'No angle yet'} onBlur={(e) => void saveAngle(r.product, e.target.value)} />
              </Field>
              {r.videos.length > 0 ? (
                <ul className="product-videos">
                  {r.videos.slice(0, 4).map((v) => (
                    <li key={v.id}>
                      <button className="link-btn product-video" onClick={() => go(`video/${v.id}`)} title={v.title ?? v.caption ?? 'Video'}>
                        <span className="alert-thumb"><Thumb src={v.thumbnail_url ?? null} platform={v.platform as VideoRow['platform']} /></span>
                        <span className="stack-xs grow" style={{ minWidth: 0 }}>
                          <span className="ellipsis small">{v.title ?? v.caption ?? 'Video'}</span>
                          <span className="faint small tabular">{formatCount(v.views)} views{v.gained ? ` · +${formatCount(v.gained)} this week` : ''}</span>
                        </span>
                        <PlatformBadge platform={v.platform as VideoRow['platform']} />
                      </button>
                    </li>
                  ))}
                  {r.videos.length > 4 && <li className="faint small">and {r.videos.length - 4} more (filter the library by this product)</li>}
                </ul>
              ) : <p className="faint small">No videos linked yet. Open a video in the library and link this product.</p>}
              <ProductSource product={r.product} videos={r.videos} />
              {r.product.notes && <p className="muted small prewrap">{r.product.notes}</p>}
              <AddedBy lib={lib.id} by={r.product.added_by} at={r.product.added_at} />
            </li>
          ); })}
        </ul>
      )}
      {open && <ProductForm product={open === 'new' ? null : open} libraryId={lib.id} onClose={() => setOpen(null)} onSaved={() => void products.reload()} />}
    </div>
  );
}

/** Prices elsewhere: suppliers (what it costs) and other shops (what they ask). */
function Offers({ list, currency, price }: { list?: Offer[]; currency: string | null; price: number | null }) {
  if (!list?.length) return null;
  const s = priceRange(list, 'supplier'), c = priceRange(list, 'shop');
  const range = (r: NonNullable<typeof s>) => (r.low === r.high ? money(r.low, currency) : `${money(r.low, currency)} to ${money(r.high, currency)}`);
  return (
    <details className="small"><summary>{[s && `${s.count === 1 ? 'Supplier' : `${s.count} suppliers`} ${range(s)}`, c && `${c.count === 1 ? 'Other shop' : `${c.count} other shops`} ${range(c)}${price != null && Number(price) > c.low ? ' (cheaper than you)' : ''}`].filter(Boolean).join(' · ') || 'Suppliers and shops'}</summary>
      <ul className="offers">{[...list].sort((a, b) => a.kind.localeCompare(b.kind) || (a.price ?? Infinity) - (b.price ?? Infinity)).map((o, i) => <li key={i}><span className="grow">{o.url && /^https?:\/\//i.test(o.url) ? <a href={o.url} target="_blank" rel="noreferrer noopener">{o.name}</a> : o.name} <span className="faint">{o.kind === 'supplier' ? 'supplier' : 'shop'}</span></span><strong className="tabular">{money(o.price, currency)}</strong></li>)}</ul></details>
  );
}

function ProductForm({ product, libraryId, onClose, onSaved }: { product: ResearchProduct | null; libraryId: string; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({
    name: product?.name ?? '', url: product?.url ?? '', price: product?.price?.toString() ?? '', currency: product?.currency ?? 'USD',
    cost: product?.cost?.toString() ?? '', shipping: product?.shipping?.toString() ?? '', fee_pct: product?.fee_pct?.toString() ?? '',
    commission_pct: product?.commission_pct?.toString() ?? '', shop_name: product?.shop_name ?? '', notes: product?.notes ?? '', winning_angle: product?.winning_angle ?? '',
  });
  const [offers, setOffers] = useState((product?.offers ?? []).map((o) => ({ kind: o.kind, name: o.name, price: o.price?.toString() ?? '', url: o.url ?? '' })));
  const setOffer = (i: number, v: Partial<(typeof offers)[number]>) => setOffers(offers.map((o, k) => (k === i ? { ...o, ...v } : o)));
  const [saving, setSaving] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const urlBad = f.url.trim() !== '' && !/^https?:\/\//i.test(f.url.trim());
  const currencyBad = f.currency.trim() !== '' && !/^[a-z]{3}$/i.test(f.currency.trim());
  const pctBad = f.commission_pct.trim() !== '' && !(Number(f.commission_pct) >= 0 && Number(f.commission_pct) <= 100);
  const num = (s: string) => (s.trim() === '' ? null : Number(s));
  const feeBad = f.fee_pct.trim() !== '' && !(Number(f.fee_pct) >= 0 && Number(f.fee_pct) <= 100);
  const offerBad = offers.some((o) => (o.price.trim() !== '' && !(Number(o.price) >= 0)) || (o.url.trim() !== '' && !/^https?:\/\//i.test(o.url.trim())));
  const m = profit({ price: num(f.price), commission_pct: num(f.commission_pct), cost: num(f.cost), shipping: num(f.shipping), fee_pct: num(f.fee_pct) });
  const badNum = feeBad || offerBad || [f.cost, f.shipping, f.price, f.commission_pct].some((s) => s.trim() !== '' && !(Number(s) >= 0)) || pctBad || currencyBad;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    const row = { library_id: libraryId, name: f.name.trim().slice(0, 120), url: f.url.trim() || null, price: num(f.price), currency: f.currency.trim().toUpperCase().slice(0, 3) || null,
      commission_pct: num(f.commission_pct), shop_name: f.shop_name.trim() || null, notes: f.notes.trim().slice(0, 2000) || null,
      ...(product?.stage || f.cost || f.shipping || f.fee_pct || offers.length ? { cost: num(f.cost), shipping: num(f.shipping), fee_pct: num(f.fee_pct), offers: cleanOffers(offers) } : {}),
      winning_angle: f.winning_angle.trim().slice(0, 1000) || null, updated_at: new Date().toISOString() };
    const { error } = product ? await sb().from('products').update(row).eq('id', product.id) : await sb().from('products').insert(row);
    setSaving(false);
    if (error) toast(error.message, 'error'); else { toast('Saved'); onSaved(); onClose(); }
  }

  return (
    <Modal title={product ? 'Edit product' : 'Add product'} onClose={onClose}>
      <form className="stack" onSubmit={save}>
        <Field label="Name"><input className="input" value={f.name} onChange={set('name')} required maxLength={120} autoFocus placeholder="Mini blender bottle" /></Field>
        <Field label="Product link" hint={urlBad ? 'Start the link with https://' : 'Optional'}><input className="input" value={f.url} onChange={set('url')} placeholder="https://" /></Field>
        <div className="grid-3">
          <Field label="Price"><input className="input" type="number" min="0" step="0.01" value={f.price} onChange={set('price')} /></Field>
          <Field label="Currency" hint={currencyBad ? 'Three letters, like USD' : undefined}><input className="input" value={f.currency} onChange={set('currency')} maxLength={3} /></Field>
          <Field label="Commission %" hint={pctBad ? '0 to 100' : 'As an affiliate'}><input className="input" type="number" min="0" max="100" step="0.1" value={f.commission_pct} onChange={set('commission_pct')} /></Field>
        </div>
        <div className="grid-3">
          <Field label="Your cost" hint="If you sell it yourself"><input className="input" type="number" min="0" step="0.01" value={f.cost} onChange={set('cost')} /></Field>
          <Field label="Shipping"><input className="input" type="number" min="0" step="0.01" value={f.shipping} onChange={set('shipping')} /></Field>
          <Field label="Fees %" hint={feeBad ? '0 to 100' : 'Shop, payment, creators'}><input className="input" type="number" min="0" max="100" step="0.1" value={f.fee_pct} onChange={set('fee_pct')} /></Field>
        </div>
        {m && <p className={`small ${m.perSale < 0 ? 'danger-text' : 'muted'}`} role="status">{m.own ? 'Profit' : 'Commission'} for one sale before ads: <strong className="tabular">{money(m.perSale, currencyBad ? null : f.currency)}</strong>{m.own && f.commission_pct.trim() ? '. With your own cost filled in, the affiliate commission is left out.' : ''}</p>}
        <fieldset className="stack-sm offers-edit"><legend className="label">Suppliers and other shops</legend>
          {offers.map((o, i) => (
            <div key={i} className="offer-row">
              <select className="select" value={o.kind} onChange={(e) => setOffer(i, { kind: e.target.value as Offer['kind'] })} aria-label={`Kind ${i + 1}`}><option value="supplier">Supplier</option><option value="shop">Other shop</option></select>
              <input className="input" value={o.name} onChange={(e) => setOffer(i, { name: e.target.value })} maxLength={80} placeholder="Name" aria-label={`Name ${i + 1}`} />
              <input className="input" type="number" min="0" step="0.01" value={o.price} onChange={(e) => setOffer(i, { price: e.target.value })} placeholder="Price" aria-label={`Price ${i + 1}`} />
              <input className="input" value={o.url} onChange={(e) => setOffer(i, { url: e.target.value })} placeholder="https://" aria-label={`Link ${i + 1}`} />
              <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => setOffers(offers.filter((_, k) => k !== i))} aria-label={`Remove row ${i + 1}`}><X /></button>
            </div>))}
          {offerBad && <p className="small danger-text">Prices are numbers, and links start with https://</p>}
          {offers.length < 20 && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setOffers([...offers, { kind: 'supplier', name: '', price: '', url: '' }])}><Plus /> Add a price</button>}
        </fieldset>
        <Field label="Shop" hint="Optional"><input className="input" value={f.shop_name} onChange={set('shop_name')} maxLength={80} /></Field>
        <Field label="Winning angle" hint="Optional. Used by Make my version and Creator brief."><textarea className="textarea" rows={2} value={f.winning_angle} onChange={set('winning_angle')} maxLength={1000} /></Field>
        <Field label="Notes" hint="Optional"><textarea className="textarea" rows={3} value={f.notes} onChange={set('notes')} maxLength={2000} /></Field>
        <div className="row-end"><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={!f.name.trim() || urlBad || badNum || saving}>{saving ? 'Saving…' : 'Save'}</button></div>
      </form>
    </Modal>
  );
}


/** Where a product was first found (0.8.4): the video, opened in the library, and how it was read. */
export function ProductSource({ product, videos }: { product: ResearchProduct; videos: ResearchVideo[] }) {
  const how = sourceLabel(product.source);
  if (!product.source_video_id && !how) return null;
  const v = product.source_video_id ? videos.find((x) => x.id === product.source_video_id) : undefined;
  if (!product.source_video_id) return <p className="faint small product-source">{how}</p>;
  return (
    <p className="faint small product-source">
      Found in{' '}
      {v ? <button type="button" className="link-btn small" onClick={() => go(`video/${v.id}`)}>{v.title ?? v.caption?.slice(0, 60) ?? 'a saved video'}</button> : 'a saved video'}
      {how ? ` · ${how}` : ''}
    </p>
  );
}
