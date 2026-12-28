import { parseCount } from '../metrics';
import { get, jsonScript, num, text } from './common';

export interface ProfileSnapshot {
  /** You asked for it now (Refresh in the web app): not held back by the once-an-hour limit. */
  force?: boolean;
  platform: 'tiktok' | 'instagram';
  handle: string;
  followers?: number;
  /** 0.9.0: the creator's totals as the page shows them (unknown ones null). */
  stats?: { followers: number | null; following: number | null; total_likes: number | null; video_count: number | null } | null;
  /** 0.9.2: bio, picture, category and link, as the page showed them. */
  profile?: { bio?: string; avatar_url?: string; category?: string; link?: string; verified?: boolean };
  items: { platform_id: string; url: string; views?: number | null; likes?: number | null; comments?: number | null; shares?: number | null; saves?: number | null;
    caption?: string; published_at?: string; thumbnail_url?: string }[];
}

export function tiktokProfileHandle(url: URL): string | null {
  if (!/(^|\.)tiktok\.com$/.test(url.hostname)) return null;
  const m = url.pathname.match(/^\/@([^/]+)\/?$/);
  return m ? decodeURIComponent(m[1]!) : null;
}

/** Reads a TikTok profile page: follower count and the posts visible on screen with their views. */
export function readTikTokProfile(doc: Document, url: URL): ProfileSnapshot | null {
  const handle = tiktokProfileHandle(url);
  if (!handle) return null;
  const data = jsonScript(doc, 'script#__UNIVERSAL_DATA_FOR_REHYDRATION__');
  const info = get(data, ['__DEFAULT_SCOPE__', 'webapp.user-detail', 'userInfo']);
  const sameUser = String(get(info, ['user', 'uniqueId']) ?? '').toLowerCase() === handle.toLowerCase();
  const followers = sameUser ? num(get(info, ['stats', 'followerCount'])) ?? parseCount(text(doc, '[data-e2e="followers-count"]')) ?? undefined
    : parseCount(text(doc, '[data-e2e="followers-count"]')) ?? undefined;
  const seen = new Set<string>();
  const items: ProfileSnapshot['items'] = [];
  for (const a of Array.from(doc.querySelectorAll<HTMLAnchorElement>('a[href*="/video/"]'))) {
    const m = a.getAttribute('href')?.match(/\/@([^/]+)\/video\/(\d{8,25})/);
    if (!m || m[1]!.toLowerCase() !== handle.toLowerCase() || seen.has(m[2]!)) continue;
    seen.add(m[2]!);
    const box = a.closest('[data-e2e="user-post-item"]') ?? a;
    const views = parseCount(box.querySelector('[data-e2e="video-views"]')?.textContent) ?? undefined;
    items.push({ platform_id: m[2]!, url: `https://www.tiktok.com/@${handle}/video/${m[2]}`, ...(views !== undefined ? { views } : {}) });
    if (items.length >= 60) break;
  }
  return { platform: 'tiktok', handle, ...(followers !== undefined ? { followers } : {}), items };
}
