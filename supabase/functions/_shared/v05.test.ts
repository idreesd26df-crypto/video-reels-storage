import { describe, it, expect, vi } from 'vitest';
import { extractVideoLinks, readLinkError, readSharedLinkDetailed, resolveShortLink } from './links';

describe('short links have one time limit in total', () => {
  it('gives up after the budget even if TikTok never answers, so the save comes back fast', async () => {
    const never = vi.fn(() => new Promise<Response>(() => {})) as unknown as typeof fetch;
    const t0 = Date.now();
    expect(await resolveShortLink('https://vm.tiktok.com/ZMmadeup1/', never, 80)).toBeNull();
    expect(Date.now() - t0).toBeLessThan(1000);
  });
  it('shares the budget across redirects instead of giving each hop its own', async () => {
    const hops: Record<string, string> = { 'https://vm.tiktok.com/ZMa/': 'https://vt.tiktok.com/ZMb/', 'https://vt.tiktok.com/ZMb/': 'https://www.tiktok.com/t/ZTc/' };
    const slow = (async (u: string) => { await new Promise((r) => setTimeout(r, 60)); return new Response(null, { status: 302, headers: { location: hops[u] ?? 'https://www.tiktok.com/@made.up/video/7400000000000000003' } }); }) as unknown as typeof fetch;
    expect(await resolveShortLink('https://vm.tiktok.com/ZMa/', slow, 100)).toBeNull();
    expect(await resolveShortLink('https://vm.tiktok.com/ZMa/', slow, 2000)).toBe('https://www.tiktok.com/@made.up/video/7400000000000000003');
  });
  it('says why nothing was saved: no link, not a video, or a share link that did not open in time', async () => {
    const never = vi.fn(() => new Promise<Response>(() => {})) as unknown as typeof fetch;
    expect(await readSharedLinkDetailed({ text: 'hello' })).toEqual({ ok: false, reason: 'no_link' });
    expect(await readSharedLinkDetailed({ text: 'https://www.youtube.com/@madeupchannel' })).toMatchObject({ ok: false, reason: 'not_video' });
    const slow = await readSharedLinkDetailed({ text: 'look https://vm.tiktok.com/ZMmadeup1/' }, never, 50);
    expect(slow).toEqual({ ok: false, reason: 'short_unresolved', found: 'https://vm.tiktok.com/ZMmadeup1/' });
    if (!slow.ok) expect(readLinkError(slow)).toMatch(/TikTok didn't open this share link in time/);
    expect(readLinkError({ ok: false, reason: 'short_unresolved', found: 'https://www.instagram.com/share/reel/BAx/' })).toMatch(/^Instagram/);
    expect(await readSharedLinkDetailed({ url: 'https://youtu.be/abcdefghijk' })).toMatchObject({ ok: true, link: { platform_id: 'abcdefghijk' } });
  });
});

describe('pasting several links at once', () => {
  it('reads links on separate lines or separated by spaces, in order, without duplicates', () => {
    const text = 'https://youtu.be/abcdefghijk\nhttps://www.youtube.com/shorts/abcdefghijk  https://www.tiktok.com/@made.up/video/7400000000000000001?_t=1,\ninstagram.com/reel/Cmadeup123/ https://vm.tiktok.com/ZMmadeup1/ https://vm.tiktok.com/ZMmadeup1';
    expect(extractVideoLinks(text)).toEqual({ truncated: false, links: [
      'https://youtu.be/abcdefghijk', 'https://www.tiktok.com/@made.up/video/7400000000000000001?_t=1', 'https://instagram.com/reel/Cmadeup123/', 'https://vm.tiktok.com/ZMmadeup1/',
    ] });
  });
  it('skips what is not a video and stops at 50', () => {
    expect(extractVideoLinks('https://www.youtube.com/@madeupchannel https://example.com/x notyoutube.com/watch?v=abcdefghijk').links).toEqual([]);
    const many = Array.from({ length: 60 }, (_, i) => `https://www.tiktok.com/@made.up/video/74000000000000${String(i).padStart(5, '0')}`).join('\n');
    const r = extractVideoLinks(many);
    expect(r.links).toHaveLength(50);
    expect(r.truncated).toBe(true);
    expect(extractVideoLinks('')).toEqual({ links: [], truncated: false });
  });
});
