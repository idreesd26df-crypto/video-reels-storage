// 0.13.0: the members' own channels and accounts. Which ideas go on which, where they are posted, and which channel is
// running out of videos. (The competitors' accounts are something else: lib/creators.ts.)
import { sb } from './client';
import { must } from './data';
import { addDays, localDate } from './dates';
import { POST_PLATFORMS, type PipelineItem, type PostPlatform } from './pipeline';
import { spreadDates, type Work } from './work';

export interface Channel { id: string; name: string; platform: PostPlatform; url: string | null; niche: string | null; per_week: number; added_by?: string | null; created_at?: string; library_id?: string }
export type NewChannel = Omit<Channel, 'id' | 'added_by' | 'created_at' | 'library_id'>;
export const platformLabel = (p: PostPlatform) => POST_PLATFORMS.find((x) => x.id === p)!.label;
export const loadChannels = (lib: string) => must(sb().from('channels').select('id, name, platform, url, niche, per_week, added_by, created_at, library_id').eq('library_id', lib).order('platform').order('name')) as Promise<Channel[]>;

/** Channels from pasted lines: a profile link, or "name | link | videos a week". Without a link they are on `platform`. */
export function readChannels(text: string, platform: PostPlatform, perWeek: number): NewChannel[] {
  const seen = new Set<string>();
  return text.split(/\r?\n/).map((l) => l.trim().replace(/^(?:[-*•]\s+|\d+[.)]\s+)/, '')).filter(Boolean).flatMap((l) => {
    const cells = l.split('|').map((c) => c.trim()).filter(Boolean);
    const at = cells.findIndex((c) => /^(https?:\/\/)?([\w-]+\.)*(tiktok|instagram|youtube)\.com\//i.test(c));
    const url = at < 0 ? null : /^https?:/i.test(cells[at]!) ? cells[at]! : `https://${cells[at]}`;
    const num = cells.find((c, i) => i > 0 && i !== at && /^\d{1,3}$/.test(c));
    const handle = url?.replace(/[?#].*$/, '').replace(/\/+$/, '').split('/').slice(3).filter((p) => !/^(channel|c|user|shorts|videos|reels)$/i.test(p))[0];
    const name = cells.find((c, i) => i !== at && c !== num) ?? handle;
    if (!name) return [];
    const on: PostPlatform = !url ? platform : /tiktok\.com/i.test(url) ? 'tiktok' : /instagram\.com/i.test(url) ? 'reels' : platform === 'youtube' ? 'youtube' : 'shorts';
    const key = `${on} ${name.toLowerCase()}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ name: name.slice(0, 80), platform: on, url: url?.slice(0, 500) ?? null, niche: null, per_week: num ? Math.min(500, Number(num)) : perWeek }];
  });
}

type Going = Pick<PipelineItem, 'work' | 'platforms' | 'repurpose'>;
/** Puts an idea on exactly these channels. Their platforms are ticked too; a platform is posted once all its channels are. */
export function onChannels(it: Going, ids: string[], all: Channel[]): Going {
  const had = it.work.channels ?? {};
  return settle(it, Object.fromEntries(ids.map((id) => [id, had[id] ?? null])), all);
}
export function postedOn(it: Going, id: string, done: boolean, all: Channel[], today = localDate()): Going {
  return settle(it, { ...it.work.channels, [id]: done ? it.work.channels?.[id] ?? today : null }, all);
}
function settle(it: Going, channels: Record<string, string | null>, all: Channel[]): Going {
  const was = platformsOf(it.work, all), now = platformsOf({ channels }, all);
  // A platform that was there only for its channels goes with the last of them
  const platforms = POST_PLATFORMS.map((p) => p.id).filter((p) => now.has(p) || (it.platforms.includes(p) && !was.has(p)));
  const repurpose = Object.fromEntries(platforms.map((p) => [p, now.has(p) ? now.get(p)! : !!it.repurpose[p]]).filter(([, d]) => d));
  return { work: { ...it.work, channels }, platforms, repurpose };
}
/** The platforms of an idea's channels, and whether it is posted on every channel there. */
function platformsOf(w: Work, all: Channel[]): Map<PostPlatform, boolean> {
  const m = new Map<PostPlatform, boolean>();
  for (const c of all) if (w.channels && c.id in w.channels) m.set(c.platform, (m.get(c.platform) ?? true) && !!w.channels[c.id]);
  return m;
}
export const channelsOf = (it: Pick<PipelineItem, 'work'>, all: Channel[]) => all.filter((c) => it.work.channels && c.id in it.work.channels);

/** Which channels each of n ideas goes on: every idea on all of them, or one channel each in turn. */
export const shareOut = (n: number, ids: string[], each: boolean): string[][] => Array.from({ length: n }, (_, i) => (each && ids.length ? [ids[i % ids.length]!] : ids));
/** Posting days where every channel (or set of channels) has its own run of days: "2 a day" means 2 a day on each. */
export function planDays(sets: string[][], plan: { start: string; perDay: number; weekdays: boolean }): string[] {
  const at = new Map<string, number>(), days = new Map<string, string[]>();
  const keys = sets.map((s) => [...s].sort().join());
  for (const k of new Set(keys)) days.set(k, spreadDates(keys.filter((x) => x === k).length, plan.start, plan.perDay, plan.weekdays));
  return keys.map((k) => { const i = at.get(k) ?? 0; at.set(k, i + 1); return days.get(k)![i]!; });
}

export interface ChannelPlan { channel: Channel; waiting: number; ready: number; late: number; week: number; short: number; until: string | null; last: string | null }
/** How each channel is doing for videos: planned in the next 7 days against its goal, ready to post, late, and until when it is filled. The ones that need videos most come first. */
export function channelPlans(channels: Channel[], items: PipelineItem[], today = localDate()): ChannelPlan[] {
  const end = addDays(today, 6);
  return channels.map((channel) => {
    const mine = items.filter((i) => i.work.channels && channel.id in i.work.channels);
    const open = mine.filter((i) => i.stage !== 'posted' && !i.work.channels![channel.id]);
    const dates = open.flatMap((i) => (i.due_date ? [i.due_date] : [])).sort();
    const last = mine.flatMap((i) => i.work.channels![channel.id] ?? (i.stage === 'posted' && i.due_date ? [i.due_date] : [])).sort().at(-1) ?? null;
    const week = dates.filter((d) => d >= today && d <= end).length;
    return { channel, waiting: open.length, ready: open.filter((i) => i.stage === 'made').length, late: dates.filter((d) => d < today).length, week, short: Math.max(0, channel.per_week - week), until: dates.filter((d) => d >= today).at(-1) ?? null, last };
  }).sort((a, b) => b.short / Math.max(1, b.channel.per_week) - a.short / Math.max(1, a.channel.per_week) || b.short - a.short || a.channel.name.localeCompare(b.channel.name));
}
