// 0.14.0 What a product earns: profit per sale for your own shop (or the commission as an affiliate), the most an ad may
// cost, and how the videos made for it did. Calculated only from numbers someone typed in.
import type { PipelineItem } from './pipeline';
import { roas } from './work';

export type ProductStage = 'idea' | 'testing' | 'winner' | 'stopped';
export const PRODUCT_STAGES: { id: ProductStage; label: string }[] = [{ id: 'idea', label: 'Idea' }, { id: 'testing', label: 'Testing' }, { id: 'winner', label: 'Winner' }, { id: 'stopped', label: 'Stopped' }];
export interface Offer { kind: 'supplier' | 'shop'; name: string; price: number | null; url: string | null }
export interface Money { price: number | null; commission_pct: number | null; cost?: number | null; shipping?: number | null; fee_pct?: number | null }

const n = (v: unknown): number | null => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const cents = (v: number) => Math.round(v * 100) / 100;

/** What one sale leaves before ads. With a cost it is your own product; without one, the affiliate commission. */
export function profit(p: Money): { perSale: number; margin: number; own: boolean; breakEven: number | null } | null {
  const price = n(p.price), cost = n(p.cost), pct = n(p.commission_pct);
  if (price == null || price <= 0) return null;
  if (cost != null) {
    const perSale = price - cost - (n(p.shipping) ?? 0) - (price * (n(p.fee_pct) ?? 0)) / 100;
    return { perSale: cents(perSale), margin: perSale / price, own: true, breakEven: perSale > 0 ? price / perSale : null };
  }
  return pct != null ? { perSale: cents((price * pct) / 100), margin: pct / 100, own: false, breakEven: pct > 0 ? 100 / pct : null } : null;
}

export interface ProductResult { videos: number; views: number; spend: number; sales: number; roas: number | null; /** after product costs and ads; null when the margin isn't known */ left: number | null; best: { title: string; views: number | null; roas: number | null } | null }

/** The videos you made for each product, added up from the results typed in the Pipeline. */
export function productResults(items: Pick<PipelineItem, 'product_id' | 'title' | 'hook' | 'work'>[], products: (Money & { id: string })[]): Map<string, ProductResult> {
  const out = new Map<string, ProductResult>();
  for (const p of products) {
    const mine = items.filter((i) => i.product_id === p.id && i.work?.result && (i.work.result.views ?? i.work.result.spend ?? i.work.result.sales) != null);
    if (!mine.length) continue;
    const sum = (k: 'views' | 'spend' | 'sales') => mine.reduce((t, i) => t + (i.work.result?.[k] ?? 0), 0);
    const spend = sum('spend'), sales = sum('sales'), m = profit(p);
    const top = [...mine].sort((a, b) => (roas(b.work.result) ?? -1) - (roas(a.work.result) ?? -1) || (b.work.result?.sales ?? -1) - (a.work.result?.sales ?? -1) || (b.work.result?.views ?? -1) - (a.work.result?.views ?? -1))[0]!;
    out.set(p.id, { videos: mine.length, views: sum('views'), spend, sales, roas: spend > 0 ? sales / spend : null, left: m && (sales || spend) ? cents(sales * m.margin - spend) : null,
      best: { title: top.hook?.trim() || top.title, views: top.work.result?.views ?? null, roas: roas(top.work.result) } });
  }
  return out;
}

/** Offers as the database keeps them, leaving out empty rows. */
export function cleanOffers(rows: { kind: Offer['kind']; name: string; price: string; url: string }[]): Offer[] {
  return rows.filter((r) => r.name.trim() || r.price.trim() || r.url.trim()).slice(0, 20)
    .map((r) => ({ kind: r.kind, name: r.name.trim().slice(0, 80) || (r.kind === 'supplier' ? 'Supplier' : 'Shop'), price: n(r.price.trim()), url: r.url.trim().slice(0, 1000) || null }));
}
export function priceRange(offers: Offer[] | null | undefined, kind: Offer['kind']): { low: number; high: number; count: number } | null {
  const l = (offers ?? []).filter((o) => o.kind === kind && o.price != null).map((o) => Number(o.price));
  return l.length ? { low: Math.min(...l), high: Math.max(...l), count: l.length } : null;
}
