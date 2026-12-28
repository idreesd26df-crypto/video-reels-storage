// v0.8.1: the YouTube reader after YouTube moved to another video without reloading the page. Made-up titles and ids only.
import { describe, it, expect } from 'vitest';
import { JSDOM } from 'jsdom';
import { readPage, youtubeLiveTitle } from '../src/readers';

const OLD = 'oldVIDEO111'; // the video the page was first loaded for
const NOW = 'nowVIDEO222'; // the video in the address now
const SIDE = 'sideVIDEO33'; // a video in the "Up next" list

/** A watch page as YouTube leaves it after moving from OLD to NOW in place. */
function spaPage(opts: { flexyId?: string | null; h1?: string; docTitle?: string; channel?: string; head?: string } = {}) {
  const flexy = opts.flexyId === null ? '' : `<ytd-watch-flexy video-id="${opts.flexyId ?? NOW}">
      <div id="player"><div id="movie_player"></div></div>
      <ytd-watch-metadata><div id="title"><h1><yt-formatted-string>${opts.h1 ?? 'Made-up Part 3'}</yt-formatted-string></h1></div>
        <ytd-channel-name><a href="/@madeupchannel">${opts.channel ?? 'Made-up Channel'}</a></ytd-channel-name></ytd-watch-metadata>
      <div id="secondary">
        <ytd-compact-video-renderer><a id="thumbnail" href="/watch?v=${SIDE}"></a><h3><span id="video-title">Made-up Part 1</span></h3></ytd-compact-video-renderer>
      </div>
    </ytd-watch-flexy>`;
  const html = `<!doctype html><html><head><title>${opts.docTitle ?? '(3) Made-up Part 3 - YouTube'}</title>
    ${opts.head ?? `<meta property="og:title" content="Made-up Part 1 (first load)"><link rel="canonical" href="https://www.youtube.com/watch?v=${OLD}">`}
    <script>var ytInitialPlayerResponse = {"videoDetails":{"videoId":"${OLD}","title":"Made-up first video","author":"Old Channel","viewCount":"5"}};</script>
    </head><body>${flexy}</body></html>`;
  const url = `https://www.youtube.com/watch?v=${NOW}`;
  const dom = new JSDOM(html, { url });
  return { doc: dom.window.document, url: new URL(url) };
}

describe('YouTube reader after an in-page move (title showed the raw id)', () => {
  it('reads the title and channel of the video in the address from the watch page, not the stale player data', () => {
    const { doc, url } = spaPage();
    const r = readPage(doc, url)!;
    expect(r.platform_id).toBe(NOW);
    expect(r.title).toBe('Made-up Part 3');
    expect(r.author_handle).toBe('Made-up Channel');
    expect(r.stats).toBeUndefined(); // the stale views are not used
    expect(r.unread_fields).not.toContain('title');
  });

  it('never takes a title from the Up next list', () => {
    const { doc, url } = spaPage({ h1: '', docTitle: 'YouTube' });
    const r = readPage(doc, url)!;
    expect(r.platform_id).toBe(NOW);
    expect(r.title).toBeUndefined();
    expect(JSON.stringify(r)).not.toContain('Part 1');
  });

  it('waits while the watch page still shows the previous video (no wrong title)', () => {
    const { doc, url } = spaPage({ flexyId: OLD, h1: 'Made-up first video', docTitle: 'Made-up first video - YouTube' });
    const r = readPage(doc, url)!;
    expect(r.title).toBeUndefined();
    expect(r.author_handle).toBeUndefined();
  });

  it('uses the tab title (without the count and " - YouTube") when the heading is not filled in yet', () => {
    const { doc, url } = spaPage({ h1: '' });
    expect(readPage(doc, url)!.title).toBe('Made-up Part 3');
  });

  it('ignores a tab title that still names the first video', () => {
    const { doc, url } = spaPage({ h1: '', docTitle: 'Made-up first video - YouTube' });
    expect(readPage(doc, url)!.title).toBeUndefined();
  });

  it('uses head tags only when they name this video (a fresh load without player data)', () => {
    const fresh = spaPage({ flexyId: null, docTitle: 'YouTube', head: `<meta property="og:title" content="Made-up Part 3"><link rel="canonical" href="https://www.youtube.com/watch?v=${NOW}">` });
    expect(readPage(fresh.doc, fresh.url)!.title).toBe('Made-up Part 3');
    const stale = spaPage({ flexyId: null, docTitle: 'YouTube' });
    expect(readPage(stale.doc, stale.url)!.title).toBeUndefined();
  });

  it('youtubeLiveTitle reads the same title cheaply for the page button, and nothing on other pages', () => {
    const { doc, url } = spaPage();
    expect(youtubeLiveTitle(doc, url)).toBe('Made-up Part 3');
    expect(youtubeLiveTitle(doc, new URL('https://www.youtube.com/feed/subscriptions'))).toBeUndefined();
    const lag = spaPage({ flexyId: OLD });
    expect(youtubeLiveTitle(lag.doc, lag.url)).toBeUndefined();
  });
});
