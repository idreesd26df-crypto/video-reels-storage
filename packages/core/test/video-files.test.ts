// 0.10.0: the video files by quality that TikTok and Instagram pages list. Made-up ids and addresses only.
import { describe, it, expect } from 'vitest';
import { JSDOM } from 'jsdom';
import { cleanVideoFiles, embeddedVideoData, instagramFiles, parseInstagramFeed, parseTikTokItemList, pickVideoFile, tiktokFiles, videoUrl } from '../src';

const tt = (n: string) => `https://v16-webapp-prime.tiktok.com/video/${n}?sign=made-up`;
const rate = (gear: string, codec: string, w: number, h: number, bytes: number) => ({ GearName: gear, CodecType: codec, PlayAddr: { Width: w, Height: h, DataSize: String(bytes), UrlList: [tt(gear), tt(`${gear}-b`)] } });
const VIDEO = {
  playAddr: tt('play'), downloadAddr: tt('WATERMARKED'), width: 720, height: 1280, cover: 'https://p16-common-sign.tiktokcdn.com/c.jpeg',
  bitrateInfo: [rate('adapt_lowest_1080_1', 'h265_hvc1', 1080, 1920, 13_000_000), rate('normal_720_0', 'h264', 720, 1280, 12_000_000), rate('adapt_lower_720_1', 'h265_hvc1', 720, 1280, 6_000_000), rate('adapt_540_1', 'h265_hvc1', 576, 1024, 5_000_000)],
};
const ITEM = { id: '7400000000000000901', desc: 'Made-up soup', author: { uniqueId: 'made.up.kitchen' }, video: VIDEO, stats: { playCount: 5 } };

const ig = (n: string) => `https://scontent-abc1-1.cdninstagram.com/o1/${n}.mp4?a=1&b=2`;
const rep = (label: string, codec: string, bytes: number, n: string, mime = 'video/mp4') => `<Representation id="1" mimeType="${mime}" codecs="${codec}" width="720" height="1280" FBQualityLabel="${label}" FBContentLength="${bytes}"><BaseURL>${ig(n).replace(/&/g, '&amp;')}</BaseURL></Representation>`;
const MEDIA = {
  code: 'MadeUp12345', media_type: 2, like_count: 3, user: { username: 'made.up.kitchen' },
  video_versions: [{ type: 101, width: 720, height: 1280, url: ig('whole') }, { type: 102, width: 720, height: 1280, url: ig('whole') }],
  video_dash_manifest: `<?xml version="1.0"?><MPD><Period>${rep('270p', 'vp09.00.31', 1_900_000, 'v270')}${rep('720p', 'vp09.00.31', 8_900_000, 'v720')}${rep('1080p', 'vp09.00.40', 12_000_000, 'v1080')}${rep('', 'mp4a.40.5', 600_000, 'sound', 'audio/mp4')}</Period></MPD>`,
};

describe('TikTok', () => {
  it('lists every quality and format, best first, never the watermarked copy', () => {
    const f = tiktokFiles(VIDEO);
    expect(f.map((x) => [x.quality, x.codec, x.bytes])).toEqual([[1080, 'h265', 13_000_000], [720, 'h264', 12_000_000], [720, 'h265', 6_000_000], [540, 'h265', 5_000_000]]);
    expect(f[0]!.urls).toHaveLength(2);
    expect(JSON.stringify(f)).not.toContain('WATERMARKED');
  });
  it('falls back to the file the player starts with', () => {
    expect(tiktokFiles({ playAddr: tt('play'), width: 576, height: 1024 })).toEqual([{ quality: 576, urls: [tt('play')], codec: 'h264' }]);
    expect(tiktokFiles({ downloadAddr: tt('WATERMARKED') })).toEqual([]);
    expect(tiktokFiles(undefined)).toEqual([]);
  });
  it('comes with the list item', () => expect(parseTikTokItemList({ itemList: [ITEM] })[0]!.files).toHaveLength(4));
});

describe('Instagram', () => {
  it('joins the whole file and the separate qualities, each with the sound file it needs', () => {
    const f = instagramFiles(MEDIA);
    expect(f.map((x) => [x.quality, x.codec, !!x.audio])).toEqual([[1080, 'vp9', true], [720, 'h264', false], [720, 'vp9', true], [270, 'vp9', true]]);
    expect(f[0]).toMatchObject({ urls: [ig('v1080')], audio: ig('sound'), bytes: 12_600_000 });
  });
  it('calls a whole file without a size 720p, and lists the small ones too', () => {
    const sizeless = { ...MEDIA, original_width: 1080, original_height: 1920, video_versions: [{ type: 101, width: null, height: null, url: ig('whole') }], video_dash_manifest: MEDIA.video_dash_manifest.replace('"270p"', '"540p"') };
    expect(instagramFiles(sizeless).map((x) => [x.quality, x.codec])).toEqual([[1080, 'vp9'], [720, 'h264'], [720, 'vp9'], [540, 'vp9']]);
    expect(instagramFiles({ ...sizeless, original_width: 576, original_height: 1024 }).map((x) => x.quality)).toEqual([1080, 720, 576, 540]);
  });
  it('is found deep inside the page data, also without counts', () => {
    let deep: unknown = { items: [{ ...MEDIA, like_count: undefined }] };
    for (let i = 0; i < 20; i++) deep = { x: deep };
    expect(parseInstagramFeed(deep)[0]!.files).toHaveLength(4);
  });
});

it('takes files only from the sites’ own servers', () => {
  for (const bad of ['http://v16.tiktok.com/a', 'https://evil.example/tiktok.com', 'https://tiktok.com.evil.example/a', 'javascript:alert(1)', 'https://u@v16.tiktok.com/a', null]) expect(videoUrl(bad)).toBeNull();
  expect(cleanVideoFiles([{ quality: 720, urls: ['https://evil.example/a.mp4'], codec: 'h264' }, { quality: 720, urls: [tt('a')], codec: 'nonsense', audio: 'https://evil.example/s', extra: 1 }])).toEqual([{ quality: 720, urls: [tt('a')], codec: 'other' }]);
  expect(cleanVideoFiles('x')).toEqual([]);
});

it('one tap: the highest quality, or the quality picked last', () => {
  const f = tiktokFiles(VIDEO);
  expect(pickVideoFile(f)?.quality).toBe(1080);
  expect(pickVideoFile(f, 720)?.codec).toBe('h264');
  expect(pickVideoFile(f, 1080)?.quality).toBe(1080);
  expect(pickVideoFile(f, 600)?.quality).toBe(540);
  expect(pickVideoFile(f, 100)?.quality).toBe(540);
  expect(pickVideoFile([])).toBeUndefined();
});

it('reads the video written into the page', () => {
  const t = new JSDOM(`<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify({ __DEFAULT_SCOPE__: { 'webapp.video-detail': { itemInfo: { itemStruct: ITEM } } } })}</script>`).window.document;
  expect(embeddedVideoData(t, 'tiktok').flatMap(parseTikTokItemList)[0]!.files).toHaveLength(4);
  const fy = new JSDOM(`<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application/json">${JSON.stringify({ __DEFAULT_SCOPE__: { 'webapp.foryou.video': { list: { items: [ITEM, { id: '123', video: VIDEO }] } } } })}</script>`).window.document;
  expect(embeddedVideoData(fy, 'tiktok').flatMap(parseTikTokItemList).map((x) => x.platform_id)).toEqual([ITEM.id]);
  const i = new JSDOM(`<script type="application/json">${JSON.stringify({ a: [MEDIA] })}</script><script type="application/json">{broken "video_versions"</script>`).window.document;
  expect(embeddedVideoData(i, 'instagram').flatMap((d) => parseInstagramFeed(d))[0]!.files).toHaveLength(4);
});
