import { hookCandidate } from './hooks';
import { profit, type Offer, type ProductStage } from './shop';

export interface ResearchProduct {
  /** 0.13 */ added_by?: string | null; added_at?: string | null;
  id: string; name: string; url: string | null; price: number | null; currency: string | null; commission_pct: number | null;
  shop_name: string | null; notes: string | null; winning_angle?: string | null; price_text?: string | null;
  /** 0.8.4: the video it was first found on, and how it was read. */
  source_video_id?: string | null; source?: string | null;
  /** 0.14 */ cost?: number | null; shipping?: number | null; fee_pct?: number | null; stage?: ProductStage; offers?: Offer[];
}
export interface ResearchVideo {
  id: string; title: string | null; caption: string | null; platform: string; account_id: string | null; url: string;
  hook: string | null; hookTag: string | null; views: number | null; gained: number | null; thumbnail_url?: string | null;
  /** Used to pick a fair opening line when no AI hook was kept (titles for long YouTube videos, captions for short ones). */
  format?: 'long' | 'short';
}
export interface BoardRow {
  product: ResearchProduct; videos: ResearchVideo[]; total: number; avg: number | null; creators: number; gained: number | null;
  perSale: number | null; bestHook: { text: string; views: number | null; videoId: string } | null;
}

/** What one sale leaves before ads: profit when the product's cost is known, else the affiliate commission. */
export function perSale(p: Pick<ResearchProduct, 'price' | 'commission_pct' | 'cost' | 'shipping' | 'fee_pct'>): number | null {
  return profit(p)?.perSale ?? null;
}

/** One row per product: its linked videos (most viewed first), total and average views, creators, 7-day momentum, best hook. */
export function productBoard(products: ResearchProduct[], links: { product_id: string; video: ResearchVideo }[]): BoardRow[] {
  // Grouped once (it used to scan every link for every product, and every video again to drop repeats)
  const byProduct = new Map<string, Map<string, ResearchVideo>>();
  for (const l of links) {
    const m = byProduct.get(l.product_id) ?? new Map<string, ResearchVideo>();
    if (!m.has(l.video.id)) m.set(l.video.id, l.video);
    byProduct.set(l.product_id, m);
  }
  return products.map((product) => {
    const videos = [...(byProduct.get(product.id)?.values() ?? [])].sort((a, b) => (b.views ?? -1) - (a.views ?? -1));
    const counted = videos.filter((v) => v.views != null);
    const total = counted.reduce((s, v) => s + v.views!, 0);
    const momentum = videos.filter((v) => v.gained != null);
    let bestHook: BoardRow['bestHook'] = null;
    for (const v of videos) {
      const own = hookCandidate({ platform: v.platform as 'youtube' | 'tiktok' | 'instagram', format: v.format ?? (v.platform === 'youtube' ? 'long' : 'short'), title: v.title, caption: v.caption, url: v.url });
      const text = v.hook ?? own?.text ?? v.hookTag;
      if (text) { bestHook = { text, views: v.views, videoId: v.id }; break; }
    }
    return {
      product, videos, total, avg: counted.length ? Math.round(total / counted.length) : null,
      creators: new Set(videos.flatMap((v) => (v.account_id ? [v.account_id] : []))).size,
      gained: momentum.length ? momentum.reduce((s, v) => s + v.gained!, 0) : null,
      perSale: perSale(product), bestHook,
    };
  });
}

export type BoardSort = 'momentum' | 'views' | 'earn' | 'videos' | 'name';
export function sortBoard(rows: BoardRow[], by: BoardSort): BoardRow[] {
  const out = [...rows];
  const tie = (a: BoardRow, b: BoardRow) => a.product.name.localeCompare(b.product.name);
  if (by === 'momentum') out.sort((a, b) => (b.gained ?? -1) - (a.gained ?? -1) || b.total - a.total || tie(a, b));
  else if (by === 'views') out.sort((a, b) => b.total - a.total || tie(a, b));
  else if (by === 'earn') out.sort((a, b) => (b.perSale ?? -1) - (a.perSale ?? -1) || tie(a, b));
  else if (by === 'videos') out.sort((a, b) => b.videos.length - a.videos.length || tie(a, b));
  else out.sort(tie);
  return out;
}
