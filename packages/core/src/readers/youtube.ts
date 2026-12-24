import type { PageReader } from '../types';
import { assignedJson, finish, get, meta, num, str } from './common';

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
    return finish({
      platform: 'youtube',
      platform_id: id,
      format: short ? 'short' : 'long',
      url: canonical,
      title: fresh ? str(get(details, ['title'])) : undefined,
      caption: fresh ? str(get(details, ['shortDescription'])) : undefined,
      author_handle: fresh ? str(get(details, ['author'])) : undefined,
      published_at: fresh ? str(get(player, ['microformat', 'playerMicroformatRenderer', 'publishDate'])) : undefined,
      thumbnail_url: fresh ? meta(doc, 'og:image') : `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      stats: fresh ? { views: num(get(details, ['viewCount'])) } : undefined,
    }, ['views']);
  },
};
