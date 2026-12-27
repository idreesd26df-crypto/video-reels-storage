import { median } from '@vl/core';
import { bestStats, hookOf, outlier, shownAsShort, type VideoRow } from './model';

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

const URLISH = /(https?:\/\/|www\.|youtu\.be|\b[a-z0-9-]+\.(com|net|org|io|co|ly|gg|me|tv|shop|store|link)\b)/i;
/** Lines that are channel admin, credits or calls to follow, never what the video opens with. */
const NOT_A_HOOK = new RegExp([
  '\\bsubscribe\\b', '\\bfollow (me|us|for)\\b', '\\blink in (my |the )?bio\\b', '\\bcredits?\\b', '\\bmusic (by|from)\\b', '\\bsong:',
  '\\bprod(\\.|uced)? by\\b', '℗', '©', '\\ball rights reserved\\b', '\\bsponsored by\\b', '\\buse (my )?code\\b', '\\bpatreon\\b',
  '\\bmerch\\b', '\\b(instagram|tiktok|twitter|facebook|snapchat|discord)\\s*:', '\\bm\\/v\\b', '\\bofficial (music )?video\\b',
  '\\bstream(ing)? (now|on)\\b', '\\bdownload (now|on)\\b', '\\bbusiness (inquiries|enquiries|email)\\b', '\\bturn on notifications\\b',
].join('|'), 'i');

/**
 * True when a line reads like the words a video opens with: 3 to 30 words, mostly letters, no link, not a run of hashtags
 * or mentions, and not channel admin (subscribe, credits, music by, codes, social handles).
 */
export function looksLikeHook(line: string | null | undefined): boolean {
  if (!line) return false;
  const t = line.trim();
  if (t.length < 8 || t.length > 200) return false;
  if (URLISH.test(t) || NOT_A_HOOK.test(t)) return false;
  if (/^[#@]/.test(t) || /(^|\s)@\s/.test(t)) return false;
  const words = t.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w) && !/^[#@]/.test(w));
  if (words.length < 3 || words.length > 30) return false;
  const letters = (t.match(/\p{L}/gu) ?? []).length;
  return letters / t.length >= 0.5;
}

/** The first sentence of a caption's first line, when the line runs long (captions often pack several sentences). */
function firstSentence(line: string): string {
  if (line.length <= 120) return line;
  const m = line.match(/^(.{12,160}?[.!?…])(\s|$)/u);
  return m ? m[1]!.trim() : line;
}

/** Words that make a bracketed part of a title a release label, not part of what the video says. */
const LABEL_IN_BRACKETS = /\b(official|m\/v|mv|music video|lyrics?|visuali[sz]er|remaster(ed)?|[48]k|uhd|hd|hq|1080p|720p|audio|explicit|clean version|color coded)\b/i;
/** The same labels written without brackets, anywhere in a title. */
const BARE_LABELS: RegExp[] = [
  /\bofficial(\s+(music|lyrics?|hd|4k|performance))?\s+(video|audio|visuali[sz]er|mv|m\/v)\b/gi,
  /\b(music|lyrics?)\s+video\b/gi,
  /(^|\s)m\/v(?=\s|$|[-|–—:])/gi,
  /\bMV\b/g,
  /\b[48]k\s+remaster(ed)?\b/gi,
];

/**
 * A title as a hook: hashtags dropped, and release labels like "(Official Video)", "(4K Remaster)", "[Lyrics]" or "M/V"
 * removed wherever they are, so "Singer - Song (Official Video) (4K Remaster)" still gives "Singer - Song".
 * Brackets that say something ("(it went wrong)") stay. Only for titles: captions are judged as written.
 */
export function cleanTitle(title: string): string {
  let t = title.replace(/(\s*#[\p{L}\p{N}_]+)+\s*$/u, '');
  t = t.replace(/\s*[([]([^)\]]*)[)\]]/g, (whole, inner: string) => (LABEL_IN_BRACKETS.test(inner) ? ' ' : whole));
  for (const re of BARE_LABELS) t = t.replace(re, ' ');
  // tidy what the labels left behind: empty brackets, doubled or dangling separators (" - | " becomes " - ")
  t = t.replace(/[([]\s*[)\]]/g, ' ').replace(/\s+/g, ' ').trim();
  t = t.replace(/(?<=^|\s)([-|–—:•/])(?:\s+[-|–—:•/])+(?=\s|$)/g, '$1');
  t = t.replace(/^(?:[-|–—:•/]\s+)+/, '').replace(/(?:\s+[-|–—:•/])+$/, '').replace(/^[-|–—:•/]$/, '');
  return t.replace(/\s+/g, ' ').trim();
}

type HookInput = Pick<VideoRow, 'platform' | 'format' | 'title' | 'caption'> & { url?: string | null };

/**
 * The opening line to show for a video, and where it came from (null when nothing reads like a hook):
 * - YouTube long videos: the title. A description's first line is usually links, credits or "subscribe", never the hook.
 * - Shorts, TikToks and Reels: the caption's first sentence if it reads like a hook, else the title if that does.
 */
export function hookCandidate(v: HookInput): { text: string; source: Exclude<HookSource, 'breakdown'> } | null {
  const title = v.title ? cleanTitle(v.title) : '';
  const titleOk = title && looksLikeHook(title) ? (title.length > 160 ? `${title.slice(0, 157).trimEnd()}…` : title) : null;
  if (v.platform === 'youtube' && !shownAsShort(v)) return titleOk ? { text: titleOk, source: 'title' } : null;
  const line = firstLine(v.caption);
  const sentence = line ? firstSentence(line) : null;
  if (sentence && looksLikeHook(sentence)) return { text: sentence, source: 'caption' };
  // TikTok's oEmbed title is the caption itself; only use it when it differs and reads like a hook
  return titleOk && titleOk !== sentence ? { text: titleOk, source: 'title' } : null;
}

const hookKey = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const tagNames = (v: VideoRow, kind: string) => v.video_tags.flatMap((t) => (t.tags?.kind === kind ? [t.tags.name] : []));

/**
 * Every hook in the library, best first: kept AI breakdown hooks, then each video's own opening line (see hookCandidate).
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
      const own = hookCandidate(v);
      if (own && (!kept || hookKey(own.text) !== hookKey(kept))) found.push(own);
    }
    for (const f of found) {
      const k = hookKey(f.text);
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
