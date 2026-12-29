// 0.14.0 Growth: how a creator's totals changed, from the readings the library kept (one a day at most).
import { sb } from './client';
import { toCount } from '@vl/core';
import { missingUpdate } from './creators';

export interface Point { day: string; followers: number | null; views: number | null; videos: number | null; likes: number | null }
export type History = Map<string, Point[]>;
/** `days` is how far apart the two readings really are; null when there aren't two to compare. */
export interface Gain { gained: number; days: number; from: number }

const DAY = 86400_000;
const at = (p: Point) => Date.parse(`${p.day}T00:00:00Z`);

export function parseHistory(raw: unknown): History {
  const out: History = new Map();
  for (const [id, list] of Object.entries((raw ?? {}) as Record<string, unknown[][]>))
    out.set(id, list.map((r) => ({ day: String(r[0]), followers: toCount(r[1]), views: toCount(r[2]), videos: toCount(r[3]), likes: toCount(r[4]) })));
  return out;
}

export async function loadHistory(lib: string): Promise<History> {
  const { data, error } = await sb().rpc('account_history', { lib, days: 90 });
  if (error) { if (missingUpdate(error)) return new Map(); throw new Error(error.message); }
  return parseHistory(data);
}

/** The change over about `days` days: the newest reading against the one closest to that long before it. */
export function gain(points: Point[] | undefined, key: 'followers' | 'views' | 'videos' | 'likes', days: number, now = Date.now()): Gain | null {
  const known = (points ?? []).filter((p) => p[key] != null);
  const last = known[known.length - 1];
  // An old newest reading says nothing about these days
  if (!last || now - at(last) > days * DAY) return null;
  const goal = at(last) - days * DAY;
  const base = known.slice(0, -1).filter((p) => at(p) >= goal - (days / 2) * DAY).sort((a, b) => Math.abs(at(a) - goal) - Math.abs(at(b) - goal))[0];
  if (!base) return null;
  return { gained: last[key]! - base[key]!, days: Math.round((at(last) - at(base)) / DAY), from: base[key]! };
}

/** Growth as a share of where it started, per 30 days, so a small and a big creator compare fairly. */
export const monthlyRate = (g: Gain | null) => (g && g.from > 0 && g.days > 0 ? (g.gained / g.from) * (30 / g.days) : null);

/** The daily check reads every tracked YouTube channel. When one was last read, if that is over 36 hours ago; else null. */
export function lateCheck(rows: { platform: string; tracked: boolean; last_checked_at: string | null; added_at?: string | null }[], now = Date.now()): { last: string | null; count: number } | null {
  const late = rows.filter((a) => a.platform === 'youtube' && a.tracked && now - Date.parse(a.last_checked_at ?? a.added_at ?? new Date(now).toISOString()) > 36 * 3600_000);
  if (!late.length) return null;
  return { count: late.length, last: late.map((a) => a.last_checked_at).filter(Boolean).sort().pop() ?? null };
}
