// 0.19.0: links of ten more apps, and the creator behind a shared link (made-up ids and names).
import { describe, it, expect } from 'vitest';
import { allowedHost, creatorOfVideo, extractVideoLinks, findLink, isShortLink, linkSite, parseAccountLink, parseVideoLink, PLATFORM_LABELS, readSharedCreator, readSharedLinkDetailed } from './links';
import { askCreator, creatorMessage } from './creator-link';

const N = '7400000000000000001', HEX = '64a1b2c3d4e5f60718293a4b', SNAP = 'W7_EDlXWTBiXAEEniNoMPwAAYmFkZXVwAZmadeupAZmadeupAAAAAQ';
describe('video links of the new apps', () => {
  const cases: [string, string, string, string][] = [
    ['https://www.douyin.com/video/' + N + '?previous_page=x', 'douyin', N, 'https://www.douyin.com/video/' + N],
    ['https://www.iesdouyin.com/share/video/' + N + '/?region=CN', 'douyin', N, 'https://www.douyin.com/video/' + N],
    ['https://www.douyin.com/jingxuan?modal_id=' + N, 'douyin', N, 'https://www.douyin.com/video/' + N],
    ['https://www.kuaishou.com/short-video/3xmadeup123abc?authorId=3x', 'kuaishou', '3xmadeup123abc', 'https://www.kuaishou.com/short-video/3xmadeup123abc'],
    ['https://v.m.chenzhongtech.com/fw/photo/3xmadeup123abc?fid=1', 'kuaishou', '3xmadeup123abc', 'https://www.kuaishou.com/short-video/3xmadeup123abc'],
    ['https://www.kwai.com/@made.up/video/5200000000000000001', 'kuaishou', '5200000000000000001', 'https://www.kwai.com/@made.up/video/5200000000000000001'],
    [`https://www.xiaohongshu.com/discovery/item/${HEX}?app_platform=ios&xsec_source=app_share&xsec_token=CBmadeuptoken_12=`, 'xiaohongshu', HEX, `https://www.xiaohongshu.com/explore/${HEX}?xsec_token=CBmadeuptoken_12%3D&xsec_source=app_share`],
    ['https://m.bilibili.com/video/BV1madeUp123?share_source=copy', 'bilibili', 'BV1madeUp123', 'https://www.bilibili.com/video/BV1madeUp123/'],
    ['https://www.bilibili.tv/en/video/4790000000001', 'bilibili', '4790000000001', 'https://www.bilibili.tv/en/video/4790000000001'],
    ['https://weibo.com/1234567890/Nmadeup12?refer=x', 'weibo', 'Nmadeup12', 'https://weibo.com/1234567890/Nmadeup12'],
    ['https://weibo.com/tv/show/1034:5000000000000001', 'weibo', '1034_5000000000000001', 'https://weibo.com/tv/show/1034:5000000000000001'],
    ['https://www.facebook.com/reel/1234567890123456/?mibextid=x', 'facebook', '1234567890123456', 'https://www.facebook.com/reel/1234567890123456'],
    ['https://www.facebook.com/watch/?v=1234567890123456', 'facebook', '1234567890123456', 'https://www.facebook.com/watch/?v=1234567890123456'],
    ['https://twitter.com/made_up/status/1800000000000000001?s=20', 'x', '1800000000000000001', 'https://x.com/made_up/status/1800000000000000001'],
    ['https://de.pinterest.com/pin/made-up-lamp--123456789012345678/', 'pinterest', '123456789012345678', 'https://www.pinterest.com/pin/123456789012345678/'],
    ['https://www.snapchat.com/@made.up/spotlight/' + SNAP + '?x=1', 'snapchat', SNAP, 'https://www.snapchat.com/@made.up/spotlight/' + SNAP],
    ['https://likee.video/@madeup1/video/7300000000000000001', 'likee', '7300000000000000001', 'https://likee.video/@madeup1/video/7300000000000000001'],
  ];
  it.each(cases)('%s', (link, platform, id, url) => {
    expect(parseVideoLink(link)).toMatchObject({ platform, platform_id: id, url });
    expect(parseVideoLink(url)).toMatchObject({ platform, platform_id: id, url }); // its own address reads the same
    expect(id).toMatch(/^[A-Za-z0-9_-]{5,100}$/); // what the database takes
  });
  it('pages that are not one video give nothing', () => {
    for (const l of ['https://www.douyin.com/', 'https://www.douyin.com/note/' + N, 'https://x.com/made_up', 'https://www.facebook.com/groups/1', 'https://www.pinterest.com/ideas/', 'https://weibo.com/u/1234567890', 'https://space.bilibili.com/123456', `https://www.xiaohongshu.com/user/profile/${HEX}`]) expect(parseVideoLink(l), l).toBeNull();
  });
  it('look-alike sites are refused', () => {
    for (const l of ['https://douyin.com.example.net/video/' + N, 'https://notx.com/a/status/1800000000000000001', 'https://example.com/?u=https://x.com/a/status/1800000000000000001']) { expect(allowedHost(l), l).toBe(false); expect(parseVideoLink(l), l).toBeNull(); }
  });
  it('finds the link inside Chinese shared text, right up to the next Chinese letter', () => {
    expect(findLink('7.43 复制打开抖音，看看【某人的作品】一盏灯 https://v.douyin.com/iMadeUp1/ 复制此链接')).toBe('https://v.douyin.com/iMadeUp1/');
    expect(findLink('一盏灯http://xhslink.com/a/MadeUp1，复制本条信息')).toBe('http://xhslink.com/a/MadeUp1');
    expect(findLink('【一盏灯-哔哩哔哩】 https://b23.tv/MadeUp1')).toBe('https://b23.tv/MadeUp1');
    expect(findLink('see x.com/made_up/status/1800000000000000001 now')).toBe('https://x.com/made_up/status/1800000000000000001');
    expect(findLink('mail me@x.com/hello')).toBeNull();
    expect(findLink('from https://example.com/a and https://b23.tv/MadeUp1')).toBe('https://b23.tv/MadeUp1');
  });
  it('knows the short links, and names the site when one does not open', async () => {
    for (const [l, site] of [['https://v.douyin.com/a1/', 'Douyin'], ['https://v.kuaishou.com/a1', 'Kuaishou'], ['http://xhslink.com/a/b1', 'RedNote'], ['https://b23.tv/a1', 'Bilibili'], ['https://t.cn/a1', 'Weibo'], ['https://fb.watch/a1/', 'Facebook'],
      ['https://www.facebook.com/share/r/a1/', 'Facebook'], ['https://t.co/a1', 'X'], ['https://pin.it/a1', 'Pinterest'], ['https://www.snapchat.com/t/a1', 'Snapchat'], ['https://l.likee.video/v/a1', 'Likee']] as const) { expect(isShortLink(l), l).toBe(true); expect(linkSite(l)).toBe(site); }
    const off = await readSharedLinkDetailed({ text: 'https://v.douyin.com/a1/' }, (async () => { throw new Error('offline'); }) as unknown as typeof fetch);
    expect(off).toMatchObject({ ok: false, reason: 'short_unresolved' });
  });
  it('a short link that leads somewhere else is not followed', async () => {
    const asked: string[] = [];
    const f = (async (u: string) => { asked.push(u); return new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/secret' } }); }) as unknown as typeof fetch;
    expect((await readSharedLinkDetailed({ text: 'https://t.co/a1' }, f)).ok).toBe(false);
    expect(asked).toEqual(['https://t.co/a1']);
  });
  it('several at once', () => {
    const { links } = extractVideoLinks(`https://v.douyin.com/a1/ x.com/made_up/status/1800000000000000001\nhttps://twitter.com/made_up/status/1800000000000000001 https://b23.tv/b1`);
    expect(links).toHaveLength(3);
  });
  it('every site has a name', () => { expect(Object.values(PLATFORM_LABELS)).toHaveLength(13); });
});

describe('creators', () => {
  it('reads profile links', () => {
    for (const [l, platform, handle] of [['https://www.douyin.com/user/MS4wLjABAAAAmadeup?x=1', 'douyin', 'MS4wLjABAAAAmadeup'], ['https://www.kuaishou.com/profile/3xmadeup', 'kuaishou', '3xmadeup'], [`https://www.xiaohongshu.com/user/profile/${HEX}?xsec=1`, 'xiaohongshu', HEX],
      ['https://space.bilibili.com/123456/video', 'bilibili', '123456'], ['https://weibo.com/u/1234567890', 'weibo', '1234567890'], ['https://www.facebook.com/MadeUp.Kitchen/', 'facebook', 'madeup.kitchen'], ['https://x.com/Made_Up', 'x', 'made_up'],
      ['https://www.pinterest.co.uk/madeup/', 'pinterest', 'madeup'], ['https://www.snapchat.com/add/made.up', 'snapchat', 'made.up'], ['https://likee.video/@madeup1', 'likee', 'madeup1']] as const) expect(parseAccountLink(l), l).toMatchObject({ platform, handle });
    for (const l of ['https://x.com/home', 'https://www.facebook.com/watch', 'https://www.pinterest.com/ideas/', 'https://x.com/a/status/1800000000000000001']) expect(parseAccountLink(l), l).toBeNull();
  });
  it('takes the creator from a video address that names them', () => {
    expect(creatorOfVideo('https://www.tiktok.com/@Made.Up/video/' + N)).toMatchObject({ platform: 'tiktok', handle: 'made.up' });
    expect(creatorOfVideo('https://x.com/made_up/status/1800000000000000001')).toMatchObject({ platform: 'x', handle: 'made_up' });
    expect(creatorOfVideo('https://www.instagram.com/reel/Cmadeup123/')).toBeNull();
    expect(creatorOfVideo('https://x.com/i/status/1800000000000000001')).toBeNull();
  });
  it('asks the public embed answer only when the address does not say, and says when nobody does', async () => {
    let asked = 0; const ask = async () => { asked++; return 'https://www.youtube.com/@madeup'; };
    expect(await readSharedCreator({ text: 'https://www.tiktok.com/@made.up/video/' + N }, ask)).toMatchObject({ ok: true, account: { handle: 'made.up' } });
    expect(asked).toBe(0);
    expect(await readSharedCreator({ text: 'https://youtu.be/abcdefghijk' }, ask)).toMatchObject({ ok: true, account: { platform: 'youtube', handle: '@madeup' } });
    expect(await readSharedCreator({ text: 'https://www.instagram.com/reel/Cmadeup123/' }, async () => null)).toMatchObject({ ok: false, reason: 'no_creator' });
    expect(await readSharedCreator({ text: 'https://www.instagram.com/made.up/?igsh=x' }, async () => null)).toMatchObject({ ok: true, account: { handle: 'made.up' } });
    expect(await readSharedCreator({ text: 'hello' }, ask)).toMatchObject({ ok: false, reason: 'no_link' });
  });
  it('only TikTok and YouTube are asked', async () => {
    const seen: string[] = []; const f = (async (u: string) => { seen.push(u); return new Response(JSON.stringify({ author_url: 'https://www.tiktok.com/@made.up' })); }) as unknown as typeof fetch;
    expect(await askCreator(parseVideoLink('https://www.instagram.com/reel/Cmadeup123/')!, f)).toBeNull();
    expect(await askCreator(parseVideoLink('https://www.tiktok.com/embed/v2/' + N)!, f)).toBe('https://www.tiktok.com/@made.up');
    expect(seen).toHaveLength(1);
  });
  it('says it in words', () => {
    expect(creatorMessage({ status: 'added', handle: 'made.up', library_name: 'Made Up' })).toBe('@made.up is now in Competitors in Made Up');
    expect(creatorMessage({ status: 'exists', handle: '@madeup', library_name: 'Made Up' })).toBe('@madeup is already in Competitors in Made Up');
    expect(creatorMessage({ status: 'added', handle: '123456', library_name: 'Made Up' })).toBe('The creator is now in Competitors in Made Up');
  });
});
