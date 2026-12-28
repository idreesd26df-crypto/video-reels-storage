import { describe, expect, it } from 'vitest';
import { pastedProduct } from '../src/lib/products';

// Made-up products only
describe('pasting a product', () => {
  it('cleans the link and guesses a name from its words when none is typed', () => {
    expect(pastedProduct({ name: '', url: 'https://shop.example.com/products/portable-juicer-cup?variant=2&utm_source=tt' }))
      .toEqual({ name: 'Portable juicer cup', url: 'https://shop.example.com/products/portable-juicer-cup?variant=2', price_text: null, price: null, currency: null, shop_name: 'Example' });
  });
  it('keeps a typed name and reads a price written like a shop writes it', () => {
    expect(pastedProduct({ name: '  Made-up   blender ', url: 'https://www.tiktok.com/view/product/1729384756123456789?region=US', price: 'A$24.95' }))
      .toEqual({ name: 'Made-up blender', url: 'https://www.tiktok.com/view/product/1729384756123456789', price_text: 'A$24.95', price: 24.95, currency: 'AUD', shop_name: 'TikTok Shop' });
    expect(pastedProduct({ name: 'Made-up fan', url: '', price: '19.5' })).toMatchObject({ url: null, price: 19.5, price_text: '19.5' });
  });
  it('says what is missing or wrong', () => {
    expect(pastedProduct({ name: '', url: '' })).toEqual({ error: 'Paste a product link or type a name' });
    expect(pastedProduct({ name: '', url: 'https://www.tiktok.com/view/product/1729384756123456789' })).toMatchObject({ error: expect.stringMatching(/Type the product/) });
    expect(pastedProduct({ name: 'x', url: 'javascript:alert(1)' })).toMatchObject({ error: expect.stringMatching(/https/) });
    expect(pastedProduct({ name: 'x', url: '', price: 'cheap' })).toMatchObject({ error: expect.stringMatching(/price/) });
  });
});

// 0.8.4: YouTube and Instagram product links, and the video a product was found in
import { sourceLabel, splitPasted } from '../src/lib/products';
describe('pasting from YouTube and Instagram', () => {
  it('reads YouTube and Instagram redirect links from their own address', () => {
    expect(pastedProduct({ name: '', url: 'https://www.youtube.com/redirect?event=video_description&q=https%3A%2F%2Fmade-up.myshopify.com%2Fproducts%2Fwalnut-monitor-riser%3Futm_source%3Dyt&v=mAdEuPvid01' }))
      .toEqual({ name: 'Walnut monitor riser', url: 'https://made-up.myshopify.com/products/walnut-monitor-riser', price_text: null, price: null, currency: null, shop_name: 'Made up' });
    expect(pastedProduct({ name: 'Made-up serum', url: 'https://l.instagram.com/?u=https%3A%2F%2Fwww.amazon.example%2Fdp%2FB0MADEUP01&e=AT0' }))
      .toMatchObject({ name: 'Made-up serum', url: 'https://www.amazon.example/dp/B0MADEUP01' });
  });
  it('a video link is not a product: it says where to put it', () => {
    expect(pastedProduct({ name: 'x', url: 'https://www.youtube.com/shorts/mAdEuPsh001' })).toEqual({ error: 'That is a video link. Put it under "Found in video" and paste the product\'s own link here.' });
  });
  it('splits a copied description into the product link and the video it came from', () => {
    const text = 'Lamp from this short https://youtube.com/shorts/mAdEuPsh001?si=x grab it: https://www.youtube.com/redirect?q=https%3A%2F%2Famzn.to%2F3MaDeUp';
    expect(splitPasted(text)).toEqual({ productUrl: 'https://amzn.to/3MaDeUp', video: expect.objectContaining({ platform: 'youtube', platform_id: 'mAdEuPsh001', format: 'short' }) });
    expect(splitPasted('https://www.instagram.com/reel/CmAdEuP0001/')).toEqual({ productUrl: null, video: expect.objectContaining({ platform: 'instagram', platform_id: 'CmAdEuP0001' }) });
    expect(splitPasted('no links here')).toEqual({ productUrl: null, video: null });
  });
  it('names where a product was found', () => {
    expect(sourceLabel('youtube_page')).toBe('YouTube product list');
    expect(sourceLabel('instagram_page')).toBe('Instagram product tag');
    expect(sourceLabel('youtube_description')).toBe('YouTube description link');
    expect(sourceLabel(null)).toBeNull();
    expect(sourceLabel('something-else')).toBeNull();
  });
});
