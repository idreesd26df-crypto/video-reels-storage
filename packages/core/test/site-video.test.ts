// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { isSiteFile, siteVideo } from '../src/site-video';
import { creatorOfVideo } from '../../../supabase/functions/_shared/links';
import { pageCreator } from '../../../apps/android/page/grab';

const page = (html: string) => new DOMParser().parseFromString(html, 'text/html');
const json = (x: unknown) => `<script type="application/json">${JSON.stringify(x)}</script>`;

describe('the one video a page is about (0.19.0, made-up pages)', () => {
  it('Facebook: the files with sound, of this reel only', () => {
    const reel = (id: string, who: string) => ({ short_form_video_context: { video_owner: { url: `https://www.facebook.com/${who}`, name: who }, playback_video: { id, videoDeliveryLegacyFields: { id, browser_native_sd_url: `https://v.fbcdn.net/${id}-sd.mp4`, browser_native_hd_url: `https://v.fbcdn.net/${id}-hd.mp4` } } } });
    const d = page(json({ a: [reel('222', 'someone.else')] }) + json({ b: reel('111', 'made.up') }));
    expect(siteVideo(d, 'facebook', '111')).toMatchObject({ files: [{ url: 'https://v.fbcdn.net/111-hd.mp4', h: 720 }, { url: 'https://v.fbcdn.net/111-sd.mp4' }], creator: { url: 'https://www.facebook.com/made.up', name: 'made.up' } });
    expect(siteVideo(d, 'facebook', '333')).toBeNull();
  });
  it('Pinterest: the pin\'s own MP4 and who pinned it', () => {
    const pin = (id: string) => ({ id, title: 'Made up', pinner: { username: 'made_up', full_name: 'Made Up' }, videos: { video_list: { V_720P: { url: `https://v1.pinimg.com/${id}.mp4`, width: 720, height: 1280 }, V_HLSV4: { url: `https://v1.pinimg.com/${id}.m3u8` } } } });
    expect(siteVideo(page(json({ pins: { 1: pin('9001'), 2: pin('9002') } })), 'pinterest', '9002')).toEqual({ files: [{ url: 'https://v1.pinimg.com/9002.mp4', w: 720, h: 1280 }], creator: { url: 'https://www.pinterest.com/made_up/', name: 'Made Up' }, title: 'Made up' });
  });
  it('Pinterest: the other way its page lists the pin', () => {
    const d = page(`<script>window.__PWS_RELAY_REGISTER_COMPLETED_REQUEST__("%22pinId%22%3A%229002%22", ${JSON.stringify({ data: { v3GetPinQueryv2: { data: { title: 'Made up', videos: { videoList: { v720P: { url: 'https://v1.pinimg.com/9002.mp4', width: 720, height: 1280 } } } } } } })});</script>`
      + '<script type="application/ld+json">{"mainEntityOfPage":{"@id":"https://www.pinterest.com/pin/9002/"},"author":{"name":"Made Up","url":"https://www.pinterest.com/made_up"}}</script>');
    expect(siteVideo(d, 'pinterest', '9002')).toMatchObject({ files: [{ url: 'https://v1.pinimg.com/9002.mp4' }], creator: { url: 'https://www.pinterest.com/made_up/', name: 'Made Up' } });
  });
  it('RedNote: reads its script, "undefined" included, and asks for https', () => {
    const id = '6a0000000000000000000001', who = '5b0000000000000000000002';
    const d = page(`<script>window.__INITIAL_STATE__={"x":undefined,"l":[undefined,1],"s":new Set([]),"note":{"noteDetailMap":{"${id}":{"note":{"noteId":"${id}","title":"Made up","user":{"userId":"${who}","nickname":"Made Up"},"video":{"media":{"stream":{"h264":[{"masterUrl":"http://sns-v1.rednotecdn.com/a.mp4?t=1","width":720,"height":1280}]}}}}}}}}</script>`);
    expect(siteVideo(d, 'xiaohongshu', id)).toEqual({ files: [{ url: 'https://sns-v1.rednotecdn.com/a.mp4?t=1', w: 720, h: 1280 }], creator: { url: `https://www.xiaohongshu.com/user/profile/${who}`, name: 'Made Up' }, title: 'Made up' });
  });
  it('an advert on the page is never the video', () => {
    expect(isSiteFile('x', 'https://video.twimg.com/a.mp4')).toBe(true);
    expect(isSiteFile('x', 'https://video.twimg.com.example.net/a.mp4')).toBe(false);
  });
});

describe('who made it, from the page', () => {
  it('Douyin: the phone page\'s own data, never the promo clip a computer page plays', () => {
    const who = `MS4wLjABAAAA${'c'.repeat(43)}`, one = (id: string) => ({ aweme_id: id, desc: 'Made up', author: { nickname: 'Made Up', sec_uid: who }, video: { play_addr: { url_list: [`https://aweme.snssdk.com/play/?video_id=${id}`] } } });
    const d = page(`<video src="https://lf-douyin-pc-web.douyinstatic.com/obj/promo.mp4"></video><script>window._ROUTER_DATA = ${JSON.stringify({ item_list: [one('7600000000000000002'), one('7600000000000000001')] })}</script>`);
    const v = { platform: 'douyin', platform_id: '7600000000000000001', url: 'https://www.douyin.com/video/7600000000000000001' } as never;
    expect(siteVideo(d, 'douyin', '7600000000000000001')!.files.map((f) => f.url)).toEqual(['https://aweme.snssdk.com/play/?video_id=7600000000000000001']);
    expect(pageCreator(d, v)).toEqual({ name: 'Made Up', url: `https://www.douyin.com/user/${who}` });
    expect(siteVideo(page('<video src="https://a.douyinstatic.com/promo.mp4"></video>'), 'douyin', '7600000000000000001')).toBeNull();
  });
  it('Snapchat\'s own name in a Spotlight address is not the creator', () => {
    expect(creatorOfVideo(`https://www.snapchat.com/@snapchat/spotlight/${'W7a'.repeat(10)}`)).toBeNull();
    expect(creatorOfVideo(`https://www.snapchat.com/@made_up/spotlight/${'W7a'.repeat(10)}`)?.handle).toBe('made_up');
  });
});
