import 'fake-indexeddb/auto';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { Service } from '../lib/service';
import { QueueDB } from '../lib/queue';
import { memoryKV } from '../lib/storage';
import { saveConfig } from '../lib/config';
import { productButtonLabel } from '../lib/product-page';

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
  db = new QueueDB(`v08-${Math.random()}`); await db.open();
  kv = memoryKV();
  await saveConfig(kv, { supabaseUrl: 'https://abcd1234.supabase.co', anonKey: 'x'.repeat(40), defaultLibraryId: LIB });
});

describe('Service: save a product the page shows', () => {
  const product = { name: '  Made-up Mini   Blender ', url: 'https://www.tiktok.com/view/product/1729384756123456789?region=US&utm_source=copy', price_text: '$19.99', price: 19.99, currency: null };
  it('saves it in the default library, linked to the video already saved, with a clean link', async () => {
    const f = fake({ data: { product_id: PID, created: true, linked: true } });
    const r = await new Service(kv, db, () => f.client).saveProduct({ product, video_id: VID });
    expect(r).toEqual({ ok: true, productId: PID, created: true, linked: true, libraryName: 'Made-up library', note: undefined });
    expect(f.rpc).toHaveBeenCalledWith('save_product', { p: { library_id: LIB, name: 'Made-up Mini Blender', url: 'https://www.tiktok.com/view/product/1729384756123456789',
      video_id: VID, price_text: '$19.99', price: '19.99', currency: null, shop_name: null, source: null } });
  });
  it('saves the video first when it is not in the library yet, then links the product to it', async () => {
    const f = fake({ data: { product_id: PID, created: false, linked: true } });
    const s = new Service(kv, db, () => f.client);
    const save = vi.spyOn(s, 'save').mockResolvedValue({ ok: true, status: 'saved', libraryName: 'Made-up library', videoId: VID, libraryId: LIB, canEdit: true });
    const read = { platform: 'tiktok' as const, platform_id: '7300000000000000001', format: 'short' as const, url: 'https://www.tiktok.com/@madeup/video/7300000000000000001' };
    const r = await s.saveProduct({ product, read });
    expect(save).toHaveBeenCalledWith({ read, library_id: LIB });
    expect(r).toMatchObject({ ok: true, linked: true });
    expect((f.rpc.mock.calls[0] as any)[1].p.video_id).toBe(VID);
  });
  it('still saves the product when the video can only be sent later, and says so', async () => {
    const f = fake({ data: { product_id: PID, created: true, linked: false } });
    const s = new Service(kv, db, () => f.client);
    vi.spyOn(s, 'save').mockResolvedValue({ ok: true, status: 'queued', libraryName: 'Made-up library' });
    const r = await s.saveProduct({ product, read: { platform: 'tiktok', platform_id: '1', format: 'short', url: 'https://www.tiktok.com/@m/video/1' } });
    expect(r).toMatchObject({ ok: true, linked: false, note: expect.stringMatching(/waiting/) });
    expect((f.rpc.mock.calls[0] as any)[1].p.video_id).toBeNull();
  });
  it('refuses viewers, nameless products and links that are not web links, before asking the library', async () => {
    const viewer = fake({}, 'viewer');
    expect(await new Service(kv, db, () => viewer.client).saveProduct({ product })).toMatchObject({ ok: false, error: expect.stringMatching(/view/) });
    const f = fake({});
    const s = new Service(kv, db, () => f.client);
    expect(await s.saveProduct({ product: { name: '   ', url: null } })).toMatchObject({ ok: false });
    expect(await s.saveProduct({ product: { name: 'x', url: 'javascript:alert(1)' } })).toMatchObject({ ok: false, error: expect.stringMatching(/web link/) });
    expect(f.rpc).not.toHaveBeenCalled();
  });
  it('explains when the database update is missing', async () => {
    const f = fake({ error: { message: 'Could not find the function public.save_product(p) in the schema cache' } });
    expect(await new Service(kv, db, () => f.client).saveProduct({ product })).toMatchObject({ ok: false, error: expect.stringMatching(/0\.8 database update/) });
  });
});

describe('page button for products', () => {
  it('names one product, or counts several', () => {
    expect(productButtonLabel([{ name: 'Made-up Mini Blender Bottle 380ml with a very long name indeed' } as any])).toBe('Save product: Made-up Mini Blender Bottle…');
    expect(productButtonLabel([{ name: 'A' } as any, { name: 'B' } as any])).toBe('Save a product (2 on this video)');
    expect(productButtonLabel([])).toBe('');
  });
});

describe('background timers', () => {
  it('makes again only the timers Chrome dropped (after a browser restart), never doubling one', async () => {
    const { ensureAlarms } = await import('../lib/alarms');
    const have = new Map<string, unknown>([['vl-flush', {}], ['vl-jobs', {}]]);
    const api = { get: vi.fn(async (n: string) => (have.has(n) ? { name: n } : undefined)), create: vi.fn((n: string, info: unknown) => { have.set(n, info); }) };
    expect(await ensureAlarms(api)).toEqual(['vl-alerts']);
    expect(api.create).toHaveBeenCalledWith('vl-alerts', { periodInMinutes: 30, delayInMinutes: 1 });
    expect(await ensureAlarms(api)).toEqual([]);
    expect(api.create).toHaveBeenCalledTimes(1);
  });
});
