import type { ReadResult } from '../types';

export function meta(doc: Document, key: string): string | undefined {
  const el = doc.querySelector(`meta[property="${key}"], meta[name="${key}"]`);
  const v = el?.getAttribute('content')?.trim();
  return v ? v : undefined;
}

/**
 * Whether the page's <head> tags (og:*, description) describe the video with this id. TikTok and Instagram move between
 * videos without reloading, so tags written at page load can belong to the first video. False when og:url or the
 * canonical link names a different page; true when neither is there (nothing says otherwise).
 */
export function headIsFor(doc: Document, id: string): boolean {
  const named = meta(doc, 'og:url') ?? doc.querySelector('link[rel="canonical"]')?.getAttribute('href')?.trim();
  return !named || named.includes(id);
}

export function text(doc: ParentNode, selector: string): string | undefined {
  const v = doc.querySelector(selector)?.textContent?.trim();
  return v ? v : undefined;
}

export function jsonScript(doc: Document, selector: string): unknown {
  const raw = doc.querySelector(selector)?.textContent;
  if (!raw) return undefined;
  try { return JSON.parse(raw); } catch { return undefined; }
}

/** Finds `name = {...}` in inline scripts and parses the object, respecting strings and nesting. */
export function assignedJson(doc: Document, name: string): unknown {
  for (const s of Array.from(doc.querySelectorAll('script:not([src])'))) {
    const src = s.textContent ?? '';
    const at = src.indexOf(name);
    if (at < 0) continue;
    const start = src.indexOf('{', at);
    if (start < 0) continue;
    let depth = 0, inStr = false, esc = false;
    for (let i = start; i < src.length; i++) {
      const c = src[i];
      if (inStr) {
        if (esc) esc = false;
        else if (c === '\\') esc = true;
        else if (c === '"') inStr = false;
      } else if (c === '"') inStr = true;
      else if (c === '{') depth++;
      else if (c === '}' && --depth === 0) {
        try { return JSON.parse(src.slice(start, i + 1)); } catch { break; }
      }
    }
  }
  return undefined;
}

export function get(obj: unknown, path: string[]): unknown {
  let cur: unknown = obj;
  for (const k of path) {
    if (cur == null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[k];
  }
  return cur;
}

export function num(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v) && v >= 0) return Math.round(v);
  if (typeof v === 'string' && /^\d+$/.test(v)) return Number(v);
  return undefined;
}

export function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() ? v.trim() : undefined;
}

const TRACKED = ['title', 'caption', 'author_handle', 'thumbnail_url', 'published_at'] as const;
const STAT_KEYS = ['views', 'likes', 'comments', 'shares'] as const;

/** Removes empty fields and lists which tracked fields could not be read. */
export function finish(r: ReadResult, statKeys: readonly (typeof STAT_KEYS)[number][] = STAT_KEYS): ReadResult {
  const out: ReadResult = { ...r };
  const unread: string[] = [];
  for (const k of TRACKED) if (out[k] === undefined) { delete out[k]; unread.push(k); }
  const stats = { ...(out.stats ?? {}) };
  for (const k of statKeys) if (stats[k] === undefined) { delete stats[k]; unread.push(k); }
  for (const k of Object.keys(stats) as (keyof typeof stats)[]) if (stats[k] === undefined) delete stats[k];
  if (Object.keys(stats).length) out.stats = stats; else delete out.stats;
  out.unread_fields = unread;
  return out;
}
