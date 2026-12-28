// Products a YouTube or Instagram page shows for the video being watched. Only what that page already shows is read:
// nothing is fetched, no link is opened, and redirect links (youtube.com/redirect, l.instagram.com) are unwrapped here
// from their own address. Both sites change their markup often, so every part is read with several fallbacks and a
// reader that finds nothing answers an empty list (never throws).
//
// What can't be read anywhere else: the YouTube Data API has no product data, and Instagram's official API only gives
// product tags for the signed-in account's own posts. Other people's tags exist only on the page, once its product
// list is open.
import { youtubeId } from './readers/youtube';
import { cleanProductUrl, findPrice, nameOf, pieces, priceOf, productNameFromUrl, readTikTokProducts, tiktokProductId, visible, type PriceRead, type ProductRead } from './products';

const MAX = 20;

/** The page a redirect link leads to, read from the link itself (youtube.com/redirect?q=, l.instagram.com/?u=, l.facebook.com/l.php?u=). */
export function unwrapRedirect(raw: string, base?: string): string | null {
  let u: URL;
  try { u = new URL(raw, base); } catch { return null; }
  const host = u.hostname.toLowerCase().replace(/^(www|m)\./, '');
  let inner: string | null = null;
  if (host === 'youtube.com' && u.pathname === '/redirect') inner = u.searchParams.get('q');
  else if (host === 'l.instagram.com' || host === 'l.facebook.com' || (host === 'facebook.com' && u.pathname === '/l.php')) inner = u.searchParams.get('u');
  if (inner) {
    try { u = new URL(inner); } catch { return null; }
  }
  return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
}

// Shops and shop link shorteners whose links are products (or a creator's storefront of products)
const STORE_HOSTS = [
  /(^|\.)amazon\.[a-z.]{2,6}$/, /^amzn\.(to|eu|asia)$/, /^a\.co$/, /(^|\.)etsy\.com$/, /^etsy\.me$/, /(^|\.)ebay\.[a-z.]{2,6}$/, /^ebay\.to$/,
  /(^|\.)aliexpress\.(com|us|ru)$/, /^a\.aliexpress\.com$/, /^s\.click\.aliexpress\.com$/, /(^|\.)temu\.com$/, /(^|\.)walmart\.com$/, /(^|\.)target\.com$/,
  /(^|\.)bestbuy\.com$/, /(^|\.)myshopify\.com$/, /^shop\.app$/, /(^|\.)shopltk\.com$/, /^liketk\.it$/, /(^|\.)shopmy\.us$/, /(^|\.)bit\.ly$/,
  /(^|\.)ikea\.com$/, /(^|\.)sephora\.com$/, /(^|\.)ulta\.com$/, /(^|\.)shein\.com$/, /(^|\.)noon\.com$/, /(^|\.)daraz\.(pk|lk|com\.bd)$/,
  /(^|\.)flipkart\.com$/, /(^|\.)lazada\.[a-z.]{2,6}$/, /(^|\.)shopee\.[a-z.]{2,6}$/, /(^|\.)kmart\.com\.au$/, /(^|\.)bunnings\.com\.au$/,
  /(^|\.)jbhifi\.com\.au$/, /(^|\.)argos\.co\.uk$/, /(^|\.)gumroad\.com$/, /(^|\.)stan\.store$/, /(^|\.)beacons\.ai$/,
  /\.(shop|store)$/,
];
// Hosts that are never a product: the video sites themselves, social profiles and link pages
const NOT_STORE = /(^|\.)(youtube\.com|youtu\.be|instagram\.com|facebook\.com|fb\.com|twitter\.com|x\.com|threads\.net|tiktok\.com|snapchat\.com|discord\.(gg|com)|patreon\.com|twitch\.tv|spotify\.com|apple\.com|google\.com|linktr\.ee|t\.me|wa\.me|whatsapp\.com|pinterest\.[a-z.]+|reddit\.com|linkedin\.com)$/;
// A product page on any shop: Shopify /products/, Amazon /dp/, eBay /itm/, Etsy /listing/, WooCommerce /product/
const PRODUCT_PATH = /\/(products?|dp|gp\/product|itm|listing|item|p)\/[^/]+/i;

/** True when a link reads like a product or a shop: a known shop, a TikTok Shop product, or a product page path. */
export function looksLikeShopLink(raw: string): boolean {
  let u: URL;
  try { u = new URL(raw); } catch { return false; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
  if (tiktokProductId(u)) return true;
  const host = u.hostname.toLowerCase().replace(/^(www|m)\./, '');
  if (NOT_STORE.test(host)) return false;
  if (host === 'bit.ly') return false; // a shortener alone says nothing; it counts only when its line names a product (see below)
  return STORE_HOSTS.some((re) => re.test(host)) || PRODUCT_PATH.test(u.pathname);
}

/** The shop's own name from its address ("www.amazon.com.au" → "Amazon", "made-up-store.myshopify.com" → "Made up store"). */
export function shopNameFromUrl(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  const host = u.hostname.toLowerCase().replace(/^(www|m|shop|store)\./, '');
  const known: [RegExp, string][] = [[/amazon\.|^amzn\.|^a\.co$/, 'Amazon'], [/etsy\./, 'Etsy'], [/ebay\./, 'eBay'], [/aliexpress\./, 'AliExpress'], [/temu\.com$/, 'Temu'],
    [/walmart\.com$/, 'Walmart'], [/target\.com$/, 'Target'], [/bestbuy\.com$/, 'Best Buy'], [/tiktok\.com$/, 'TikTok Shop'], [/shopltk\.com$|liketk\.it$/, 'LTK'], [/^shop\.app$/, 'Shop']];
  for (const [re, name] of known) if (re.test(host)) return name;
  const bare = host.replace(/\.myshopify\.com$/, '');
  const label = bare.includes('.') ? bare.split('.').slice(0, -1).pop() ?? bare : bare;
  const words = label.split(/[-_]+/).filter(Boolean).join(' ');
  return words ? (words.charAt(0).toUpperCase() + words.slice(1)).slice(0, 80) : null;
}

const httpsImage = (el: Element | null | undefined): string | null => {
  const img = el?.querySelector('img');
  const src = img?.getAttribute('src') ?? img?.getAttribute('data-src') ?? null;
  return src && /^https:\/\//i.test(src) ? src.slice(0, 1000) : null;
};
const textOf = (root: Element, selectors: string[]): string | null => {
  for (const s of selectors) {
    const t = root.querySelector(s)?.textContent?.replace(/\s+/g, ' ').trim();
    if (t) return t;
  }
  return null;
};
// Words on product cards that are buttons, not names
const CHROME_WORDS = /^(view products?|see (all|more)|shop( now)?|buy( now)?|visit (site|store)|more|less|products?|tagged products?|view|close|\d+ products?|sponsored|ad|free shipping)$/i;
const notChrome = (texts: string[]) => texts.filter((t) => !CHROME_WORDS.test(t));

/** A stable key for a product link (TikTok's product id, else the cleaned link itself). */
function keyOf(url: string): string {
  try { const u = new URL(url); return tiktokProductId(u) ?? `${u.hostname.replace(/^www\./, '')}${u.pathname}${u.search}`.toLowerCase(); } catch { return url; }
}

/** Adds a product once (by link, else by name), up to MAX. */
function push(out: ProductRead[], p: ProductRead) {
  if (out.length >= MAX) return;
  if (out.some((o) => o.id === p.id || (o.url === p.url) || (!o.url && o.name.toLowerCase() === p.name.toLowerCase()))) return;
  out.push(p);
}

/* ---------------- YouTube ---------------- */

// The product list YouTube shows under or over a video: the merch shelf, "View products", the Shorts product sticker
// panel. Names change; any of these marks a product card.
const YT_ITEM = [
  'ytd-merch-shelf-item-renderer', 'ytd-product-list-item-renderer', 'yt-product-list-item-view-model', 'ytd-shopping-product-renderer',
  'ytd-product-item-renderer', 'yt-shopping-product-card-view-model', 'ytm-product-item', '[class*="product-list-item"]', '[class*="ProductListItem"]',
  '[class*="product-item"]', '[class*="shopping-product"]', '[class*="merch-shelf-item"]',
].join(', ');
const YT_TITLE = ['.product-item-title', '#product-title', '[class*="product-title"]', '[class*="ProductTitle"]', '[class*="item-title"]', '[id*="title"]', '.title'];
const YT_PRICE = ['.product-item-price', '#product-price', '[class*="product-price"]', '[class*="price"]', '[class*="Price"]'];
const YT_MERCHANT = ['.product-item-description', '#product-merchant', '[class*="merchant"]', '[class*="Merchant"]', '[class*="vendor"]', '[class*="retailer"]', '[class*="store-name"]', '[class*="StoreName"]', '[class*="item-description"]'];

/**
 * The part of a YouTube page that belongs to the video in the address: the watch layout once it shows this video, or
 * the Short being played. Null while the page still shows the previous video after moving without a reload.
 */
function youtubeScope(doc: Document, id: string, short: boolean): ParentNode | null {
  if (!short) {
    const flexy = doc.querySelector('ytd-watch-flexy');
    if (flexy) return flexy.getAttribute('video-id') === id ? doc : null;
    return doc; // m.youtube.com and other layouts: the page shows one video
  }
  return doc;
}

/** The video's description as shown (watch page box, Shorts description panel), for shop links in it. */
function youtubeDescriptions(scope: ParentNode): Element[] {
  const sel = [
    'ytd-watch-metadata #description', 'ytd-text-inline-expander', '#description-inline-expander', 'ytd-expandable-video-description-body-renderer',
    'ytd-structured-description-content-renderer', 'ytd-video-description-header-renderer ~ *', '#description.ytd-video-secondary-info-renderer',
    'ytd-engagement-panel-section-list-renderer[target-id*="description"]', 'ytm-expandable-video-description-body-renderer', '[class*="description-body"]',
  ];
  const out: Element[] = [];
  for (const s of sel) for (const el of Array.from(scope.querySelectorAll(s))) if (!out.some((o) => o.contains(el) || el.contains(o))) out.push(el);
  return out;
}

/** The text of the description line a link sits on, without links ("Blender I use: https://amzn.to/x" → "Blender I use"). */
function lineAround(a: Element): string {
  // Walk back over the inline nodes before the link, to the last line break
  const parts: string[] = [];
  let n: Node | null = a.previousSibling;
  let guard = 0;
  while (n && guard++ < 30) {
    const t = n.nodeType === 3 ? n.textContent ?? '' : (n as Element).tagName === 'BR' ? '\n' : n.textContent ?? '';
    const br = t.lastIndexOf('\n');
    if (br >= 0) { parts.unshift(t.slice(br + 1)); break; }
    if ((n as Element).tagName === 'A') break; // the link before this one ends the line part that names this one
    parts.unshift(t);
    n = n.previousSibling;
  }
  // A span that holds only the link: the line is in the parent's text before it
  if (!parts.join('').trim() && a.parentElement && a.parentElement.childNodes.length === 1 && guard < 30) return lineAround(a.parentElement);
  return parts.join('').replace(/https?:\/\/\S+/g, ' ').replace(/\s+/g, ' ').replace(/^[\s\-–—•*|►▶→:]+|[\s\-–—•*|►▶→:]+$/g, '').trim();
}

/** A name for a shop link from its line in the description, else from the link's words, else the shop's name. */
function nameForLink(a: Element, href: string): string | null {
  const shown = a.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const shownIsLink = /^(https?:\/\/|www\.)/i.test(shown) || /^[\w-]+(\.[\w-]+)+\/?\S*$/.test(shown) || shown.endsWith('...') || shown.endsWith('…');
  if (shown && !shownIsLink && /\p{L}{2,}/u.test(shown) && !CHROME_WORDS.test(shown)) return shown.slice(0, 200);
  const line = lineAround(a);
  if (line && /\p{L}{3,}/u.test(line) && line.length <= 200) return line.replace(/\s*[(:\-–—]\s*$/, '').trim();
  return productNameFromUrl(href);
}

/**
 * Products YouTube shows for the video in the address: its product shelf or list ("View products", the Shorts
 * product panel, once open) and shop links in its description (redirect links unwrapped locally). At most 20.
 */
export function readYouTubeProducts(doc: Document, url: URL): ProductRead[] {
  try {
    const v = youtubeId(url);
    if (!v) return [];
    const scope = youtubeScope(doc, v.id, v.short);
    if (!scope) return [];
    const out: ProductRead[] = [];
    // 1. Product cards
    for (const item of Array.from(scope.querySelectorAll(YT_ITEM))) {
      if (out.length >= MAX) break;
      if (item.parentElement?.closest(YT_ITEM)) continue; // an inner part of a card already read
      if (!visible(item) && !item.closest('[aria-hidden="false"], ytd-engagement-panel-section-list-renderer')) continue;
      const a = item.matches('a[href]') ? item : item.querySelector('a[href]');
      const href = a ? unwrapRedirect(a.getAttribute('href')!, url.href) : null;
      const link = href ? cleanProductUrl(href) : null;
      const texts = notChrome(pieces(item));
      const name = (textOf(item, YT_TITLE) && !CHROME_WORDS.test(textOf(item, YT_TITLE)!) ? textOf(item, YT_TITLE) : null) ?? nameOf(texts) ?? (a?.getAttribute('aria-label') || null) ?? (link ? productNameFromUrl(link) : null);
      if (!name) continue;
      // The price box without struck-through (old) prices
      const priceBox = YT_PRICE.map((sel) => item.querySelector(sel)).find(Boolean);
      const priceTexts = priceBox ? pieces(priceBox) : [];
      const price: PriceRead | null = priceOf(priceTexts) ?? priceTexts.map(findPrice).find(Boolean) ?? priceOf(texts);
      const merchantRaw = textOf(item, YT_MERCHANT);
      const merchant = merchantRaw && merchantRaw !== name && !findPrice(merchantRaw) ? merchantRaw.slice(0, 120) : (link ? shopNameFromUrl(link) : null);
      push(out, { id: link ? keyOf(link) : `yt:${name.toLowerCase()}`, name: name.slice(0, 200), url: link ?? '', price, merchant, image: httpsImage(item), source: 'youtube_page' });
    }
    // 2. Shop links in the description
    for (const box of youtubeDescriptions(scope)) {
      for (const a of Array.from(box.querySelectorAll('a[href]'))) {
        if (out.length >= MAX) break;
        const href = unwrapRedirect(a.getAttribute('href')!, url.href);
        if (!href) continue;
        const named = nameForLink(a, href);
        // A link shortener counts only when its line names a product
        const shortener = /^https?:\/\/(www\.)?bit\.ly\//i.test(href);
        if (!looksLikeShopLink(href) && !(shortener && named)) continue;
        const link = cleanProductUrl(href);
        if (!link) continue;
        const name = named ?? `${shopNameFromUrl(link) ?? 'Shop'} link`;
        push(out, { id: keyOf(link), name: name.slice(0, 200), url: link, price: findPrice(lineAround(a)), merchant: shopNameFromUrl(link), image: null, source: 'youtube_description' });
      }
    }
    return out;
  } catch { return []; }
}

/* ---------------- Instagram ---------------- */

/** The open product list on an Instagram post or Reel: a dialog or sheet that lists tagged products. */
function instagramPanels(doc: Document): Element[] {
  const out: Element[] = [];
  for (const el of Array.from(doc.querySelectorAll('[role="dialog"], [aria-modal="true"], [aria-label*="product" i], [aria-label*="shopping" i]'))) {
    if (!out.some((o) => o.contains(el) || el.contains(o)) && visible(el)) out.push(el);
  }
  return out;
}

/** An Instagram product link: its product page (/shopping/product/…, /p/…/product/…) or a shop the tag sends to. */
function instagramProductLink(raw: string, base: string): { url: string; key: string } | null {
  const href = unwrapRedirect(raw, base);
  if (!href) return null;
  let u: URL;
  try { u = new URL(href); } catch { return null; }
  if (/(^|\.)instagram\.com$/.test(u.hostname)) {
    const m = u.pathname.match(/\/(?:shopping\/product|shop\/product|product)\/(?:[^/]+\/)?(\d{5,25})/) ?? u.pathname.match(/\/products?\/(\d{5,25})/);
    if (!m) return null;
    return { url: `https://www.instagram.com${u.pathname.replace(/\/+$/, '')}/`, key: `ig:${m[1]}` };
  }
  if (!looksLikeShopLink(href) && !/\/(products?|shop)\//i.test(u.pathname)) return null;
  const link = cleanProductUrl(href);
  return link ? { url: link, key: keyOf(link) } : null;
}

/**
 * Products tagged on the Instagram post or Reel in the address, as shown once its product list is open ("View
 * products", the shopping bag): name, price, shop and link of each. Nothing is read while the list is closed, and
 * nothing is fetched. At most 20.
 */
export function readInstagramProducts(doc: Document, url: URL): ProductRead[] {
  try {
    if (!/(^|\.)instagram\.com$/.test(url.hostname)) return [];
    const out: ProductRead[] = [];
    for (const panel of instagramPanels(doc)) {
      for (const a of Array.from(panel.querySelectorAll('a[href]'))) {
        if (out.length >= MAX) break;
        const link = instagramProductLink(a.getAttribute('href')!, url.href);
        if (!link) continue;
        // The card is the link, or the row around it when the link is only the picture
        let card: Element = a;
        const named = (el: Element) => notChrome(pieces(el)).some((t) => /\p{L}{2,}/u.test(t) && !findPrice(t));
        if (!named(a)) {
          // Up to three levels out, stopping at the panel and at a row that holds other product links too
          let up: Element | null = a.parentElement;
          for (let i = 0; up && up !== panel && i < 3; i++, up = up.parentElement) {
            if (up.querySelectorAll('a[href]').length > 2) break;
            if (named(up)) { card = up; break; }
          }
        }
        const texts = notChrome(pieces(card));
        const name = nameOf(texts) ?? (a.getAttribute('aria-label') || null) ?? productNameFromUrl(link.url);
        if (!name) continue;
        const rest = texts.filter((t) => t !== name && !findPrice(t) && /\p{L}{2,}/u.test(t));
        const merchant = rest[0]?.slice(0, 120) ?? (/(^|\.)instagram\.com$/.test(new URL(link.url).hostname) ? null : shopNameFromUrl(link.url));
        push(out, { id: link.key, name: name.slice(0, 200), url: link.url, price: priceOf(texts) ?? texts.map(findPrice).find(Boolean) ?? null, merchant, image: httpsImage(card), source: 'instagram_page' });
      }
    }
    return out;
  } catch { return []; }
}

/** Products the open page shows for its video, whichever site it is. */
export function readPageProducts(doc: Document, url: URL): ProductRead[] {
  const host = url.hostname.toLowerCase();
  if (/(^|\.)youtube\.com$/.test(host)) return readYouTubeProducts(doc, url);
  if (/(^|\.)instagram\.com$/.test(host)) return readInstagramProducts(doc, url);
  if (/(^|\.)tiktok\.com$/.test(host)) return readTikTokProducts(doc, url);
  return [];
}
