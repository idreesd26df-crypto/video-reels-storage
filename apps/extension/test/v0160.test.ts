// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { anySite, cleanVideos, fileAddress, findVideos, order } from '../lib/any-video';
import { allowedSender } from '../lib/account';

const seen = (e: Element, w: number) => { e.getBoundingClientRect = () => ({ left: 0, top: 0, right: w, bottom: 500, width: w, height: 500, x: 0, y: 0, toJSON: () => ({}) }); };
performance.getEntriesByType ??= () => [];
afterEach(() => { document.body.innerHTML = ''; document.head.innerHTML = ''; });
const file = (url: string, h = 0, kind: 'file' | 'hls' = 'file') => ({ url, kind, w: 0, h });

describe('finding the video of a page', () => {
  it('reads every quality the player was given, not the neighbour’s in a feed', () => {
    document.body.innerHTML = '<div id="feed"><article id="a"><div><video src="blob:x"></video></div></article><article id="b"><video src="blob:y"></video></article></div>';
    const [a, b] = Array.from(document.querySelectorAll('video')); seen(a!, 900); seen(b!, 300);
    const props = (n: string) => ({ media: { info: { variants: [{ url: `https://cdn.example/${n}/avc1/640x360/s.mp4` }, { url: `https://cdn.example/${n}/avc1/1920x1080/b.mp4?tag=1` }] } } });
    Object.assign(document.querySelector('#a')!, { __reactProps$x: props('one') }); Object.assign(document.querySelector('#b')!, { __reactProps$x: props('two') });
    const v = cleanVideos(findVideos());
    expect(v.main.map((f) => [f.url, f.h])).toEqual([['https://cdn.example/one/avc1/640x360/s.mp4', 360], ['https://cdn.example/one/avc1/1920x1080/b.mp4?tag=1', 1080]]);
  });
  it('reads addresses written the way pages write them, once each', () => {
    document.body.innerHTML = String.raw`<script type="application/json">{"u":"https:\/\/cdn.example\/a_720p.mp4?x=1\u0026y=2","v":"https:\u002F\u002Fcdn.example\u002Fa_720p.mp4?x=9","n":"https://cdn.example/a.jpg"}</script>`;
    const v = cleanVideos(findVideos());
    expect(v.others).toEqual([{ url: 'https://cdn.example/a_720p.mp4?x=1&y=2', kind: 'file', w: 0, h: 720 }]);
  });
  it('takes nothing odd from a page', () => {
    expect(cleanVideos(null).main).toEqual([]);
    expect(cleanVideos({ main: [null, 3, { url: 'javascript:1', kind: 'file' }, { url: 'https://r1.googlevideo.com/x.mp4', kind: 'file' }, { url: 'http://cdn.example/x.mp4', kind: 'file', w: -1, h: 1e9 }] }).main).toEqual([{ url: 'https://cdn.example/x.mp4', kind: 'file', w: 0, h: 0 }]);
    expect(fileAddress('https://me:pw@cdn.example/x.mp4')).toBeNull();
  });
  it('a player fed by a stream: the page’s streams are its', () => { expect(cleanVideos({ others: [file('https://c.example/m.m3u8', 0, 'hls'), file('https://c.example/ad.mp4')] })).toMatchObject({ main: [{ kind: 'hls' }], others: [{ kind: 'file' }] }); });
  it('is not offered on YouTube, nor where the page has its own button', () => {
    for (const u of ['https://www.youtube.com/watch?v=1', 'https://youtu.be/1', 'https://www.tiktok.com/', 'https://www.instagram.com/', 'chrome://extensions', undefined]) expect(anySite(u)).toBe(false);
    expect(anySite('https://x.com/a/status/1')).toBe(true);
  });
  it('a page script may ask for a file, still not for settings', () => { const p = { id: 'x', tab: {}, url: 'https://watch.example/' }; expect([allowedSender('save-link', p, 'x'), allowedSender('sign-out', p, 'x')]).toEqual([true, false]); });
});

describe('which file first', () => {
  const [s, m, l, h] = [file('s', 360), file('m', 720), file('l', 1080), file('h', 0, 'hls')];
  const first = (f: typeof s[], q: number | null) => order(f, q)[0]!.url;
  it('the best, or the best that is not above the quality', () => { expect([first([s, l, m], null), first([s, l, m], 720), first([l, m], 360)]).toEqual(['l', 'm', 'm']); });
  it('a stream before a small preview file, after a good file', () => { expect([first([s, h], null), first([l, h], null), first([s, h], 360)]).toEqual(['h', 'l', 's']); });
});
