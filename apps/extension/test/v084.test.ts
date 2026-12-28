// 0.8.4: several products ticked on one page, Add product by hand, and the words shown after saving. Made-up data only.
import 'fake-indexeddb/auto';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { Service } from '../lib/service';
import { QueueDB } from '../lib/queue';
import { memoryKV } from '../lib/storage';
import { saveConfig } from '../lib/config';
import { byHandProduct, productInput, productMeta, productsButtonLabel, productsResultText } from '../lib/product-page';

// Made-up ids and data only
const LIB = '11111111-1111-4111-8111-111111111111';
const VID = '22222222-2222-4222-8222-222222222222';
const PID = '44444444-4444-4444-8444-444444444444';

function fake(rpcAnswer: { data?: unknown; error?: { message: string } | null }, role = 'editor') {
  const rpc = vi.fn(async () => ({ data: rpcAnswer.data ?? null, error: rpcAnswer.error ?? null }));
  const client: any = {
    auth: { getUser: async () => ({ data: { user: { id: 'user-1' } } }), getSession: async () => ({ data: { session: { user: { id: 'user-1' }, access_token: 't' } } }) },
    from: (t: string) => (t === 'library_members' ? { select: () => ({ eq: async () => ({ data: [{ role, libraries: { id: LIB, name: 'Made-up library' } }], error: null }) }) } : null),
    rpc,
  };
  return { client, rpc };
}

let db: QueueDB; let kv: ReturnType<typeof memoryKV>;
beforeEach(async () => {
  db = new QueueDB(`v084-${Math.random()}`); await db.open();
  kv = memoryKV();
  await saveConfig(kv, { supabaseUrl: 'https://abcd1234.supabase.co', anonKey: 'x'.repeat(40), defaultLibraryId: LIB });
});


const read = { platform: 'youtube' as const, platform_id: 'mAdEuPvid01', format: 'long' as const, url: 'https://www.youtube.com/watch?v=mAdEuPvid01' };
const lamp = { name: 'Made-up Lamp', url: 'https://amzn.to/3MaDeUp?utm_source=yt', price_text: null, price: null, currency: null, shop_name: '  Amazon ', source: 'youtube_description' as const };
const riser = { name: 'Walnut Riser', url: 'https://made-up-store.myshopify.com/products/walnut-riser', price_text: '$49.99', price: 49.99, currency: null, shop_name: 'Made-up Store', source: 'youtube_page' as const };

describe('Service: several products from one page', () => {
  it('saves the video once, then each product, linked to it, with its shop and how it was read', async () => {
    const f = fake({ data: { product_id: PID, created: true, linked: true } });
    const s = new Service(kv, db, () => f.client);
    const save = vi.spyOn(s, 'save').mockResolvedValue({ ok: true, status: 'saved', libraryName: 'Made-up library', videoId: VID, libraryId: LIB, canEdit: true });
    const r = await s.saveProducts({ products: [riser, lamp], read });
    expect(save).toHaveBeenCalledTimes(1);
    expect(f.rpc).toHaveBeenCalledTimes(2);
    expect((f.rpc.mock.calls[1] as any)[1].p).toEqual({ library_id: LIB, name: 'Made-up Lamp', url: 'https://amzn.to/3MaDeUp', video_id: VID, price_text: null, price: null, currency: null, shop_name: 'Amazon', source: 'youtube_description' });
    expect(r).toEqual({ ok: true, libraryName: 'Made-up library', linked: true, note: undefined, results: [{ ok: true, productId: PID, created: true }, { ok: true, productId: PID, created: true }] });
  });
  it('a bad product among good ones is reported on its own line; the others still save', async () => {
    const f = fake({ data: { product_id: PID, created: false, linked: true } });
    const r = await new Service(kv, db, () => f.client).saveProducts({ products: [riser, { name: 'x', url: 'javascript:alert(1)' }], video_id: VID });
    expect(r).toMatchObject({ ok: true, results: [{ ok: true, created: false }, { ok: false, error: 'This product link is not a web link' }] });
    expect(f.rpc).toHaveBeenCalledTimes(1);
  });
  it('nothing savable: says why, and the video is not saved for nothing', async () => {
    const f = fake({});
    const s = new Service(kv, db, () => f.client);
    const save = vi.spyOn(s, 'save');
    expect(await s.saveProducts({ products: [{ name: '  ', url: null }], read })).toEqual({ ok: false, error: 'This product has no name to save' });
    expect(await s.saveProducts({ products: [], read })).toEqual({ ok: false, error: 'No product to save' });
    expect(save).not.toHaveBeenCalled();
  });
});

describe('Products panel words', () => {
  it('counts what the page shows', () => {
    expect(productsButtonLabel([1, 2, 3])).toBe('Products (3)');
    expect(productsButtonLabel([])).toBe('Products (0)');
  });
  it('turns a product read from the page into what save_product gets', () => {
    expect(productInput({ id: 'x', name: 'Made-up Fan', url: '', price: { price: 14.99, currency: 'GBP', text: '£14.99' }, merchant: 'Made Up Gadgets', source: 'youtube_page' }))
      .toEqual({ name: 'Made-up Fan', url: null, price_text: '£14.99', price: 14.99, currency: 'GBP', shop_name: 'Made Up Gadgets', source: 'youtube_page' });
    expect(productMeta({ id: 'x', name: 'n', url: 'https://amzn.to/x', price: null, merchant: 'Amazon', source: 'youtube_description' })).toBe('Amazon · link in the description');
    expect(productMeta({ id: 'x', name: 'n', url: '', price: null })).toBe('');
  });
  it('checks a product typed by hand', () => {
    expect(byHandProduct({ name: ' Made-up  Ring Light ', url: '', price: '' })).toEqual({ name: 'Made-up Ring Light', url: null, price_text: null, price: null, currency: null, shop_name: null, source: 'by_hand' });
    expect(byHandProduct({ name: '', url: 'https://shop.example.com/products/made-up-ring-light', price: '19,99' }))
      .toMatchObject({ name: 'Made up ring light', url: 'https://shop.example.com/products/made-up-ring-light', price: 19.99, price_text: '19,99' });
    expect(byHandProduct({ name: '', url: '', price: '' })).toEqual({ error: "Type the product's name" });
    expect(byHandProduct({ name: '', url: 'https://amzn.to/x', price: '' })).toEqual({ error: "Type the product's name (the link has no words to use)" });
    expect(byHandProduct({ name: 'x', url: 'javascript:alert(1)', price: '' })).toMatchObject({ error: expect.stringMatching(/https/) });
    expect(byHandProduct({ name: 'x', url: '', price: 'cheap' })).toEqual({ error: 'The price should look like $19.99 or 19.99' });
  });
  it('says plainly what happened', () => {
    expect(productsResultText({ ok: true, libraryName: 'viral', linked: true, results: [{ ok: true, productId: 'a', created: true }, { ok: true, productId: 'b', created: true }] }))
      .toEqual({ ok: true, text: 'Saved 2 products in viral, linked to this video' });
    expect(productsResultText({ ok: true, libraryName: 'viral', linked: false, note: 'The video is waiting to send, so the product is saved without it for now', results: [{ ok: true, productId: 'a', created: false }] }))
      .toEqual({ ok: true, text: '1 already in Products in viral. The video is waiting to send, so the product is saved without it for now' });
    expect(productsResultText({ ok: true, libraryName: 'viral', linked: true, results: [{ ok: false, error: 'Made-up refusal' }] }))
      .toEqual({ ok: false, text: "1 couldn't be saved (Made-up refusal)" });
    expect(productsResultText({ ok: false, error: 'Signed out' })).toEqual({ ok: false, text: "Couldn't save: Signed out" });
  });
});

import { memberFrom } from '../lib/account';
describe('the signed-in account says how it signs in', () => {
  it('reads Google or email from the login, and keeps it', () => {
    expect(memberFrom({ id: 'u-1', email: 'sam@example.com', user_metadata: { full_name: 'Sam Demo' }, app_metadata: { provider: 'google' } }))
      .toEqual({ id: 'u-1', email: 'sam@example.com', name: 'Sam Demo', provider: 'google' });
    expect(memberFrom({ id: 'u-2', email: 'made.up@example.com', app_metadata: { provider: 'email' } })).toEqual({ id: 'u-2', email: 'made.up@example.com', name: null, provider: 'email' });
    // The member the extension keeps for itself reads back the same
    expect(memberFrom({ id: 'u-1', email: 'sam@example.com', name: 'Sam Demo', provider: 'google' })).toEqual({ id: 'u-1', email: 'sam@example.com', name: 'Sam Demo', provider: 'google' });
    expect(memberFrom({ id: 'u-3', email: null, app_metadata: { provider: '<script>' } })).toEqual({ id: 'u-3', email: null, name: null });
  });
});
