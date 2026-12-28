// 0.8.4: products shown on YouTube and Instagram pages, read from made-up pages written for these tests.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { findPrice, looksLikeShopLink, readInstagramProducts, readPage, readPageProducts, readYouTubeProducts, shopNameFromUrl, unwrapRedirect } from '../src/index';

const here = dirname(fileURLToPath(import.meta.url));
const load = (file: string, url: string) => ({ doc: new JSDOM(readFileSync(join(here, 'fixtures', file), 'utf8'), { url }).window.document, url: new URL(url) });
const page = (body: string, url: string) => ({ doc: new JSDOM(`<html><body>${body}</body></html>`, { url }).window.document, url: new URL(url) });

describe('links', () => {
  it('unwraps redirect links from their own address, without opening them', () => {
    expect(unwrapRedirect('https://www.youtube.com/redirect?event=video_description&q=https%3A%2F%2Famzn.to%2F3MaDeUp&v=x')).toBe('https://amzn.to/3MaDeUp');
    expect(unwrapRedirect('https://l.instagram.com/?u=https%3A%2F%2Fshop.example.com%2Fproducts%2Fx&e=AT0')).toBe('https://shop.example.com/products/x');
    expect(unwrapRedirect('/watch?v=abc', 'https://www.youtube.com/watch?v=x')).toBe('https://www.youtube.com/watch?v=abc');
    expect(unwrapRedirect('https://www.youtube.com/redirect?q=javascript%3Aalert(1)')).toBeNull();
    expect(unwrapRedirect('not a link')).toBeNull();
  });
  it('tells shop links from other links', () => {
    for (const l of ['https://amzn.to/3MaDeUp', 'https://www.amazon.com.au/dp/B0MADEUP01', 'https://www.etsy.com/listing/1/made-up', 'https://made-up.myshopify.com/products/x',
      'https://www.tiktok.com/view/product/1729384756000000001', 'https://madeupgear.shop/anything', 'https://example.com/products/made-up-lamp']) expect(looksLikeShopLink(l), l).toBe(true);
    for (const l of ['https://www.instagram.com/made.up/', 'https://www.youtube.com/@madeup', 'https://linktr.ee/madeup', 'https://example.com/about', 'https://bit.ly/3madeup', 'mailto:a@example.com'])
      expect(looksLikeShopLink(l), l).toBe(false);
  });
  it('names the shop from its address', () => {
    expect(shopNameFromUrl('https://www.amazon.com.au/dp/B0MADEUP01')).toBe('Amazon');
    expect(shopNameFromUrl('https://amzn.to/x')).toBe('Amazon');
    expect(shopNameFromUrl('https://made-up-store.myshopify.com/products/x')).toBe('Made up store');
    expect(shopNameFromUrl('https://www.madeupgear.shop/p/x')).toBe('Madeupgear');
  });
  it('finds a price inside a line of text', () => {
    expect(findPrice('Cable tray (now $12.50) - link')).toEqual({ price: 12.5, currency: null, text: '$12.50' });
    expect(findPrice('Lamp A$29.95, ships free')).toEqual({ price: 29.95, currency: 'AUD', text: 'A$29.95' });
    expect(findPrice('Top 3 gadgets for 2026')).toBeNull();
  });
});

describe('products on a YouTube watch page', () => {
  const { doc, url } = load('youtube-products.html', 'https://www.youtube.com/watch?v=mAdEuPvid01&t=10s');
  const list = readYouTubeProducts(doc, url);
  it('reads the product shelf: name, price (not the struck-through one), shop, picture and the shop link', () => {
    expect(list[0]).toEqual({ id: 'made-up-store.myshopify.com/products/walnut-monitor-riser', name: 'Walnut Monitor Riser', url: 'https://made-up-store.myshopify.com/products/walnut-monitor-riser',
      price: { price: 49.99, currency: null, text: '$49.99' }, merchant: 'Made-up Store', image: 'https://i.example.com/made-up/riser.jpg', source: 'youtube_page' });
    expect(list[1]).toMatchObject({ name: 'Made-up LED Desk Lamp', url: 'https://www.amazon.example/dp/B0MADEUP01?tag=madeup-20', price: { price: 29.95, currency: 'AUD' }, merchant: 'Amazon', source: 'youtube_page' });
  });
  it('adds shop links from the description, named by their line, once each', () => {
    const desc = list.filter((p) => p.source === 'youtube_description');
    expect(desc.map((p) => [p.name, p.url])).toEqual([
      ['Keyboard I type on', 'https://amzn.to/3MaDeUp'],
      ['Cable tray (now $12.50)', 'https://www.madeupgear.shop/p/cable-tray'],
    ]);
    expect(desc[0]!.merchant).toBe('Amazon');
    expect(desc[1]!.price).toEqual({ price: 12.5, currency: null, text: '$12.50' });
    // The riser link in the description is the shelf's product again: listed once
    expect(list.filter((p) => p.name === 'Walnut Monitor Riser')).toHaveLength(1);
    expect(list).toHaveLength(4);
  });
  it('never lists the creator\'s profiles, other videos or hashtags', () => {
    expect(list.some((p) => /instagram|youtube\.com|hashtag/.test(p.url))).toBe(false);
  });
  it('reads nothing while the page still shows another video (after moving without a reload)', () => {
    const moved = load('youtube-products.html', 'https://www.youtube.com/watch?v=otherVID001');
    expect(readYouTubeProducts(moved.doc, moved.url)).toEqual([]);
  });
  it('tidies the stored title: a cut-off hashtag glued to the next one and a lone # go', () => {
    expect(readPage(doc, url)?.title).toBe('Made-up desk setup tour #madeupdesk');
  });
});

describe('products on a YouTube Short', () => {
  const { doc, url } = load('youtube-shorts-products.html', 'https://www.youtube.com/shorts/mAdEuPsh01');
  it('reads the open product panel, TikTok Shop and Etsy links included', () => {
    const list = readYouTubeProducts(doc, url);
    expect(list.map((p) => [p.name, p.url, p.price?.text, p.merchant])).toEqual([
      ['Made-up Mini Neck Fan', 'https://www.tiktok.com/view/product/1729384756000000001', '£14.99', 'TikTok Shop'],
      ['Made-up Phone Stand', 'https://www.etsy.example/listing/123456/made-up-phone-stand', '€9,50', 'Etsy'],
    ]);
    expect(list[0]!.id).toBe('1729384756000000001');
    expect(list[0]!.image).toBe('https://i.example.com/made-up/fan.jpg');
  });
  it('a page with no product list and no shop links gives nothing', () => {
    const p = page('<ytd-shorts><div class="title">Made-up short</div></ytd-shorts>', 'https://www.youtube.com/shorts/mAdEuPsh02');
    expect(readYouTubeProducts(p.doc, p.url)).toEqual([]);
  });
  it('is not fooled by other markup shapes (fallback class names)', () => {
    const p = page(`<div class="some-new-product-list-item-wrapper"><a href="https://shop.example.com/products/made-up-bottle">
      <span>Made-up Bottle</span><span class="new-price-label">$9.99</span><span class="merchant-name">Made Up Co</span></a></div>`, 'https://m.youtube.com/watch?v=mAdEuPvid09');
    expect(readYouTubeProducts(p.doc, p.url)).toEqual([{ id: 'shop.example.com/products/made-up-bottle', name: 'Made-up Bottle', url: 'https://shop.example.com/products/made-up-bottle',
      price: { price: 9.99, currency: null, text: '$9.99' }, merchant: 'Made Up Co', image: null, source: 'youtube_page' }]);
  });
  it('never throws on broken pages', () => {
    const p = page('<ytd-merch-shelf-item-renderer><a href="http://[bad">x</a></ytd-merch-shelf-item-renderer>', 'https://www.youtube.com/watch?v=mAdEuPvid03');
    expect(() => readYouTubeProducts(p.doc, p.url)).not.toThrow();
    expect(readYouTubeProducts(p.doc, new URL('https://www.youtube.com/@madeup'))).toEqual([]);
  });
});

describe('products tagged on Instagram', () => {
  const { doc, url } = load('instagram-products.html', 'https://www.instagram.com/reel/CmAdEuP0001/');
  it('reads the open product list: name, shop, price and link of each tag', () => {
    expect(readInstagramProducts(doc, url)).toEqual([
      { id: 'ig:7300000000000001', name: 'Made-up Glow Serum 30ml', url: 'https://www.instagram.com/shopping/product/7300000000000001/', price: { price: 24, currency: null, text: '$24.00' },
        merchant: 'Made Up Beauty', image: 'https://scontent.example.com/made-up/serum.jpg', source: 'instagram_page' },
      { id: 'made-up-beauty.example.shop/products/made-up-night-cream', name: 'Made-up Night Cream', url: 'https://made-up-beauty.example.shop/products/made-up-night-cream',
        price: { price: 31.5, currency: 'AUD', text: 'A$31.50' }, merchant: 'Made Up Beauty', image: null, source: 'instagram_page' },
    ]);
  });
  it('reads nothing while the product list is closed', () => {
    const closed = new JSDOM(readFileSync(join(here, 'fixtures', 'instagram-products.html'), 'utf8').replace(/<div role="dialog"[\s\S]*?<\/div>\s*<\/body>/, '</body>'), { url: url.href }).window.document;
    expect(readInstagramProducts(closed, url)).toEqual([]);
  });
  it('picks the reader by site', () => {
    expect(readPageProducts(doc, url)).toHaveLength(2);
    expect(readPageProducts(doc, new URL('https://example.com/'))).toEqual([]);
  });
});
