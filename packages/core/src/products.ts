// Products shown on the page the member is looking at (TikTok Shop links on a video, or a TikTok product page).
// Only what that page already shows is read: nothing is fetched, and no other page is opened.
import { headIsFor, meta } from './readers/common';

export interface PriceRead { price: number; currency: string | null; text: string }
/** How a product was read: the page's own product list (TikTok, YouTube, Instagram) or a shop link in a description. */
export type ProductSource = 'tiktok_page' | 'youtube_page' | 'youtube_description' | 'instagram_page' | 'pasted' | 'by_hand';
export interface ProductRead {
  id: string; name: string; url: string; price: PriceRead | null;
  /** The shop or brand the page names next to the product ("Made-up Store"), when it shows one. */
  merchant?: string | null;
  /** The product's picture as the page shows it (https only). */
  image?: string | null;
  source?: ProductSource;
}

const TIKTOK_HOSTS = /^(www\.|shop\.|m\.)?tiktok\.com$/;

/** The product id in a TikTok Shop link (/view/product/ID or /shop/pdp/slug/ID), else null. */
export function tiktokProductId(url: URL): string | null {
  if (!TIKTOK_HOSTS.test(url.hostname)) return null;
  const m = url.pathname.match(/^\/(?:view\/product|shop\/pdp\/[^/]+)\/(\d{8,25})(?:\/|$)/);
  return m ? m[1]! : null;
}

const TRACKING = /^(utm_\w+|fbclid|gclid|dclid|gbraid|wbraid|gad_source|gad_campaignid|_gl|srsltid|msclkid|igsh|igshid|_r|_t|u_code|share_\w+|sender_\w+|timestamp|is_from_webapp|web_id|ttclid|mc_\w+|spm|scm)$/i;
// Parameters that only say where a click came from when they carry these values (Google Shopping ads: source=shoppingads, fp=ggl)
const TRACKING_VALUE: [RegExp, RegExp][] = [[/^source$/i, /^(shoppingads|shopping|ads?|ggl|google|youtube|yt)$/i], [/^fp$/i, /^(ggl|google)$/i], [/^ref$/i, /^(shoppingads|ggl|google_shopping|youtube)$/i]];

/**
 * A product link without tracking: http(s) only, no #part, and no utm_/click ids. TikTok Shop links keep only the product
 * path. Other parameters stay (a shop's variant, an affiliate tag). Null for anything that isn't a web link.
 */
export function cleanProductUrl(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return null; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  u.hash = '';
  const id = tiktokProductId(u);
  if (id) return `https://${u.hostname}${u.pathname.replace(/\/+$/, '')}`;
  for (const k of [...u.searchParams.keys()]) {
    if (TRACKING.test(k)) { u.searchParams.delete(k); continue; }
    const v = u.searchParams.get(k) ?? '';
    if (TRACKING_VALUE.some(([key, val]) => key.test(k) && val.test(v))) u.searchParams.delete(k);
  }
  // Google Shopping links also add a locale; with the click parameters gone it says nothing about the product
  if (u.searchParams.has('locale') && [...u.searchParams.keys()].length === 1) u.searchParams.delete('locale');
  return u.toString().slice(0, 2048);
}

/** A readable name from a shop link's words ("/products/portable-juicer-cup" → "Portable juicer cup"), else null. */
export function productNameFromUrl(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  const parts = u.pathname.split('/').filter(Boolean).map((p) => decodeURIComponent(p));
  const slug = [...parts].reverse().find((p) => /[a-z]{3,}/i.test(p) && /[-_]/.test(p) && !/^(view|product|products|shop|pdp|p|dp|item)$/i.test(p));
  if (!slug) return null;
  const words = slug.replace(/\.[a-z]{2,4}$/i, '').split(/[-_]+/).filter((w) => w && !/^\d{6,}$/.test(w));
  if (words.length < 2) return null;
  const text = words.join(' ').toLowerCase();
  return (text.charAt(0).toUpperCase() + text.slice(1)).slice(0, 200);
}

// Currency markers a shop shows. "$" alone, "¥" and "Rs" are used for several currencies, so they give no currency.
const MARKERS: [RegExp, string | null][] = [
  [/^US\$/i, 'USD'], [/^(A|AU)\$/i, 'AUD'], [/^(C|CA)\$/i, 'CAD'], [/^NZ\$/i, 'NZD'], [/^S\$/i, 'SGD'], [/^HK\$/i, 'HKD'], [/^\$/, null],
  [/^£/, 'GBP'], [/^€/, 'EUR'], [/^₹/, 'INR'], [/^₱/, 'PHP'], [/^฿/, 'THB'], [/^₫/, 'VND'], [/^RM/i, 'MYR'], [/^Rp/i, 'IDR'], [/^Rs\.?/i, null], [/^¥/, null],
  [/^(USD|AUD|CAD|NZD|SGD|HKD|GBP|EUR|INR|PKR|PHP|THB|VND|MYR|IDR|JPY|CNY|AED|SAR)\b/i, ''],
];
const NUM = '\\d{1,3}(?:[.,\\s]\\d{3})*(?:[.,]\\d{1,2})?|\\d+(?:[.,]\\d{1,2})?';
const MARK = '(?:US\\$|AU\\$|A\\$|CA\\$|C\\$|NZ\\$|S\\$|HK\\$|\\$|£|€|₹|₱|฿|₫|RM|Rp|Rs\\.?|¥|USD|AUD|CAD|NZD|SGD|HKD|GBP|EUR|INR|PKR|PHP|THB|VND|MYR|IDR|JPY|CNY|AED|SAR)';
const ONE = `(?:${MARK}\\s?(?:${NUM})|(?:${NUM})\\s?${MARK})`;
const PRICE = new RegExp(`^\\s*(${ONE}(?:\\s*[-–—~]\\s*(?:${ONE}|${NUM}))?)\\s*$`, 'i');

/** The first price written anywhere in a line of text ("Blender – now $19.99 at Made-up Store" → $19.99), else null. */
export function findPrice(raw: string | null | undefined): PriceRead | null {
  const text = (raw ?? '').replace(/\s+/g, ' ');
  const re = new RegExp(`(?:^|[\\s(:])(${ONE})(?=$|[\\s),.;!])`, 'gi');
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const p = parsePrice(m[1]);
    if (p && p.price > 0) return p;
  }
  return null;
}

function readNumber(s: string): number | null {
  let t = s.replace(/\s/g, '');
  const lastDot = t.lastIndexOf('.'), lastComma = t.lastIndexOf(',');
  if (lastDot >= 0 && lastComma >= 0) {
    const dec = lastDot > lastComma ? '.' : ',';
    t = t.split(dec === '.' ? ',' : '.').join('').replace(dec, '.');
  } else if (lastComma >= 0) {
    t = /,\d{1,2}$/.test(t) ? t.replace(/,(?=\d{1,2}$)/, '.').replace(/,/g, '') : t.replace(/,/g, '');
  } else if (/^\d{1,3}(\.\d{3}){2,}$/.test(t)) t = t.replace(/\./g, '');
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 && n < 1e9 ? Math.round(n * 100) / 100 : null;
}

/** A price exactly as a shop wrote it ("A$24.95 – A$29.95"): the first amount, its currency when the sign says, the text. */
export function parsePrice(raw: string | null | undefined): PriceRead | null {
  const text = (raw ?? '').replace(/\s+/g, ' ').trim();
  const m = text.match(PRICE);
  if (!m) return null;
  const first = m[1]!.match(new RegExp(ONE, 'i'))![0];
  const markText = first.match(new RegExp(MARK, 'i'))![0];
  let currency: string | null = null;
  for (const [re, code] of MARKERS) if (re.test(markText)) { currency = code === '' ? markText.toUpperCase() : code; break; }
  const price = readNumber(first.replace(new RegExp(MARK, 'i'), '').trim());
  return price == null ? null : { price, currency, text: text.slice(0, 60) };
}

export const visible = (el: Element) => {
  const check = (el as Element & { checkVisibility?: (o?: object) => boolean }).checkVisibility;
  return typeof check === 'function' ? check.call(el, { checkOpacity: true, checkVisibilityCSS: true }) : true;
};
/** The text pieces inside an element, struck-through prices left out. */
export function pieces(el: Element): string[] {
  const out: string[] = [];
  const walk = el.ownerDocument.createTreeWalker(el, 4 /* text */);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if ((n.parentElement?.closest('s, del, strike'))) continue;
    const t = n.textContent?.replace(/\s+/g, ' ').trim();
    if (t) out.push(t);
  }
  return out;
}
export const nameOf = (texts: string[]) => texts.find((t) => !parsePrice(t) && /\p{L}{2,}/u.test(t) && t.length >= 3)?.slice(0, 200) ?? null;
export const priceOf = (texts: string[]) => { for (const t of texts) { const p = parsePrice(t); if (p) return p; } return null; };

/**
 * Products the open TikTok page shows: on a product page, that product (its heading, or its own og:title, and the first
 * price on it); on any other page, each visible TikTok Shop link with a name. At most 10. Never throws.
 */
export function readTikTokProducts(doc: Document, url: URL): ProductRead[] {
  try {
    if (!TIKTOK_HOSTS.test(url.hostname)) return [];
    const own = tiktokProductId(url);
    if (own) {
      const main = doc.querySelector('main') ?? doc.body;
      const h1 = main ? nameOf(pieces(doc.querySelector('h1') ?? doc.createElement('i'))) : null;
      const og = headIsFor(doc, own) && meta(doc, 'og:url') ? meta(doc, 'og:title')?.replace(/\s*[|\-–]\s*TikTok( Shop)?\s*$/i, '').trim() : undefined;
      const name = h1 ?? og ?? productNameFromUrl(url.href);
      if (!name) return [];
      return [{ id: own, name, url: cleanProductUrl(url.href)!, price: main ? priceOf(pieces(main)) : null, source: 'tiktok_page' }];
    }
    const out: ProductRead[] = [];
    for (const a of Array.from(doc.querySelectorAll('a[href]'))) {
      let href: URL;
      try { href = new URL(a.getAttribute('href')!, url); } catch { continue; }
      const id = tiktokProductId(href);
      if (!id || out.some((p) => p.id === id) || !visible(a)) continue;
      const texts = pieces(a);
      const name = nameOf(texts) ?? nameOf([a.getAttribute('aria-label') ?? '', a.getAttribute('title') ?? '']) ?? productNameFromUrl(href.href);
      if (!name) continue;
      out.push({ id, name, url: cleanProductUrl(href.href)!, price: priceOf(texts), source: 'tiktok_page' });
      if (out.length >= 10) break;
    }
    return out;
  } catch { return []; }
}
