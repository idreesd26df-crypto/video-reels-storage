import { describe, expect, it } from 'vitest';
import { pastedProduct } from '../src/lib/products';

// Made-up products only
describe('pasting a product', () => {
  it('cleans the link and guesses a name from its words when none is typed', () => {
    expect(pastedProduct({ name: '', url: 'https://shop.example.com/products/portable-juicer-cup?variant=2&utm_source=tt' }))
      .toEqual({ name: 'Portable juicer cup', url: 'https://shop.example.com/products/portable-juicer-cup?variant=2', price_text: null, price: null, currency: null });
  });
  it('keeps a typed name and reads a price written like a shop writes it', () => {
    expect(pastedProduct({ name: '  Made-up   blender ', url: 'https://www.tiktok.com/view/product/1729384756123456789?region=US', price: 'A$24.95' }))
      .toEqual({ name: 'Made-up blender', url: 'https://www.tiktok.com/view/product/1729384756123456789', price_text: 'A$24.95', price: 24.95, currency: 'AUD' });
    expect(pastedProduct({ name: 'Made-up fan', url: '', price: '19.5' })).toMatchObject({ url: null, price: 19.5, price_text: '19.5' });
  });
  it('says what is missing or wrong', () => {
    expect(pastedProduct({ name: '', url: '' })).toEqual({ error: 'Paste a product link or type a name' });
    expect(pastedProduct({ name: '', url: 'https://www.tiktok.com/view/product/1729384756123456789' })).toMatchObject({ error: expect.stringMatching(/Type the product/) });
    expect(pastedProduct({ name: 'x', url: 'javascript:alert(1)' })).toMatchObject({ error: expect.stringMatching(/https/) });
    expect(pastedProduct({ name: 'x', url: '', price: 'cheap' })).toMatchObject({ error: expect.stringMatching(/price/) });
  });
});
