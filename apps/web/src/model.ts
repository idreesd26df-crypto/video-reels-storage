import type { Platform, TagKind } from '@vl/core';

export interface VideoRow {
  id: string;
  platform: Platform;
  platform_id: string;
  format: 'long' | 'short';
  url: string;
  title: string | null;
  caption: string | null;
  notes: string | null;
  thumbnail_url: string | null;
  published_at: string | null;
  created_at: string;
  folder_id: string | null;
  accounts: { handle: string; display_name: string | null } | null;
  profiles: { display_name: string } | null;
  video_stats: { views: number | null; likes: number | null; comments: number | null; taken_at: string }[];
  video_tags: { added_by: 'member' | 'ai'; tags: { kind: TagKind; name: string } | null }[];
}

export interface Filters {
  search: string;
  platform: Platform | '';
  format: 'long' | 'short' | '';
  tag: string; // "kind:name"
  folder: string;
  sort: 'newest' | 'views' | 'likes';
}

export const emptyFilters: Filters = { search: '', platform: '', format: '', tag: '', folder: '', sort: 'newest' };

export function latestStats(v: VideoRow) {
  return [...v.video_stats].sort((a, b) => b.taken_at.localeCompare(a.taken_at))[0];
}

/** Latest known value of each count, even if the newest reading left it empty. */
export function bestStats(v: VideoRow) {
  const sorted = [...v.video_stats].sort((a, b) => b.taken_at.localeCompare(a.taken_at));
  const pick = (k: 'views' | 'likes' | 'comments') => sorted.find((s) => s[k] != null)?.[k] ?? null;
  return { views: pick('views'), likes: pick('likes'), comments: pick('comments') };
}

export function tagKey(t: { kind: TagKind; name: string }) { return `${t.kind}:${t.name}`; }

export function applyFilters(rows: VideoRow[], f: Filters): VideoRow[] {
  const q = f.search.trim().toLowerCase();
  const out = rows.filter((v) => {
    if (f.platform && v.platform !== f.platform) return false;
    if (f.format && v.format !== f.format) return false;
    if (f.folder && v.folder_id !== f.folder) return false;
    if (f.tag && !v.video_tags.some((vt) => vt.tags && tagKey(vt.tags) === f.tag)) return false;
    if (q) {
      const hay = [v.title, v.caption, v.notes, v.accounts?.handle, v.accounts?.display_name,
        ...v.video_tags.map((t) => t.tags?.name)].filter(Boolean).join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  const val = (v: VideoRow, k: 'views' | 'likes') => bestStats(v)[k] ?? -1;
  if (f.sort === 'views') out.sort((a, b) => val(b, 'views') - val(a, 'views'));
  else if (f.sort === 'likes') out.sort((a, b) => val(b, 'likes') - val(a, 'likes'));
  else out.sort((a, b) => b.created_at.localeCompare(a.created_at));
  return out;
}

export function formatCount(n: number | null | undefined): string {
  if (n == null) return '—';
  if (n >= 1e9) return `${(n / 1e9).toFixed(1).replace(/\.0$/, '')}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1).replace(/\.0$/, '')}K`;
  return String(n);
}
