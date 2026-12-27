import { median } from '@vl/core';
import { bestStats, hookOf, outlier, type VideoRow } from './model';

export type HookSource = 'breakdown' | 'caption' | 'title';
export interface HookEntry {
  key: string; text: string; source: HookSource; video: VideoRow;
  views: number | null; outlier: number | null; hookTags: string[]; formatTags: string[];
}

/**
 * The opening line of a caption as a hook: the first line with words in it, hashtags and @mentions at the end
 * dropped, at most 160 characters. Null when it's too short to be a hook (under 3 words).
 */
export function firstLine(text: string | null | undefined): string | null {
  if (!text) return null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/(\s*[#@][\p{L}\p{N}_.]+)+\s*$/u, '').replace(/\s+/g, ' ').trim();
    if (!line) continue;
    if (line.split(' ').filter((w) => /[\p{L}\p{N}]/u.test(w)).length < 3) return null;
    return line.length > 160 ? `${line.slice(0, 157).trimEnd()}…` : line;
  }
  return null;
}

const tagNames = (v: VideoRow, kind: string) => v.video_tags.flatMap((t) => (t.tags?.kind === kind ? [t.tags.name] : []));

/**
 * Every hook in the library, best first: kept AI breakdown hooks, then caption first lines (and long-video titles).
 * Archived and tracked posts are left out unless asked. The same line saved twice keeps the version with more views.
 */
export function collectHooks(rows: VideoRow[], opts: { includeTracked?: boolean; includeCaptions?: boolean } = {}): HookEntry[] {
  const byText = new Map<string, HookEntry>();
  for (const v of rows) {
    if (v.archived_at || (!opts.includeTracked && v.source === 'tracked')) continue;
    const views = bestStats(v).views;
    const base = { video: v, views, outlier: outlier(v), hookTags: tagNames(v, 'hook'), formatTags: tagNames(v, 'format') };
    const found: { text: string; source: HookSource }[] = [];
    const kept = hookOf(v);
    if (kept) found.push({ text: kept, source: 'breakdown' });
    if (opts.includeCaptions !== false) {
      const cap = firstLine(v.caption);
      if (cap) found.push({ text: cap, source: 'caption' });
      else if (v.title && v.format === 'long') { const t = firstLine(v.title); if (t) found.push({ text: t, source: 'title' }); }
    }
    for (const f of found) {
      const k = f.text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
      if (!k) continue;
      const prev = byText.get(k);
      if (!prev || (views ?? -1) > (prev.views ?? -1)) byText.set(k, { key: `${v.id}:${f.source}`, text: f.text, source: f.source, ...base });
    }
  }
  return [...byText.values()];
}

export interface HookFilter { q?: string; hookTag?: string; format?: string; platform?: string; source?: HookSource | ''; sort?: 'views' | 'outlier' | 'newest' }

export function filterHooks(list: HookEntry[], f: HookFilter): HookEntry[] {
  const words = (f.q ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const out = list.filter((h) => {
    if (f.hookTag && !h.hookTags.includes(f.hookTag)) return false;
    if (f.format && !h.formatTags.includes(f.format)) return false;
    if (f.platform && h.video.platform !== f.platform) return false;
    if (f.source && h.source !== f.source) return false;
    const hay = `${h.text} ${h.hookTags.join(' ')} ${h.formatTags.join(' ')}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
  const v = (h: HookEntry) => h.views ?? -1;
  if (f.sort === 'outlier') out.sort((a, b) => (b.outlier ?? 0) - (a.outlier ?? 0) || v(b) - v(a));
  else if (f.sort === 'newest') out.sort((a, b) => b.video.created_at.localeCompare(a.video.created_at));
  else out.sort((a, b) => v(b) - v(a) || (b.outlier ?? 0) - (a.outlier ?? 0));
  return out;
}

export interface HookTypeStat { name: string; videos: number; medianViews: number | null; outliers: number }

/** Which hook types (hook tags) work: how many saved videos use each, their middle view count and how many are outliers. */
export function hookTypeStats(rows: VideoRow[]): HookTypeStat[] {
  const m = new Map<string, { views: number[]; videos: number; outliers: number }>();
  for (const v of rows) {
    if (v.archived_at || v.source === 'tracked') continue;
    const views = bestStats(v).views;
    for (const name of new Set(tagNames(v, 'hook'))) {
      const e = m.get(name) ?? { views: [], videos: 0, outliers: 0 };
      e.videos++; if (views != null) e.views.push(views); if (outlier(v) != null) e.outliers++;
      m.set(name, e);
    }
  }
  return [...m.entries()].map(([name, e]) => ({ name, videos: e.videos, medianViews: median(e.views), outliers: e.outliers }))
    .sort((a, b) => (b.medianViews ?? -1) - (a.medianViews ?? -1) || b.videos - a.videos || a.name.localeCompare(b.name));
}
