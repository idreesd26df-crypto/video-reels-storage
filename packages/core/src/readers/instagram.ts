import type { PageReader } from '../types';
import { parseCount } from '../metrics';
import { finish, headIsFor, meta } from './common';

function instagramCode(url: URL): string | null {
  if (!/(^|\.)instagram\.com$/.test(url.hostname)) return null;
  const m = url.pathname.match(/^\/(?:[^/]+\/)?(reel|reels|p)\/([A-Za-z0-9_-]{5,40})/);
  return m ? m[2]! : null;
}

/** "1,234 likes, 56 comments - handle on December 20, 2026: "caption". " */
function parseDescription(desc: string | undefined) {
  if (!desc) return {};
  const likes = desc.match(/^([\d.,]+[KMB]?)\s+likes?/i);
  const comments = desc.match(/([\d.,]+[KMB]?)\s+comments?/i);
  const who = desc.match(/-\s+([A-Za-z0-9._]+)\s+on\s+[^:]+:\s*"([\s\S]*?)"\s*\.?\s*$/);
  return {
    likes: likes ? parseCount(likes[1]) ?? undefined : undefined,
    comments: comments ? parseCount(comments[1]) ?? undefined : undefined,
    handle: who?.[1],
    caption: who?.[2]?.trim() || undefined,
  };
}

export const instagramReader: PageReader = {
  platform: 'instagram',
  matches: (url) => instagramCode(url) !== null,
  read(doc, url) {
    const code = instagramCode(url)!;
    const kind = url.pathname.includes('/p/') ? 'p' : 'reel';
    const headOk = headIsFor(doc, code);
    const d = headOk ? parseDescription(meta(doc, 'og:description')) : {};
    return finish({
      platform: 'instagram',
      platform_id: code,
      format: 'short',
      url: `https://www.instagram.com/${kind}/${code}/`,
      caption: d.caption,
      author_handle: d.handle,
      thumbnail_url: headOk ? meta(doc, 'og:image') : undefined,
      title: undefined,
      published_at: undefined,
      stats: { likes: d.likes, comments: d.comments, views: undefined, shares: undefined },
    }, ['views', 'likes', 'comments']);
  },
};
