import { median } from '@vl/core';

export interface PostPoint { published_at: string | null; views: number | null; format: 'long' | 'short'; alert?: boolean; tags?: string[] }

export interface AccountInsights {
  posts: number; perDay: number | null; perWeek: number | null; medianViews: number | null; outlierRate: number | null;
  bestDay: { day: string; median: number; posts: number } | null;
  bestTime: { from: number; to: number; median: number; posts: number } | null;
  formats: { format: 'long' | 'short'; posts: number; median: number | null }[];
  topTags: { name: string; posts: number }[];
}

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** Weekday (Mon..Sun) and hour (0-23) of a moment in a time zone. */
export function localSlot(iso: string, timeZone: string): { day: string; hour: number } | null {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', hour: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(t));
    const day = parts.find((p) => p.type === 'weekday')?.value ?? '';
    const hour = Number(parts.find((p) => p.type === 'hour')?.value);
    return DAYS.includes(day) && hour >= 0 && hour < 24 ? { day, hour } : null;
  } catch { return null; }
}

function best<K>(groups: Map<K, number[]>, minPosts: number): { key: K; median: number; posts: number } | null {
  let top: { key: K; median: number; posts: number } | null = null;
  for (const [key, views] of groups) {
    if (views.length < minPosts) continue;
    const m = median(views)!;
    if (!top || m > top.median) top = { key, median: m, posts: views.length };
  }
  return top;
}

/**
 * How a creator posts and what works for them, from their recent posts: posts a week, middle views, how often a post
 * is an outlier, the weekday and 3-hour window (in the viewer's time zone) whose posts get the most views, and formats.
 */
export function accountInsights(posts: PostPoint[], o: { timeZone: string; now?: number; days?: number }): AccountInsights {
  const now = o.now ?? Date.now();
  const days = o.days ?? 90;
  const from = now - days * 86400_000;
  const recent = posts.filter((p) => !p.published_at || Date.parse(p.published_at) >= from);
  const dated = recent.filter((p) => p.published_at);
  const withViews = recent.filter((p) => p.views != null);
  let rate: number | null = null;
  if (dated.length >= 2) {
    let times = dated.map((p) => Date.parse(p.published_at!)).sort((a, b) => a - b);
    // Posts from before these 90 days are known too (more than the 3 a profile can pin): then all 90 days are counted
    const whole = posts.filter((p) => p.published_at && Date.parse(p.published_at) < from).length > 3;
    // Else only the newest posts are known: count from the oldest of them, leaving out up to 3 that may be older pinned ones
    if (!whole && times.length >= 12) times = times.slice(3);
    rate = times.length / (whole ? days : Math.max(times.length >= 12 ? 1 : 7, (now - times[0]!) / 86400_000));
  }
  const perDay = rate == null ? null : Math.round(rate * 10) / 10, perWeek = rate == null ? null : Math.round(rate * 70) / 10;
  const byDay = new Map<string, number[]>(), byTime = new Map<number, number[]>();
  for (const p of dated) {
    if (p.views == null) continue;
    const s = localSlot(p.published_at!, o.timeZone);
    if (!s) continue;
    byDay.set(s.day, [...(byDay.get(s.day) ?? []), p.views]);
    const block = Math.floor(s.hour / 3) * 3;
    byTime.set(block, [...(byTime.get(block) ?? []), p.views]);
  }
  const d = best(byDay, 2), t = best(byTime, 2);
  const formats = (['short', 'long'] as const).map((f) => {
    const list = recent.filter((p) => p.format === f);
    return { format: f, posts: list.length, median: median(list.flatMap((p) => (p.views != null ? [p.views] : []))) };
  }).filter((f) => f.posts > 0);
  const tags = new Map<string, number>();
  recent.forEach((p) => new Set(p.tags ?? []).forEach((n) => tags.set(n, (tags.get(n) ?? 0) + 1)));
  return {
    posts: recent.length, perDay, perWeek, medianViews: median(withViews.map((p) => p.views!)),
    outlierRate: withViews.length ? recent.filter((p) => p.alert).length / withViews.length : null,
    bestDay: d ? { day: d.key, median: d.median, posts: d.posts } : null,
    bestTime: t ? { from: t.key, to: t.key + 3, median: t.median, posts: t.posts } : null,
    formats,
    topTags: [...tags.entries()].map(([name, n]) => ({ name, posts: n })).sort((a, b) => b.posts - a.posts || a.name.localeCompare(b.name)).slice(0, 5),
  };
}

/** "18:00–21:00", or "6 pm–9 pm" in 12-hour locales. */
export function hourRange(from: number, to: number, locale?: string): string {
  const f = (h: number) => new Date(Date.UTC(2026, 0, 1, h % 24)).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
  return `${f(from)}–${f(to)}`;
}
