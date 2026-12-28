import type { PageReader } from '../types';
import { assignedJson, finish, get, headIsFor, meta, num, str, text } from './common';

const ID = /^[A-Za-z0-9_-]{6,20}$/;

export function youtubeId(url: URL): { id: string; short: boolean } | null {
  const host = url.hostname.replace(/^www\.|^m\./, '');
  if (host === 'youtu.be') {
    const id = url.pathname.slice(1).split('/')[0] ?? '';
    return ID.test(id) ? { id, short: false } : null;
  }
  if (host !== 'youtube.com') return null;
  if (url.pathname === '/watch') {
    const id = url.searchParams.get('v') ?? '';
    return ID.test(id) ? { id, short: false } : null;
  }
  const m = url.pathname.match(/^\/shorts\/([^/?#]+)/);
  if (m && ID.test(m[1]!)) return { id: m[1]!, short: true };
  return null;
}

/** The tab title without YouTube's unread count ("(3) ") and " - YouTube". */
function tabTitle(doc: Document): string | undefined {
  const t = doc.title.replace(/^\(\d+\+?\)\s*/, '').replace(/\s*-\s*YouTube\s*$/i, '').trim();
  return t && t.toLowerCase() !== 'youtube' ? t : undefined;
}

/**
 * The watch page's own layout once it shows the video in the address: YouTube marks it with video-id. Null while the
 * page still shows the previous video after moving without a reload, and on pages without it (Shorts, m.youtube).
 * Only the main column is read, never the "Up next" list beside it.
 */
function watchFor(doc: Document, id: string): Element | null {
  const flexy = doc.querySelector('ytd-watch-flexy');
  return flexy && flexy.getAttribute('video-id') === id ? flexy : null;
}

/**
 * The title of the video in the address as the page shows it now, from live sources only: the watch page's heading
 * (once it shows this video), else the tab title (when the watch page shows this video), else head tags that name
 * this video. `stale` is a title known to belong to another video (the player data of the first page), never used.
 */
function liveTitle(doc: Document, id: string, stale?: string): string | undefined {
  const ok = (raw: string | undefined) => { const t = raw?.replace(/\s+/g, ' ').trim(); return t && t !== stale ? t : undefined; };
  const flexy = doc.querySelector('ytd-watch-flexy');
  const watch = watchFor(doc, id);
  if (watch) {
    const h1 = ok(text(watch, 'ytd-watch-metadata h1') ?? text(watch, '#title h1'));
    if (h1) return h1;
    const tab = ok(tabTitle(doc));
    if (tab) return tab;
  }
  // A watch layout that shows another video: nothing here is about this one yet
  if (flexy && !watch) return undefined;
  return headIsFor(doc, id) ? ok(meta(doc, 'og:title') ?? meta(doc, 'title')) : undefined;
}

/** For the page button: the title of the video in the address, without reading the large inline scripts. */
export function youtubeLiveTitle(doc: Document, url: URL): string | undefined {
  const v = youtubeId(url);
  return v ? liveTitle(doc, v.id) : undefined;
}

export const youtubeReader: PageReader = {
  platform: 'youtube',
  matches: (url) => youtubeId(url) !== null,
  read(doc, url) {
    const { id, short } = youtubeId(url)!;
    const canonical = short ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`;
    // YouTube swaps pages without reloading, so the embedded player data can belong to the previous video.
    const player = assignedJson(doc, 'ytInitialPlayerResponse');
    const details = get(player, ['videoDetails']);
    const fresh = str(get(details, ['videoId'])) === id;
    // After such a move the title is read from what the page shows for this video (heading, tab title), never the list beside it
    const stale = fresh ? undefined : str(get(details, ['title']));
    const title = (fresh ? str(get(details, ['title'])) : undefined) ?? liveTitle(doc, id, stale);
    // The channel line is only read once the watch page shows this video and its title
    const watch = !fresh && title ? watchFor(doc, id) : null;
    const channel = watch ? text(watch, 'ytd-watch-metadata ytd-channel-name a') ?? text(watch, '#owner #channel-name a') : undefined;
    return finish({
      platform: 'youtube',
      platform_id: id,
      format: short ? 'short' : 'long',
      url: canonical,
      title,
      caption: fresh ? str(get(details, ['shortDescription'])) : undefined,
      author_handle: (fresh ? str(get(details, ['author'])) : undefined) ?? channel?.replace(/\s+/g, ' '),
      published_at: fresh ? str(get(player, ['microformat', 'playerMicroformatRenderer', 'publishDate'])) : undefined,
      thumbnail_url: fresh ? meta(doc, 'og:image') : `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      stats: fresh ? { views: num(get(details, ['viewCount'])) } : undefined,
    }, ['views']);
  },
};
