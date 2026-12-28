import { describe, expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { cleanProductUrl, parsePrice, productNameFromUrl, readTikTokProducts, tiktokProductId } from '../src/products';

// Made-up pages and products only
const page = (body: string, url: string, head = '') => ({ doc: new JSDOM(`<html><head>${head}</head><body>${body}</body></html>`, { url }).window.document, url: new URL(url) });

describe('product links', () => {
  it('finds the product id in TikTok Shop links', () => {
    expect(tiktokProductId(new URL('https://www.tiktok.com/view/product/1729384756123456789?region=US'))).toBe('1729384756123456789');
    expect(tiktokProductId(new URL('https://shop.tiktok.com/view/product/1729384756123456789'))).toBe('1729384756123456789');
    expect(tiktokProductId(new URL('https://www.tiktok.com/shop/pdp/made-up-mini-blender/1729384756123456789'))).toBe('1729384756123456789');
    expect(tiktokProductId(new URL('https://www.tiktok.com/@madeup/video/7300000000000000001'))).toBeNull();
    expect(tiktokProductId(new URL('https://example.com/view/product/1729384756123456789'))).toBeNull();
  });
  it('cleans tracking from product links but keeps what identifies the product (and affiliate tags)', () => {
    expect(cleanProductUrl('https://www.tiktok.com/view/product/1729384756123456789?region=US&utm_source=copy&_r=1&u_code=abc'))
      .toBe('https://www.tiktok.com/view/product/1729384756123456789');
    expect(cleanProductUrl('https://shop.example.com/p/blender?variant=2&utm_campaign=x&fbclid=y#reviews')).toBe('https://shop.example.com/p/blender?variant=2');
    // ref= is often an affiliate id, so it stays too
    expect(cleanProductUrl('https://www.amazon.example/dp/B000000000?tag=madeup-20&ref=abc&utm_medium=x')).toBe('https://www.amazon.example/dp/B000000000?tag=madeup-20&ref=abc');
    expect(cleanProductUrl('javascript:alert(1)')).toBeNull();
    expect(cleanProductUrl('not a link')).toBeNull();
  });
  it('guesses a name from a shop link\'s words when there is one', () => {
    expect(productNameFromUrl('https://www.tiktok.com/shop/pdp/made-up-mini-blender-bottle/1729384756123456789')).toBe('Made up mini blender bottle');
    expect(productNameFromUrl('https://shop.example.com/products/portable-juicer-cup?variant=2')).toBe('Portable juicer cup');
    expect(productNameFromUrl('https://www.tiktok.com/view/product/1729384756123456789')).toBeNull();
  });
});

describe('prices as shops show them', () => {
  it.each([
    ['$19.99', { price: 19.99, currency: null, text: '$19.99' }],
    ['US$19.99', { price: 19.99, currency: 'USD', text: 'US$19.99' }],
    ['A$24.95 – A$29.95', { price: 24.95, currency: 'AUD', text: 'A$24.95 – A$29.95' }],
    ['£12.50', { price: 12.5, currency: 'GBP', text: '£12.50' }],
    ['€1.299,00', { price: 1299, currency: 'EUR', text: '€1.299,00' }],
    ['RM 39.90', { price: 39.9, currency: 'MYR', text: 'RM 39.90' }],
    ['$1,299.00', { price: 1299, currency: null, text: '$1,299.00' }],
    ['Rs. 2,499', { price: 2499, currency: null, text: 'Rs. 2,499' }], // Rs is used for more than one currency
    ['PKR 2,499', { price: 2499, currency: 'PKR', text: 'PKR 2,499' }],
  ])('%s', (raw, want) => expect(parsePrice(raw)).toEqual(want));
  it('gives nothing for text that is not a price', () => {
    expect(parsePrice('Free shipping')).toBeNull();
    expect(parsePrice('12.5K sold')).toBeNull();
    expect(parsePrice('')).toBeNull();
  });
});

describe('products visible on a TikTok page', () => {
  const videoUrl = 'https://www.tiktok.com/@madeupcreator/video/7300000000000000001';
  it('reads the product link shown on a video, with its name and price', () => {
    const { doc, url } = page(`<main><div class="anchor"><a href="https://www.tiktok.com/view/product/1729384756123456789?region=US&utm_source=copy">
      <img alt=""><span>Made-up Mini Blender Bottle 380ml</span><span>$19.99</span></a></div>
      <a href="https://www.tiktok.com/@other/video/1">Another video</a></main>`, videoUrl);
    expect(readTikTokProducts(doc, url)).toEqual([{ id: '1729384756123456789', name: 'Made-up Mini Blender Bottle 380ml', url: 'https://www.tiktok.com/view/product/1729384756123456789', price: { price: 19.99, currency: null, text: '$19.99' }, source: 'tiktok_page' }]);
  });
  it('lists each product once, and skips links with no name to show', () => {
    const { doc, url } = page(`<a href="/view/product/1111111111111111111">Made-up Gadget One</a>
      <a href="https://www.tiktok.com/view/product/1111111111111111111?x=1">Made-up Gadget One</a>
      <a href="/shop/pdp/made-up-gadget-two/2222222222222222222" aria-label="Made-up Gadget Two"></a>
      <a href="/view/product/3333333333333333333"><img alt=""></a>`, videoUrl);
    expect(readTikTokProducts(doc, url).map((p) => [p.id, p.name])).toEqual([['1111111111111111111', 'Made-up Gadget One'], ['2222222222222222222', 'Made-up Gadget Two']]);
  });
  it('reads the product page itself: its heading and the first price on it', () => {
    const { doc, url } = page(`<main><h1>Made-up Portable Juicer Cup</h1><div><span>4.8</span><span>12.5K sold</span></div><div class="price"><span>$24.95</span><s>$39.99</s></div></main>`,
      'https://www.tiktok.com/view/product/1729384756123456789?region=US', '<meta property="og:title" content="Something else entirely">');
    expect(readTikTokProducts(doc, url)).toEqual([{ id: '1729384756123456789', name: 'Made-up Portable Juicer Cup', url: 'https://www.tiktok.com/view/product/1729384756123456789', price: { price: 24.95, currency: null, text: '$24.95' }, source: 'tiktok_page' }]);
  });
  it('a product page with no heading uses its own og:title, never one from another product', () => {
    const head = (id: string) => `<meta property="og:title" content="Made-up Desk Fan | TikTok Shop"><meta property="og:url" content="https://www.tiktok.com/view/product/${id}">`;
    const mine = page('<main></main>', 'https://www.tiktok.com/view/product/1729384756123456789', head('1729384756123456789'));
    expect(readTikTokProducts(mine.doc, mine.url)[0]!.name).toBe('Made-up Desk Fan');
    const stale = page('<main></main>', 'https://www.tiktok.com/view/product/1729384756123456789', head('9999999999999999999'));
    expect(readTikTokProducts(stale.doc, stale.url)).toEqual([]);
  });
  it('finds nothing on pages with no product, and never on other sites', () => {
    expect(readTikTokProducts(page('<a href="/@x/video/1">x</a>', videoUrl).doc, new URL(videoUrl))).toEqual([]);
    const other = page('<a href="https://www.tiktok.com/view/product/1729384756123456789">Made-up</a>', 'https://www.youtube.com/watch?v=abcdefghijk');
    expect(readTikTokProducts(other.doc, other.url)).toEqual([]);
  });
});
