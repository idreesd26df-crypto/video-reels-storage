// 0.9.1 fixes, on made-up pages and numbers only (TEST): engagement %, Instagram profile counts, product duplicates,
// and plain words for a busy AI.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import {
  AI_BUSY_TEXT, aiErrorMessage, cleanProductTitle, cleanProductUrl, engagementRate, friendlyError, parseInstagramHeader, percent, readInstagramCreator,
  readInstagramProducts, readYouTubeProducts, westernDigits,
} from '../src/index';

const here = dirname(fileURLToPath(import.meta.url));
const load = (file: string, url: string) => ({ doc: new JSDOM(readFileSync(join(here, 'fixtures', file), 'utf8'), { url }).window.document, url: new URL(url) });

describe('engagement %', () => {
  it('a small share never reads as 0.0%', () => {
    // 12.2M views, 3.24K likes and a few comments and shares: about 0.027%
    expect(percent(engagementRate({ views: 12_200_000, likes: 3240, comments: 41, shares: 12 }))).toBe('0.027%');
  });
  it('1% or more: one decimal; 0.1–1%: two; below 0.1%: two significant digits', () => {
    expect(percent(0.09)).toBe('9.0%');
    expect(percent(0.123)).toBe('12.3%');
    expect(percent(1.5)).toBe('150.0%');
    expect(percent(0.01)).toBe('1.0%');
    expect(percent(0.0035)).toBe('0.35%');
    expect(percent(0.001)).toBe('0.10%');
    expect(percent(0.00027)).toBe('0.027%');
    expect(percent(0.0000123)).toBe('0.0012%');
    expect(percent(0.000000004)).toBe('<0.001%');
  });
  it('zero is "0%", unknown is "—"', () => {
    expect(percent(0)).toBe('0%');
    expect(percent(engagementRate({ views: 5000, likes: 0 }))).toBe('0%');
    expect(percent(null)).toBe('—');
    expect(percent(undefined)).toBe('—');
    expect(percent(Number.NaN)).toBe('—');
    expect(percent(engagementRate({ views: 5000, likes: null }))).toBe('—');
  });
});

describe('Instagram profile counts', () => {
  it('reads posts, followers and following from a 2026 header with no list items, exact followers from the title', () => {
    const { doc, url } = load('instagram-profile-2026.html', 'https://www.instagram.com/made.up.geo/reels/');
    expect(readInstagramCreator(doc, url)).toEqual({ platform: 'instagram', handle: 'made.up.geo', followers: 266_973_206, following: 195, total_likes: null,
      video_count: 32_326, total_views: null, source: 'instagram_page' });
  });
  it('takes what the header hasn\'t shown yet from the page description', () => {
    const { doc, url } = load('instagram-profile-header-partial.html', 'https://www.instagram.com/made.up.geo/');
    expect(readInstagramCreator(doc, url)).toMatchObject({ followers: 266_973_206, following: 196, video_count: 32_000 });
  });
  it('never takes another profile\'s description', () => {
    const { doc, url } = load('instagram-profile-stale-meta.html', 'https://www.instagram.com/made.up.geo/');
    expect(readInstagramCreator(doc, url)).toMatchObject({ followers: 266_973_206, following: null, video_count: null });
  });
  it('reads header text that runs together, any case of k/m/b, and simple local digits', () => {
    expect(parseInstagramHeader('32,326 posts266m followers195 following')).toEqual({ posts: 32_326, followers: 266_000_000, following: 195 });
    expect(parseInstagramHeader('1.2K Posts 3.4M FOLLOWERS 2B following')).toEqual({ posts: 1200, followers: 3_400_000, following: 2_000_000_000 });
    expect(parseInstagramHeader('267M followers, 196 following, 32K posts – See Instagram photos')).toEqual({ posts: 32_000, followers: 267_000_000, following: 196 });
    // A number in the name or bio before the counts is not taken for one
    expect(parseInstagramHeader('Made-up Geo 1888 32,326 posts 266m followers 195 following')).toEqual({ posts: 32_326, followers: 266_000_000, following: 195 });
    expect(westernDigits('٣٢٬٣٢٦')).toBe('32,326');
    expect(parseInstagramHeader('۱۹۵ following')).toEqual({ posts: null, followers: null, following: 195 });
  });
});

describe('products listed once, with tidy names and links', () => {
  it('a YouTube shelf product and its description chip are one entry, without the address, status or shop in the name', () => {
    const { doc, url } = load('youtube-products-dupes.html', 'https://www.youtube.com/watch?v=mAdEuPvid91');
    const list = readYouTubeProducts(doc, url);
    expect(list.map((p) => [p.name, p.url])).toEqual([
      ['Made-up 1000 Lumens Focusing Aluminum Flashlight', 'https://www.madeupdepot.com/p/MadeUp-1000-Lumens-Focusing-Aluminum-Flashlight-91397/329846950'],
      ['Made-up Camp Lantern', 'https://www.madeupgear.shop/products/made-up-lantern?variant=42'],
      ['Made-up Camp Lantern Bag', 'https://www.madeupgear.shop/products/made-up-lantern-bag'],
    ]);
    expect(list[0]).toMatchObject({ price: { price: 24.97 }, merchant: 'Made-up Depot', source: 'youtube_page' });
    expect(list[1]!.merchant).toBe('Made-up Gear');
    expect(list.some((p) => /https?:|\.com\/|Unavailable|In stock/.test(p.name))).toBe(false);
  });
  it('Instagram tags of one product are one entry', () => {
    const { doc, url } = load('instagram-products-dupes.html', 'https://www.instagram.com/reel/CmAdEuP0091/');
    expect(readInstagramProducts(doc, url)).toEqual([
      { id: 'made-up-beauty.example.shop/products/made-up-night-cream', name: 'Made-up Night Cream', url: 'https://made-up-beauty.example.shop/products/made-up-night-cream',
        price: { price: 31.5, currency: 'AUD', text: 'A$31.50' }, merchant: 'Made Up Beauty', image: null, source: 'instagram_page' },
    ]);
  });
  it('drops click-tracking from product links but keeps what finds the product', () => {
    expect(cleanProductUrl('https://www.madeupdepot.com/p/Thing-91397/329846950?source=shoppingads&locale=en-US&fp=ggl&srsltid=AY6E'))
      .toBe('https://www.madeupdepot.com/p/Thing-91397/329846950');
    expect(cleanProductUrl('https://www.amazon.example/dp/B0MADEUP01?tag=madeup-20&gclid=x&gad_source=1&utm_medium=video'))
      .toBe('https://www.amazon.example/dp/B0MADEUP01?tag=madeup-20');
    expect(cleanProductUrl('https://made-up.example.shop/products/a?variant=42&source=newsletter-partner')).toBe('https://made-up.example.shop/products/a?variant=42&source=newsletter-partner');
  });
  it('tidies a name: addresses, stock words and the shop name go; a name that is only a status stays readable', () => {
    expect(cleanProductTitle('Made-up Torch In stock Made-up Depot https://madeupdepot.com/p/x', 'https://www.madeupdepot.com/p/x')).toEqual({ name: 'Made-up Torch', store: 'Made-up Depot' });
    expect(cleanProductTitle('Made-up Kettle (Sold out)')).toEqual({ name: 'Made-up Kettle', store: null });
    expect(cleanProductTitle('Made-up Blender Pro', 'https://www.amazon.example/dp/B0MADEUP02').name).toBe('Made-up Blender Pro');
    expect(cleanProductTitle('Unavailable').name).toBe('Unavailable');
  });
});

describe('a busy AI in plain words', () => {
  it('maps the busy code and raw Gemini statuses to one sentence', () => {
    expect(aiErrorMessage('anything', 'ai_busy')).toBe(AI_BUSY_TEXT);
    expect(aiErrorMessage('Gemini answered 503')).toBe(AI_BUSY_TEXT);
    expect(aiErrorMessage(new Error('Gemini answered 429'))).toBe(AI_BUSY_TEXT);
    expect(aiErrorMessage('No AI is ready yet. Add a free Gemini key or start Ollama in Settings. (Gemini (your key): The model is overloaded. Please try again later.)')).toBe(AI_BUSY_TEXT);
    expect(aiErrorMessage('The free AI is busy right now; try again in a minute')).toBe(AI_BUSY_TEXT);
    expect(friendlyError('Gemini answered 503')).toBe(AI_BUSY_TEXT);
  });
  it('keeps other messages as written (a daily limit, a wrong key, a missing title)', () => {
    expect(aiErrorMessage('Daily AI limit reached (20). Try again tomorrow.')).toBe('Daily AI limit reached (20). Try again tomorrow.');
    expect(aiErrorMessage('Gemini answered 400')).toBe('Gemini answered 400');
    expect(aiErrorMessage('Video unavailable')).toBe('Video unavailable');
    expect(aiErrorMessage('')).toBe('Something went wrong. Try again.');
  });
});
