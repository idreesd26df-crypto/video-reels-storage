// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { deflateRawSync } from 'node:zlib';

const store = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
vi.stubGlobal('navigator', { onLine: true, userAgent: 'test' });
vi.stubGlobal('history', { replaceState: vi.fn() });
vi.mock('../src/lib/client', () => ({
  loadWebConfig: () => ({ supabaseUrl: 'http://127.0.0.1:54321', anonKey: 'anon-made-up-key-000000' }),
  sb: () => ({ auth: { getSession: async () => ({ data: { session: { access_token: 'made-up-token' } } }) } }),
}));

const { enqueue, flushQueue, queued, saveLink, takeShared, embedUrl, OfflineError } = await import('../src/lib/phone');
const { linkPreview } = await import('../src/lib/links');
const { readZipTexts } = await import('../src/lib/unzip');
const { playlistId } = await import('../src/pages/PhoneSettings');

beforeEach(() => store.clear());

describe('saving from the phone', () => {
  it('sends the save to the quick-save function with the member\'s login', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ status: 'saved', message: 'Saved to the Inbox in Made Up' }), { status: 200 }));
    const r = await saveLink({ text: 'https://youtu.be/abcdefghijk', client_id: 'c1' }, f as unknown as typeof fetch);
    expect(r.message).toMatch(/Saved/);
    const [url, init] = f.mock.calls[0]! as unknown as [string, RequestInit];
    expect(url).toBe('http://127.0.0.1:54321/functions/v1/quick-save');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer made-up-token');
  });
  it('keeps saves made with no connection and sends them later, once each', async () => {
    enqueue({ text: 'https://youtu.be/abcdefghijk', client_id: 'a' });
    enqueue({ text: 'https://youtu.be/abcdefghijk', client_id: 'a' });
    enqueue({ text: 'https://youtu.be/bbbbbbbbbbb', client_id: 'b' });
    expect(queued()).toHaveLength(2);
    const down = vi.fn(async () => { throw new TypeError('network'); });
    expect(await flushQueue(down as unknown as typeof fetch)).toEqual({ sent: 0, failed: [] });
    expect(queued()).toHaveLength(2);
    const up = vi.fn(async () => new Response('{"status":"saved"}', { status: 200 }));
    expect(await flushQueue(up as unknown as typeof fetch)).toEqual({ sent: 2, failed: [] });
    expect(queued()).toHaveLength(0);
  });
  it('drops a queued save the server refuses for good, and says why', async () => {
    enqueue({ text: 'not a video', client_id: 'x' });
    const refuse = vi.fn(async () => new Response('{"error":"No TikTok, Instagram or YouTube video link found"}', { status: 400 }));
    const r = await flushQueue(refuse as unknown as typeof fetch);
    expect(r.failed[0]).toMatch(/No TikTok/);
    expect(queued()).toHaveLength(0);
  });
  it('treats a phone with no signal as offline', async () => {
    vi.stubGlobal('navigator', { onLine: false, userAgent: 'test' });
    await expect(saveLink({ text: 'x', client_id: 'z' })).rejects.toBeInstanceOf(OfflineError);
    vi.stubGlobal('navigator', { onLine: true, userAgent: 'test' });
  });
});

describe('what a Share hands the app', () => {
  it('reads the Android share target\'s fields', () => {
    const loc = { search: '?share_title=Look&share_text=Watch%20https%3A%2F%2Fvm.tiktok.com%2FZM1%2F', pathname: '/', hash: '' } as unknown as Location;
    expect(takeShared(loc)).toEqual({ text: 'Watch https://vm.tiktok.com/ZM1/ Look' });
    expect(takeShared({ search: '', pathname: '/', hash: '' } as unknown as Location)).toBeNull();
  });
  it('says what kind of link was pasted', () => {
    expect(linkPreview('https://youtube.com/shorts/abcdefghijk')).toBe('YouTube Short');
    expect(linkPreview('check https://vm.tiktok.com/ZMabc/')).toBe('TikTok share link');
    expect(linkPreview('https://www.instagram.com/reel/Cmadeup1/')).toBe('Instagram Reel or post');
    expect(linkPreview('hello')).toBeNull();
  });
  it('builds embeds only from official embed pages and clean IDs', () => {
    expect(embedUrl({ platform: 'youtube', platform_id: 'abcdefghijk' })).toBe('https://www.youtube-nocookie.com/embed/abcdefghijk?playsinline=1');
    expect(embedUrl({ platform: 'tiktok', platform_id: '7400000000000000001' })).toBe('https://www.tiktok.com/embed/v2/7400000000000000001');
    expect(embedUrl({ platform: 'youtube', platform_id: '"><script>' })).toBeNull();
  });
  it('reads a playlist link or ID', () => {
    expect(playlistId('https://www.youtube.com/playlist?list=PLmadeup000000001')).toBe('PLmadeup000000001');
    expect(playlistId('PLmadeup000000001')).toBe('PLmadeup000000001');
    expect(playlistId('not a playlist!')).toBeNull();
  });
});

describe('reading a data download zip in the browser', () => {
  it('finds the JSON files inside, compressed or not', async () => {
    const files = [
      { name: 'TikTok/user_data.json', data: Buffer.from('{"Favorite Videos":[{"Link":"https://www.tiktok.com/@a/video/7400000000000000021/"}]}'), deflate: true },
      { name: 'readme.txt', data: Buffer.from('made-up readme'), deflate: false },
      { name: 'media/clip.mp4', data: Buffer.from('ignored'), deflate: false },
    ];
    const zip = makeZip(files);
    const out = await readZipTexts(zip.buffer.slice(zip.byteOffset, zip.byteOffset + zip.byteLength) as ArrayBuffer);
    expect(out.map((o) => o.name)).toEqual(['TikTok/user_data.json', 'readme.txt']);
    expect(out[0]!.text).toContain('7400000000000000021');
  });
});

function makeZip(files: { name: string; data: Buffer; deflate: boolean }[]): Buffer {
  const locals: Buffer[] = []; const centrals: Buffer[] = []; let offset = 0;
  for (const f of files) {
    const body = f.deflate ? deflateRawSync(f.data) : f.data; const name = Buffer.from(f.name);
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(f.deflate ? 8 : 0, 8);
    local.writeUInt32LE(body.length, 18); local.writeUInt32LE(f.data.length, 22); local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(f.deflate ? 8 : 0, 10);
    central.writeUInt32LE(body.length, 20); central.writeUInt32LE(f.data.length, 24); central.writeUInt16LE(name.length, 28); central.writeUInt32LE(offset, 42);
    locals.push(local, name, body); centrals.push(central, name); offset += 30 + name.length + body.length;
  }
  const cd = Buffer.concat(centrals); const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}
