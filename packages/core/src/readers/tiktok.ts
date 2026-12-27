import type { PageReader } from '../types';
import { parseCount } from '../metrics';
import { finish, get, headIsFor, jsonScript, meta, num, str, text } from './common';

function tiktokId(url: URL): { id: string; handle: string } | null {
  if (!/(^|\.)tiktok\.com$/.test(url.hostname)) return null;
  const m = url.pathname.match(/^\/@([^/]+)\/video\/(\d{8,25})/);
  return m ? { handle: decodeURIComponent(m[1]!), id: m[2]! } : null;
}

function countFrom(doc: Document, e2e: string): number | undefined {
  return parseCount(text(doc, `[data-e2e="${e2e}"]`)) ?? undefined;
}

/** "Name (@handle) on TikTok: “caption”. ..." */
function fromDescription(desc: string | undefined) {
  const m = desc?.match(/\(@([^)]+)\)[^:]*:\s*[“"](.+?)[”"]/);
  return m ? { handle: m[1]!, caption: m[2]! } : {};
}

export const tiktokReader: PageReader = {
  platform: 'tiktok',
  matches: (url) => tiktokId(url) !== null,
  read(doc, url) {
    const { id, handle } = tiktokId(url)!;
    const data = jsonScript(doc, 'script#__UNIVERSAL_DATA_FOR_REHYDRATION__');
    const item = get(data, ['__DEFAULT_SCOPE__', 'webapp.video-detail', 'itemInfo', 'itemStruct']);
    const fresh = str(get(item, ['id'])) === id;
    const stats2 = fresh ? get(item, ['statsV2']) : undefined;
    const stats1 = fresh ? get(item, ['stats']) : undefined;
    const pick = (k: string) => num(get(stats2, [k])) ?? num(get(stats1, [k]));
    // Head tags are only trusted when they name this video, and not when the embedded data shows the page was loaded
    // for another video (it moved on without a reload, so the head is that video's too)
    const loadedFor = str(get(item, ['id']));
    const headOk = headIsFor(doc, id) && (!loadedFor || loadedFor === id || !!meta(doc, 'og:url'));
    const fallback = headOk ? fromDescription(meta(doc, 'description')) : {};
    const created = fresh ? num(get(item, ['createTime'])) : undefined;
    return finish({
      platform: 'tiktok',
      platform_id: id,
      format: 'short',
      url: `https://www.tiktok.com/@${handle}/video/${id}`,
      caption: (fresh ? str(get(item, ['desc'])) : undefined) ?? fallback.caption,
      author_handle: (fresh ? str(get(item, ['author', 'uniqueId'])) : undefined) ?? fallback.handle ?? handle,
      thumbnail_url: (fresh ? str(get(item, ['video', 'cover'])) : undefined) ?? (headOk ? meta(doc, 'og:image') : undefined),
      published_at: created ? new Date(created * 1000).toISOString() : undefined,
      title: undefined,
      stats: {
        views: pick('playCount'),
        likes: pick('diggCount') ?? countFrom(doc, 'like-count'),
        comments: pick('commentCount') ?? countFrom(doc, 'comment-count'),
        shares: pick('shareCount') ?? countFrom(doc, 'share-count'),
      },
    });
  },
};
