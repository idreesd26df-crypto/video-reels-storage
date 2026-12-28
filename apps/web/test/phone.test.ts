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

const { saveLink, takeShared, embedUrl, OfflineError, TransientError, RefusedError, AuthError, takeLegacyQueue, storedAccessToken } = await import('../src/lib/phone');
const { linkPreview } = await import('../src/lib/links');
const { readZipTexts } = await import('../src/lib/unzip');
const { playlistId } = await import('../src/pages/PhoneSettings');

beforeEach(() => store.clear());
/** A share link: these go through quick-save (full video links go straight to the database, see v083-save.test.ts). */
const SHORT = 'https://vm.tiktok.com/ZMmadeup1/';

describe('saving from the phone', () => {
  it('sends a share link to the quick-save function with the member\'s login', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ status: 'saved', message: 'Saved to the Inbox in Made Up' }), { status: 200 }));
    const r = await saveLink({ text: 'https://vm.tiktok.com/ZMmadeup1/', client_id: 'c1' }, f as unknown as typeof fetch);
    expect(r.message).toMatch(/Saved/);
    const [url, init] = f.mock.calls[0]! as unknown as [string, RequestInit];
    expect(url).toBe('http://127.0.0.1:54321/functions/v1/quick-save');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer made-up-token');
  });
  it('hands over saves queued by older versions once', () => {
    store.set('vl-offline-saves', JSON.stringify([{ text: 'https://youtu.be/abcdefghijk', client_id: 'a' }]));
    expect(takeLegacyQueue()).toHaveLength(1);
    expect(takeLegacyQueue()).toHaveLength(0);
  });
  it('sorts server answers into retry-later and refused-for-good', async () => {
    const answer = (status: number, body: object) => vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
    await expect(saveLink({ text: SHORT, client_id: 'r' }, answer(400, { error: 'No TikTok, Instagram or YouTube video link found' }))).rejects.toBeInstanceOf(RefusedError);
    await expect(saveLink({ text: SHORT, client_id: 'r' }, answer(422, { error: 'TikTok didn\'t open this share link in time.' }))).rejects.toThrow(/in time/);
    await expect(saveLink({ text: SHORT, client_id: 'r' }, answer(503, { error: 'slow' }))).rejects.toBeInstanceOf(TransientError);
    await expect(saveLink({ text: SHORT, client_id: 'r' }, answer(429, {}))).rejects.toBeInstanceOf(TransientError);
    await expect(saveLink({ text: SHORT, client_id: 'r' }, answer(401, { error: 'login required' }))).rejects.toBeInstanceOf(AuthError);
    // A 200 with a cut-off body is not a save yet
    await expect(saveLink({ text: SHORT, client_id: 'r' }, answer(200, {}))).rejects.toBeInstanceOf(TransientError);
  });
  it('gives up on a request that hangs, so the save can be retried', async () => {
    const hang = vi.fn((_u: string, init: RequestInit) => new Promise<Response>((_, reject) => init.signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))));
    const t0 = Date.now();
    await expect(saveLink({ text: SHORT, client_id: 'h' }, hang as unknown as typeof fetch, 50)).rejects.toThrow(/too long/);
    expect(Date.now() - t0).toBeLessThan(2000);
  });
  it('a network failure counts as offline', async () => {
    const down = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    await expect(saveLink({ text: SHORT, client_id: 'n' }, down as unknown as typeof fetch)).rejects.toBeInstanceOf(OfflineError);
  });
  it('reads the stored login directly when it is still good', () => {
    const now = Date.parse('2026-12-27T10:00:00Z');
    store.set('sb-127-auth-token', JSON.stringify({ access_token: 'made-up-stored', expires_at: now / 1000 + 600 }));
    expect(storedAccessToken(now)).toBe('made-up-stored');
    store.set('sb-127-auth-token', JSON.stringify({ access_token: 'made-up-stored', expires_at: now / 1000 + 10 }));
    expect(storedAccessToken(now)).toBeNull();
    store.set('sb-127-auth-token', 'junk');
    expect(storedAccessToken(now)).toBeNull();
  });
  it('treats a phone with no signal as offline', async () => {
    vi.stubGlobal('navigator', { onLine: false, userAgent: 'test' });
    await expect(saveLink({ text: SHORT, client_id: 'z' })).rejects.toBeInstanceOf(OfflineError);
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
