// 0.9.0: the answers TikTok and Instagram already fetched for an open profile, read as they arrive.
// Runs in the page's own world (a MAIN-world content script) because only there can it see the page's requests. It only
// looks: it never sends a request of its own, never repeats one, never scrolls, never reloads. Each answer the page asked
// for is copied (Response.clone) and read for the profile's videos and their counts; the page gets its answer untouched.
// Only the parsed videos (ids and numbers) are passed to the extension's page script, by window.postMessage.
import { instagramProfileName, parseInstagramFeed, parseTikTokItemList, type FeedItem } from '../../../packages/core/src/creator-stats';

export const FEED_SOURCE = 'vl-feed-v1';
/** Answers bigger than this are left alone (a profile page answer is a few hundred KB at most). */
export const FEED_MAX_BYTES = 6_000_000;

export type FeedPlatform = 'tiktok' | 'instagram';

/** Is this request one of the profile's own video lists (and is the page a profile)? */
export function isFeedUrl(platform: FeedPlatform, rawUrl: string, pagePath: string): boolean {
  let u: URL;
  try { u = new URL(rawUrl, 'https://www.example.com'); } catch { return false; }
  if (platform === 'tiktok') return /^\/api\/post\/item_list\/?$/.test(u.pathname);
  // Instagram: only while a profile is open, only its GraphQL and clips/feed lists (never other requests)
  if (!instagramProfileName(new URL(pagePath, 'https://www.instagram.com'))) return false;
  return /^\/(graphql\/query|api\/graphql)\/?$/.test(u.pathname) || /^\/api\/v1\/(clips\/user|feed\/user)\//.test(u.pathname);
}

/** The videos in one answer (text as the page received it). Empty when it isn't JSON or holds none. */
export function itemsFromBody(platform: FeedPlatform, text: string): FeedItem[] {
  if (!text || text.length > FEED_MAX_BYTES) return [];
  const t = text.replace(/^for \(;;\);/, '');
  let body: unknown;
  try { body = JSON.parse(t); } catch { return []; }
  return platform === 'tiktok' ? parseTikTokItemList(body) : parseInstagramFeed(body);
}

interface HookWindow {
  location: { hostname: string; pathname: string; origin: string };
  fetch: typeof fetch;
  XMLHttpRequest: { prototype: XMLHttpRequest };
  postMessage(message: unknown, targetOrigin: string): void;
}

/** Wraps the page's fetch and XMLHttpRequest so their profile list answers are read too. Installs once per page. */
export function installFeedHook(win: HookWindow & Record<string, unknown>): boolean {
  const platform: FeedPlatform | null = /(^|\.)tiktok\.com$/.test(win.location.hostname) ? 'tiktok' : /(^|\.)instagram\.com$/.test(win.location.hostname) ? 'instagram' : null;
  if (!platform || win.__vlFeedHook) return false;
  Object.defineProperty(win, '__vlFeedHook', { value: true });
  const post = (items: FeedItem[]) => {
    if (items.length) win.postMessage({ source: FEED_SOURCE, platform, items: items.slice(0, 200) }, win.location.origin);
  };
  const read = (text: string) => { try { post(itemsFromBody(platform, text)); } catch { /* never disturb the page */ } };
  const wanted = (url: unknown) => { try { return isFeedUrl(platform, String(url), win.location.pathname); } catch { return false; } };

  const origFetch = win.fetch;
  if (typeof origFetch === 'function') {
    const wrapped = function (this: unknown, ...args: Parameters<typeof fetch>) {
      const p = origFetch.apply(this, args);
      try {
        const target = args[0];
        const url = typeof target === 'string' ? target : target instanceof URL ? target.href : (target as Request | undefined)?.url;
        if (url && wanted(url)) {
          p.then((res) => {
            try {
              const len = Number(res.headers.get('content-length') ?? 0);
              if (res.ok && len <= FEED_MAX_BYTES) res.clone().text().then(read, () => undefined);
            } catch { /* never disturb the page */ }
          }, () => undefined);
        }
      } catch { /* never disturb the page */ }
      return p;
    };
    win.fetch = wrapped as typeof fetch;
  }

  const proto = win.XMLHttpRequest?.prototype as (XMLHttpRequest & { __vlUrl?: string }) | undefined;
  if (proto) {
    const open = proto.open;
    const send = proto.send;
    proto.open = function (this: XMLHttpRequest & { __vlUrl?: string }, ...args: unknown[]) {
      try { this.__vlUrl = String(args[1]); } catch { /* ignore */ }
      return (open as (...a: unknown[]) => void).apply(this, args);
    } as typeof proto.open;
    proto.send = function (this: XMLHttpRequest & { __vlUrl?: string }, ...args: unknown[]) {
      try {
        if (this.__vlUrl && wanted(this.__vlUrl)) {
          this.addEventListener('load', () => {
            try {
              if (this.status < 200 || this.status >= 300) return;
              if (this.responseType === '' || this.responseType === 'text') read(this.responseText);
              else if (this.responseType === 'json' && this.response) post(platform === 'tiktok' ? parseTikTokItemList(this.response) : parseInstagramFeed(this.response));
            } catch { /* never disturb the page */ }
          });
        }
      } catch { /* ignore */ }
      return (send as (...a: unknown[]) => void).apply(this, args);
    } as typeof proto.send;
  }
  return true;
}

/**
 * The page script's side: keeps the videos the page's own lists held (checked again here, since any script on the page
 * could post a message), per platform, at most 2000.
 */
export class FeedStore {
  private items = new Map<string, FeedItem & { pageHandle?: string }>();
  /** True once a list answer arrived on this page (so likes and comments can be shown). */
  seen = false;
  constructor(private platform: FeedPlatform) {}

  /** Takes a window message; returns how many videos it added or updated. */
  accept(data: unknown, pageHandle: string | null): number {
    const d = data as { source?: unknown; platform?: unknown; items?: unknown } | null;
    if (!d || d.source !== FEED_SOURCE || d.platform !== this.platform || !Array.isArray(d.items)) return 0;
    const idRe = this.platform === 'tiktok' ? /^\d{8,25}$/ : /^[A-Za-z0-9_-]{5,40}$/;
    const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 1e15 ? Math.round(v) : null);
    let n = 0;
    for (const raw of d.items.slice(0, 200)) {
      const i = (raw ?? {}) as Record<string, unknown>;
      const id = typeof i.platform_id === 'string' ? i.platform_id : '';
      if (!idRe.test(id)) continue;
      const handle = typeof i.handle === 'string' && /^[a-z0-9._]{1,30}$/.test(i.handle) ? i.handle : undefined;
      const url = this.platform === 'tiktok' ? `https://www.tiktok.com/@${handle ?? pageHandle ?? ''}/video/${id}` : `https://www.instagram.com/reel/${id}/`;
      const item: FeedItem & { pageHandle?: string } = {
        platform: this.platform, platform_id: id, ...(handle ? { handle } : {}), url,
        ...(typeof i.caption === 'string' && i.caption.trim() ? { caption: i.caption.trim().slice(0, 2000) } : {}),
        ...(typeof i.published_at === 'string' && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(i.published_at) ? { published_at: i.published_at } : {}),
        ...(typeof i.thumbnail_url === 'string' && /^https:\/\/[^\s"'<>]{1,2040}$/.test(i.thumbnail_url) ? { thumbnail_url: i.thumbnail_url } : {}),
        views: count(i.views), likes: count(i.likes), comments: count(i.comments), shares: count(i.shares), saves: count(i.saves),
        ...(i.pinned === true ? { pinned: true } : {}), from: 'feed',
        ...(handle ? {} : pageHandle ? { pageHandle } : {}),
      };
      this.items.delete(id);
      this.items.set(id, item);
      n++;
    }
    while (this.items.size > 2000) this.items.delete(this.items.keys().next().value!);
    if (n) this.seen = true;
    return n;
  }

  /** The videos of one creator (by the author the answer named, else the profile open when it arrived). */
  forHandle(handle: string): FeedItem[] {
    const h = handle.toLowerCase();
    return [...this.items.values()].filter((i) => (i.handle ?? i.pageHandle) === h).map(({ pageHandle: _p, ...rest }) => rest);
  }

  clear() { this.items.clear(); this.seen = false; }
}
