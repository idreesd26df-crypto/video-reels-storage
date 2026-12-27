import { describe, it, expect } from 'vitest';
import { findLink, isShortLink, parseVideoLink, readSharedLink, resolveShortLink, linksFromExport, allowedHost } from './links';
import { encryptPayload, vapidAuth, b64u, fromB64u, sendPush, knownPushService } from './webpush';

describe('reading shared links', () => {
  it('finds the link inside shared text', () => {
    expect(findLink('Look at this! https://vm.tiktok.com/ZMmadeup1/ so good')).toBe('https://vm.tiktok.com/ZMmadeup1/');
    expect(findLink('youtu.be/dQw4w9WgXcQ?si=abc.')).toBe('https://youtu.be/dQw4w9WgXcQ?si=abc');
    expect(findLink('no link here')).toBeNull();
  });
  it('turns each platform\'s link into the library form and drops tracking parts', () => {
    expect(parseVideoLink('https://youtu.be/dQw4w9WgXcQ?si=track')).toMatchObject({ platform: 'youtube', platform_id: 'dQw4w9WgXcQ', format: 'long', guessedFormat: true, url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' });
    expect(parseVideoLink('https://m.youtube.com/shorts/abcdefghijk?feature=share')).toMatchObject({ format: 'short', url: 'https://www.youtube.com/shorts/abcdefghijk', guessedFormat: false });
    expect(parseVideoLink('https://www.tiktok.com/@made.up_creator/video/7400000000000000001?_t=x&_r=1')).toMatchObject({ platform: 'tiktok', platform_id: '7400000000000000001', url: 'https://www.tiktok.com/@made.up_creator/video/7400000000000000001' });
    expect(parseVideoLink('https://www.instagram.com/reel/Cmadeup123/?igsh=abc')).toMatchObject({ platform: 'instagram', platform_id: 'Cmadeup123', url: 'https://www.instagram.com/reel/Cmadeup123/' });
    expect(parseVideoLink('https://www.instagram.com/made.up/reel/Cmadeup123/')).toMatchObject({ platform_id: 'Cmadeup123' });
    expect(parseVideoLink('https://www.instagram.com/p/Bmadeup456/')?.url).toBe('https://www.instagram.com/p/Bmadeup456/');
  });
  it('refuses what is not a video page', () => {
    expect(parseVideoLink('https://www.tiktok.com/@made.up/photo/7400000000000000001')).toBeNull();
    expect(parseVideoLink('https://www.youtube.com/@madeupchannel')).toBeNull();
    expect(parseVideoLink('https://evil.example.com/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(parseVideoLink('https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(parseVideoLink('javascript:alert(1)')).toBeNull();
    expect(allowedHost('file:///etc/passwd')).toBe(false);
  });
  it('knows which links only redirect', () => {
    expect(isShortLink('https://vm.tiktok.com/ZMmadeup1/')).toBe(true);
    expect(isShortLink('https://www.tiktok.com/t/ZTmadeup/')).toBe(true);
    expect(isShortLink('https://www.instagram.com/share/reel/BAmadeup/')).toBe(true);
    expect(isShortLink('https://youtu.be/dQw4w9WgXcQ')).toBe(false);
  });
  it('follows a short link only through the allowed sites', async () => {
    const hops: Record<string, string> = {
      'https://vm.tiktok.com/ZMmadeup1/': 'https://www.tiktok.com/@made.up/video/7400000000000000009?_r=1',
      'https://vm.tiktok.com/ZMevil/': 'https://evil.example.com/steal',
    };
    const fake = (async (u: string) => new Response(null, { status: 301, headers: { location: hops[u] ?? '' } })) as unknown as typeof fetch;
    expect(await resolveShortLink('https://vm.tiktok.com/ZMmadeup1/', fake)).toBe('https://www.tiktok.com/@made.up/video/7400000000000000009?_r=1');
    expect(await resolveShortLink('https://vm.tiktok.com/ZMevil/', fake)).toBeNull();
    const v = await readSharedLink({ text: 'watch https://vm.tiktok.com/ZMmadeup1/' }, fake);
    expect(v).toMatchObject({ platform: 'tiktok', platform_id: '7400000000000000009' });
  });
  it('reads every video link from a data download, once each', () => {
    const tiktok = JSON.stringify({ Activity: { 'Favorite Videos': { FavoriteVideoList: [
      { Date: '2026-12-01 10:00:00', Link: 'https://www.tiktokv.com/share/video/7400000000000000011/' },
      { Date: '2026-12-02 10:00:00', Link: 'https://www.tiktok.com/@made.up/video/7400000000000000012/' },
      { Date: '2026-12-03 10:00:00', Link: 'https://www.tiktok.com/@made.up/video/7400000000000000012/' },
    ] } } });
    const got = linksFromExport(tiktok);
    expect(got.map((v) => v.platform_id)).toEqual(['7400000000000000011', '7400000000000000012']);
    const ig = '{"saved_saved_media":[{"string_map_data":{"Saved on":{"href":"https:\\/\\/www.instagram.com\\/reel\\/Cmadeup789\\/"}}}]}';
    expect(linksFromExport(ig).map((v) => v.platform_id)).toEqual(['Cmadeup789']);
  });
});

// Decrypts like a browser would, to prove the message format is right (RFC 8291)
async function decrypt(body: Uint8Array, uaPriv: CryptoKey, uaPub: Uint8Array, authSecret: Uint8Array) {
  const salt = body.slice(0, 16); const idlen = body[20]; const asPub = body.slice(21, 21 + idlen); const cipher = body.slice(21 + idlen);
  const hk = async (s: Uint8Array, ikm: Uint8Array, info: string | Uint8Array, n: number) => {
    const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
    return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: s, info: typeof info === 'string' ? new TextEncoder().encode(info) : info }, k, n * 8));
  };
  const asKey = await crypto.subtle.importKey('raw', asPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: asKey }, uaPriv, 256));
  const info = new Uint8Array([...new TextEncoder().encode('WebPush: info\0'), ...uaPub, ...asPub]);
  const ikm = await hk(authSecret, shared, info, 32);
  const cek = await hk(salt, ikm, 'Content-Encoding: aes128gcm\0', 16);
  const nonce = await hk(salt, ikm, 'Content-Encoding: nonce\0', 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, key, cipher));
  expect(plain[plain.length - 1]).toBe(2);
  return new TextDecoder().decode(plain.slice(0, -1));
}

describe('Web Push', () => {
  it('encrypts a message that the subscribed browser can read', async () => {
    const ua = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair;
    const uaPub = new Uint8Array(await crypto.subtle.exportKey('raw', ua.publicKey));
    const authSecret = crypto.getRandomValues(new Uint8Array(16));
    const body = await encryptPayload({ endpoint: 'https://push.example.com/x', p256dh: b64u(uaPub), auth: b64u(authSecret) }, new TextEncoder().encode('{"title":"Made up"}'));
    expect(new DataView(body.buffer).getUint32(16)).toBe(4096);
    expect(await decrypt(body, ua.privateKey, uaPub, authSecret)).toBe('{"title":"Made up"}');
  });
  it('signs a VAPID token that checks out with the public key', async () => {
    const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']) as CryptoKeyPair;
    const pub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
    const d = (await crypto.subtle.exportKey('jwk', kp.privateKey)).d!;
    const h = await vapidAuth('https://fcm.googleapis.com/fcm/send/made-up', { publicKey: b64u(pub), privateKey: d, subject: 'mailto:nobody@example.com' }, 1_800_000_000);
    const [, token, k] = h.match(/^vapid t=([^,]+), k=(.+)$/)!;
    expect(k).toBe(b64u(pub));
    const [head, body, sig] = token!.split('.');
    expect(JSON.parse(new TextDecoder().decode(fromB64u(body!)))).toEqual({ aud: 'https://fcm.googleapis.com', exp: 1_800_043_200, sub: 'mailto:nobody@example.com' });
    const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, kp.publicKey, fromB64u(sig!), new TextEncoder().encode(`${head}.${body}`));
    expect(ok).toBe(true);
  });
  it('reports a phone that has unsubscribed, so its row can be removed', async () => {
    const ua = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']) as CryptoKeyPair;
    const uaPub = new Uint8Array(await crypto.subtle.exportKey('raw', ua.publicKey));
    const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']) as CryptoKeyPair;
    const keys = { publicKey: b64u(new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey))), privateKey: (await crypto.subtle.exportKey('jwk', kp.privateKey)).d!, subject: 'mailto:nobody@example.com' };
    const target = { endpoint: 'https://fcm.googleapis.com/fcm/send/made-up', p256dh: b64u(uaPub), auth: b64u(new Uint8Array(16)) };
    const gone = (async () => new Response(null, { status: 410 })) as unknown as typeof fetch;
    const ok = (async () => new Response(null, { status: 201 })) as unknown as typeof fetch;
    expect(await sendPush(target, { title: 't', body: 'b' }, keys, gone)).toBe('gone');
    expect(await sendPush(target, { title: 't', body: 'b' }, keys, ok)).toBe('ok');
  });
  it('only posts to the browsers\' push services', async () => {
    expect(knownPushService('https://fcm.googleapis.com/fcm/send/abc')).toBe(true);
    expect(knownPushService('https://web.push.apple.com/QMade-up')).toBe(true);
    expect(knownPushService('https://wns2-par02p.notify.windows.com/w/?token=x')).toBe(true);
    expect(knownPushService('https://169.254.169.254/latest')).toBe(false);
    expect(knownPushService('https://evil.example.com/fcm.googleapis.com')).toBe(false);
    expect(knownPushService('http://fcm.googleapis.com/x')).toBe(false);
    let called = false;
    const spy = (async () => { called = true; return new Response(null, { status: 201 }); }) as unknown as typeof fetch;
    expect(await sendPush({ endpoint: 'https://internal.example.com/x', p256dh: 'x', auth: 'y' }, { title: 't', body: 'b' }, { publicKey: 'x', privateKey: 'y', subject: 'mailto:a@b.c' }, spy)).toBe('gone');
    expect(called).toBe(false);
  });
});
