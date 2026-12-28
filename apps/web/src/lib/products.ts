import { cleanProductUrl, parsePrice, productNameFromUrl, shopNameFromUrl, unwrapRedirect, type ProductSource } from '@vl/core';
import { parseVideoLink, type VideoLink } from '../../../../supabase/functions/_shared/links';
import { sb } from './client';

export interface PastedProduct { name: string; url: string | null; price_text: string | null; price: number | null; currency: string | null; shop_name?: string | null }

const URLS = /https?:\/\/[^\s<>"'`]+|\b(?:www\.|youtu\.be\/|amzn\.to\/)[^\s<>"'`]+/gi;

/**
 * What was pasted, split in two (0.8.4): the product's own link and the video it was found in. Accepts a YouTube or
 * Instagram redirect link (youtube.com/redirect?q=…, l.instagram.com/?u=…), read from its own address, never opened.
 * A copied description with both links gives both.
 */
export function splitPasted(text: string): { productUrl: string | null; video: VideoLink | null } {
  let productUrl: string | null = null;
  let video: VideoLink | null = null;
  for (const m of text.match(URLS) ?? []) {
    const raw = m.replace(/[),.;!?]+$/, '');
    const full = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    const v = parseVideoLink(full);
    if (v) { video ??= v; continue; }
    const inner = unwrapRedirect(full);
    if (inner && parseVideoLink(inner)) { video ??= parseVideoLink(inner); continue; }
    productUrl ??= inner;
  }
  return { productUrl, video };
}

/**
 * A product someone pasted: a link (cleaned of tracking), a name (typed, else guessed from the link's words) and an
 * optional price as written. Answers an error line instead when it can't be saved.
 */
export function pastedProduct(input: { name: string; url: string; price?: string }): PastedProduct | { error: string } {
  const typed = input.url.trim();
  const split = typed ? splitPasted(typed) : { productUrl: null, video: null };
  if (typed && !split.productUrl && split.video) return { error: 'That is a video link. Put it under "Found in video" and paste the product\'s own link here.' };
  const rawUrl = split.productUrl ?? typed;
  const url = rawUrl ? cleanProductUrl(rawUrl) : null;
  if (rawUrl && !url) return { error: 'The product link must start with https://' };
  const name = (input.name.replace(/\s+/g, ' ').trim() || (url ? productNameFromUrl(url) : null) || '').slice(0, 200);
  if (!name) return { error: url ? 'Type the product\'s name (the link has no words to use)' : 'Paste a product link or type a name' };
  const price = input.price?.trim() ? parsePrice(input.price) ?? (Number(input.price) >= 0 ? { price: Number(input.price), currency: null, text: input.price.trim() } : null) : null;
  if (input.price?.trim() && !price) return { error: 'The price should look like $19.99 or 19.99' };
  return { name, url, price_text: price?.text ?? null, price: price?.price ?? null, currency: price?.currency ?? null, shop_name: url ? shopNameFromUrl(url) : null };
}

/** Where a product was first seen, in words ("YouTube product list"), for the Products page. */
export function sourceLabel(source: ProductSource | string | null | undefined): string | null {
  switch (source) {
    case 'tiktok_page': return 'TikTok Shop on the video';
    case 'youtube_page': return 'YouTube product list';
    case 'youtube_description': return 'YouTube description link';
    case 'instagram_page': return 'Instagram product tag';
    case 'pasted': return 'Pasted';
    case 'by_hand': return 'Added by hand';
    default: return null;
  }
}

/** The library's saved video for a video link (null when it isn't saved there, or can't be read). */
export async function findSavedVideo(libraryId: string, v: VideoLink): Promise<{ id: string; title: string | null } | null> {
  const { data, error } = await sb().from('videos').select('id, title, caption').eq('library_id', libraryId).eq('platform', v.platform).eq('platform_id', v.platform_id).maybeSingle();
  if (error || !data) return null;
  const d = data as { id: string; title: string | null; caption: string | null };
  return { id: d.id, title: d.title ?? d.caption?.slice(0, 80) ?? null };
}

/** Saves (or finds) the product in the library through save_product, linking it to a video when one is given. */
export async function saveProduct(libraryId: string, p: PastedProduct, videoId?: string, source: ProductSource = 'pasted'): Promise<{ productId: string; created: boolean }> {
  const { data, error } = await sb().rpc('save_product', { p: { library_id: libraryId, name: p.name, url: p.url, price_text: p.price_text,
    price: p.price != null ? String(p.price) : null, currency: p.currency, shop_name: p.shop_name ?? null, video_id: videoId ?? null, source } });
  if (error) throw new Error(/save_product|schema cache/i.test(error.message) ? 'The library needs the 0.8 database update first (Settings has the steps)' : error.message);
  const d = data as { product_id?: string; created?: boolean } | null;
  if (!d?.product_id) throw new Error('The library did not answer');
  return { productId: d.product_id, created: !!d.created };
}
