import { cleanProductUrl, parsePrice, productNameFromUrl } from '@vl/core';
import { sb } from './client';

export interface PastedProduct { name: string; url: string | null; price_text: string | null; price: number | null; currency: string | null }

/**
 * A product someone pasted: a link (cleaned of tracking), a name (typed, else guessed from the link's words) and an
 * optional price as written. Answers an error line instead when it can't be saved.
 */
export function pastedProduct(input: { name: string; url: string; price?: string }): PastedProduct | { error: string } {
  const rawUrl = input.url.trim();
  const url = rawUrl ? cleanProductUrl(rawUrl) : null;
  if (rawUrl && !url) return { error: 'The product link must start with https://' };
  const name = (input.name.replace(/\s+/g, ' ').trim() || (url ? productNameFromUrl(url) : null) || '').slice(0, 200);
  if (!name) return { error: url ? 'Type the product\'s name (the link has no words to use)' : 'Paste a product link or type a name' };
  const price = input.price?.trim() ? parsePrice(input.price) ?? (Number(input.price) >= 0 ? { price: Number(input.price), currency: null, text: input.price.trim() } : null) : null;
  if (input.price?.trim() && !price) return { error: 'The price should look like $19.99 or 19.99' };
  return { name, url, price_text: price?.text ?? null, price: price?.price ?? null, currency: price?.currency ?? null };
}

/** Saves (or finds) the product in the library through save_product, linking it to a video when one is given. */
export async function saveProduct(libraryId: string, p: PastedProduct, videoId?: string): Promise<{ productId: string; created: boolean }> {
  const { data, error } = await sb().rpc('save_product', { p: { library_id: libraryId, name: p.name, url: p.url, price_text: p.price_text,
    price: p.price != null ? String(p.price) : null, currency: p.currency, video_id: videoId ?? null } });
  if (error) throw new Error(/save_product|schema cache/i.test(error.message) ? 'The library needs the 0.8 database update first (Settings has the steps)' : error.message);
  const d = data as { product_id?: string; created?: boolean } | null;
  if (!d?.product_id) throw new Error('The library did not answer');
  return { productId: d.product_id, created: !!d.created };
}
