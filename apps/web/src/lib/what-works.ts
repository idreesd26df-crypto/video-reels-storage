// 0.14.0 What works for a creator: what their better videos have in common, next to the rest of their videos.
import { median } from '@vl/core';
import { shownAsShort } from './model';
import { localSlot, hourRange } from './insights';
import { hookCandidate } from './hooks';
import type { CreatorVideo } from './creators';

export interface Trait { label: string; group: 'opening' | 'length' | 'time' | 'words'; videos: number; median: number; rest: number; times: number }
export interface Works { videos: number; format: 'short' | 'long'; better: Trait[]; worse: Trait[] }

const STOP = new Set(('the and for you your with this that from are was were have has had not but all any can will just out get got how why what when who its his her they them our one two new now more most very into over than then too via off per ' +
  'video videos shorts short reel reels tiktok youtube instagram fyp foryou foryoupage viral part official full').split(' '));
const words = (t: string) => new Set((t.toLowerCase().match(/[\p{L}][\p{L}\p{N}']{2,}/gu) ?? []).filter((w) => !STOP.has(w)));

function lengthOf(s: number, format: 'short' | 'long'): string {
  if (format === 'short') return s <= 15 ? '15 seconds or less' : s <= 30 ? '16 to 30 seconds' : s <= 60 ? '31 to 60 seconds' : 'Over a minute';
  return s < 300 ? 'Under 5 minutes' : s < 600 ? '5 to 10 minutes' : s < 1200 ? '10 to 20 minutes' : 'Over 20 minutes';
}

/**
 * Compares videos of the creator's main format that have been up at least 3 days (newer ones are still collecting views)
 * and at most a year. A trait counts when at least 4 videos have it and 4 don't, and its middle views are 1.3 times the
 * others' or more (or 0.7 or less). It shows what went together, not what caused it.
 */
export function whatWorks(all: CreatorVideo[], o: { timeZone: string; now?: number }): Works | null {
  const now = o.now ?? Date.now();
  const usable = all.filter((v) => v.views != null && v.published_at && now - Date.parse(v.published_at) > 3 * 86400_000 && now - Date.parse(v.published_at) < 365 * 86400_000);
  const shorts = usable.filter(shownAsShort).length;
  const format = shorts * 2 >= usable.length ? 'short' : 'long';
  const list = usable.filter((v) => (shownAsShort(v) ? 'short' : 'long') === format);
  if (list.length < 10) return null;
  const traits = new Map<string, { label: string; group: Trait['group']; on: Set<string> }>();
  const put = (group: Trait['group'], label: string, id: string) => { const t = traits.get(group + label) ?? { label, group, on: new Set<string>() }; t.on.add(id); traits.set(group + label, t); };
  for (const v of list) {
    const text = v.title ?? v.caption ?? '';
    const open = hookCandidate(v)?.text ?? text.split('\n')[0]!.replace(/#\S+/g, '').trim();
    if (open) {
      if (/[?？]/.test(open)) put('opening', 'Asks a question', v.id);
      if (/\d/.test(open)) put('opening', 'Has a number', v.id);
      if (/^(i|we|my)\b/i.test(open)) put('opening', 'Starts with I, we or my', v.id);
      if (/^(how|why|what|when)\b/i.test(open)) put('opening', 'Starts with how, why or what', v.id);
      if (/\b(best|worst|every|never|most|only|secret|stop)\b/i.test(open)) put('opening', 'Uses a strong word (best, every, never…)', v.id);
      if (open.length <= 40) put('opening', 'Short opening (40 letters or less)', v.id);
    }
    if (v.duration_s) put('length', lengthOf(v.duration_s, format), v.id);
    const slot = localSlot(v.published_at!, o.timeZone);
    if (slot) { put('time', `Posted on ${slot.day}`, v.id); const h = Math.floor(slot.hour / 3) * 3; put('time', `Posted ${hourRange(h, h + 3)}`, v.id); }
    for (const w of words(text)) put('words', `“${w}”`, v.id);
  }
  const found: Trait[] = [];
  for (const t of traits.values()) {
    if (t.on.size < 4 || list.length - t.on.size < 4) continue;
    const m = median(list.filter((v) => t.on.has(v.id)).map((v) => v.views!))!, rest = median(list.filter((v) => !t.on.has(v.id)).map((v) => v.views!))!;
    if (rest > 0) found.push({ label: t.label, group: t.group, videos: t.on.size, median: m, rest, times: m / rest });
  }
  // At most 2 words, so one topic doesn't fill the list
  const pick = (l: Trait[]) => { let w = 0; return l.filter((t) => t.group !== 'words' || ++w <= 2).slice(0, 5); };
  return { videos: list.length, format,
    better: pick(found.filter((t) => t.times >= 1.3).sort((a, b) => b.times - a.times || b.videos - a.videos)),
    worse: pick(found.filter((t) => t.times <= 0.7).sort((a, b) => a.times - b.times || b.videos - a.videos)) };
}
