// Library search for the popup, kept free of chrome.* and of the client so it can be tested.
import { cutText, tidyHashtags } from '@vl/core';

/** At most this many results in the popup. */
export const SEARCH_LIMIT = 20;

/**
 * A search box's text made safe for a PostgREST filter: characters with a meaning there (commas, brackets, quotes,
 * wildcards, backslashes, colons, dots at the edges) become spaces, runs of spaces collapse, at most 60 characters.
 */
export function cleanQuery(q: string | null | undefined): string {
  return (q ?? '').replace(/[,()*%"'\\:;{}[\]<>|^$]/g, ' ').replace(/^[.#@\s]+|[.\s]+$/g, '').replace(/\s+/g, ' ').trim().slice(0, 60).trim();
}

/** "pov blender" matches "POV: this blender…": the words in order, anything between them. */
export function likePattern(clean: string): string {
  return `*${clean.split(' ').filter(Boolean).join('*')}*`;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The `or` filter for videos matching a search: title, caption or notes contain the words, or the video is by a matching
 * creator or carries a matching tag (their ids found first). Null when there is nothing to search for.
 */
export function searchFilter(q: string, accountIds: string[] = [], videoIds: string[] = []): string | null {
  const clean = cleanQuery(q);
  if (clean.length < 2) return null;
  const p = likePattern(clean);
  const parts = [`title.ilike.${p}`, `caption.ilike.${p}`, `notes.ilike.${p}`];
  const acc = accountIds.filter((id) => UUID.test(id)).slice(0, 50);
  const vid = [...new Set(videoIds.filter((id) => UUID.test(id)))].slice(0, 200);
  if (acc.length) parts.push(`account_id.in.(${acc.join(',')})`);
  if (vid.length) parts.push(`id.in.(${vid.join(',')})`);
  return parts.join(',');
}

export interface SearchHit {
  id: string; platform: 'youtube' | 'tiktok' | 'instagram'; format: 'long' | 'short'; url: string;
  title: string | null; thumbnail_url: string | null; creator: string | null; tags: string[]; inInbox: boolean; at: string;
}

/** A row from the videos query as the popup shows it. */
export function toHit(r: any): SearchHit {
  const title = (r.title ?? r.caption ?? null) as string | null;
  return {
    id: r.id, platform: r.platform, format: r.format, url: r.url,
    title: title ? cutText(tidyHashtags(title), 140) : null,
    thumbnail_url: typeof r.thumbnail_url === 'string' && /^https:\/\//.test(r.thumbnail_url) ? r.thumbnail_url : null,
    creator: r.accounts ? (r.accounts.display_name ?? (r.accounts.handle?.startsWith('UC') ? null : `@${String(r.accounts.handle).replace(/^@/, '')}`)) : null,
    tags: (r.video_tags ?? []).flatMap((t: any) => (t.tags?.name ? [t.tags.name as string] : [])).slice(0, 4),
    inInbox: !!r.in_inbox, at: r.created_at,
  };
}
