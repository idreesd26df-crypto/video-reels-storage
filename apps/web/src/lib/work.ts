// 0.13.0: the work on an idea. Which steps each sort of video needs and what comes next, its shot list with prompts for
// AI picture and video tools, adding many ideas at once, and which posted ones did best.
import { addDays } from './dates';
import { STAGES, type Stage } from './model';
import type { PipelineItem } from './pipeline';
import { spokenText } from './make';

export type Kind = 'content' | 'ad' | 'film' | 'shop';
type StepBy = 'scripted' | 'made';
/** Every step in the order it is worked on; `by` is the stage an idea reaches once this and the ones before are done. */
export const STEPS = [
  { id: 'brief', label: 'Offer and brief', by: 'scripted' },
  { id: 'script', label: 'Hook and script', by: 'scripted' },
  { id: 'cast', label: 'Characters and look', by: 'scripted' },
  { id: 'shots', label: 'Shot list', by: 'scripted' },
  { id: 'sample', label: 'Get the product', by: 'made' },
  { id: 'film', label: 'Film', by: 'made' },
  { id: 'pictures', label: 'Make the pictures', by: 'made' },
  { id: 'clips', label: 'Make the clips', by: 'made' },
  { id: 'voice', label: 'Voices', by: 'made' },
  { id: 'sound', label: 'Music and sound', by: 'made' },
  { id: 'edit', label: 'Edit and captions', by: 'made' },
  { id: 'cover', label: 'Cover', by: 'made' },
  { id: 'check', label: 'Check claims and AI label', by: 'made' },
] as const satisfies readonly { id: string; label: string; by: StepBy }[];
export type StepId = (typeof STEPS)[number]['id'];
export const KINDS: { id: Kind; label: string; steps: StepId[] }[] = [
  { id: 'content', label: 'Social video', steps: ['script', 'film', 'edit', 'cover'] },
  { id: 'ad', label: 'AI ad / UGC', steps: ['brief', 'script', 'cast', 'shots', 'pictures', 'clips', 'voice', 'edit', 'check'] },
  { id: 'film', label: 'AI film / drama', steps: ['script', 'cast', 'shots', 'pictures', 'clips', 'voice', 'sound', 'edit', 'cover'] },
  { id: 'shop', label: 'Shop video', steps: ['brief', 'script', 'sample', 'film', 'edit', 'check'] },
];
export const kindOf = (k: Kind) => KINDS.find((x) => x.id === k) ?? KINDS[0]!;
export const stepLabel = (id: StepId) => STEPS.find((s) => s.id === id)!.label;

export interface Shot { picture: string; motion: string; line: string; seconds: number | null; done?: boolean }
export interface Result { link?: string; views?: number; spend?: number; sales?: number }
export interface Work { done?: StepId[]; look?: string; shots?: Shot[]; result?: Result;
  /** The channels it goes on, each with the day it was posted there (null: not yet). */
  channels?: Record<string, string | null> }

const rank = (s: Stage) => STAGES.findIndex((x) => x.id === s);
/** An idea's steps. A step also counts as done when the idea's stage is already past it (dragged there, or made before 0.13). */
export function stepsOf(it: Pick<PipelineItem, 'kind' | 'stage' | 'work'>): { id: StepId; label: string; done: boolean }[] {
  return kindOf(it.kind).steps.map((id) => {
    const s = STEPS.find((x) => x.id === id)!;
    return { id, label: s.label, done: rank(it.stage) >= rank(s.by) || !!it.work.done?.includes(id) };
  });
}
/** Ticks or unticks one step; the idea moves to Scripted or Made when the steps for it are all done, and back when not. */
export function toggleStep(it: Pick<PipelineItem, 'kind' | 'stage' | 'work'>, id: StepId): { done: StepId[]; stage: Stage } {
  const now = stepsOf(it).filter((s) => s.done).map((s) => s.id);
  const done = now.includes(id) ? now.filter((x) => x !== id) : kindOf(it.kind).steps.filter((x) => x === id || now.includes(x));
  if (it.stage === 'posted') return { done: now, stage: 'posted' };
  const left = kindOf(it.kind).steps.filter((x) => !done.includes(x)).map((x) => STEPS.find((s) => s.id === x)!.by);
  return { done, stage: left.includes('scripted') ? 'saved' : left.length ? 'scripted' : 'made' };
}
/** The next thing to do for an idea: its first open step, then posting it, then (ads and shop videos) how it did. */
export type NextId = StepId | 'post' | 'result';
export function nextOf(it: Pick<PipelineItem, 'kind' | 'stage' | 'work'>): NextId | null {
  if (it.stage === 'posted') return (it.kind === 'ad' || it.kind === 'shop') && !hasResult(it) ? 'result' : null;
  return stepsOf(it).find((s) => !s.done)?.id ?? 'post';
}
export const nextLabel = (n: NextId) => (n === 'post' ? 'Post it' : n === 'result' ? 'Add the results' : stepLabel(n));
/** Ideas by what they need next, in working order, so one kind of job is done for all of them in one go. */
export function byNext<T extends Pick<PipelineItem, 'kind' | 'stage' | 'work'>>(items: T[]): { id: NextId; label: string; items: T[] }[] {
  return ([...STEPS.map((s) => s.id), 'post', 'result'] as NextId[])
    .map((id) => ({ id, label: nextLabel(id), items: items.filter((i) => nextOf(i) === id) })).filter((g) => g.items.length);
}

/* Shots */
export const picturePrompt = (s: Shot, look = '') => [s.picture.trim(), look.trim()].filter(Boolean).join('. ').replace(/\.\. /g, '. ');
export const clipPrompt = (s: Shot, look = '') => [s.motion.trim() || s.picture.trim(), s.line.trim() && `They say: "${s.line.trim()}"`, look.trim()].filter(Boolean).join('. ').replace(/\.\. /g, '. ');
export function shotsText(title: string, shots: Shot[], look = ''): string {
  return [title.toUpperCase(), ...(look.trim() ? [`LOOK: ${look.trim()}`] : []),
    ...shots.map((s, i) => [`SHOT ${i + 1}${s.seconds ? ` (${s.seconds}s)` : ''}`, `Picture: ${picturePrompt(s, look)}`, `Clip: ${clipPrompt(s, look)}`, ...(s.line.trim() ? [`Voice: ${s.line.trim()}`] : [])].join('\n'))].join('\n\n');
}
/** A shot list from the idea's script: one shot for each beat, else one for each paragraph of its words. */
export function shotsFromScript(it: Pick<PipelineItem, 'script' | 'hook' | 'notes'>): Shot[] {
  const s = it.script as { words?: string; beats?: { say?: string; show?: string }[] } | null;
  if (!s?.words?.trim() && s?.beats?.length) return s.beats.map((b) => ({ picture: String(b.show ?? ''), motion: '', line: String(b.say ?? ''), seconds: null }));
  return spokenText(it).split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).map((line) => ({ picture: '', motion: '', line, seconds: null }));
}
export const MAX_SHOTS = 60;
/** Reads an AI's answer (or typed lines): "picture | movement | spoken line | seconds" on each line, and "LOOK: ..." */
export function readShots(text: string): { look: string | null; shots: Shot[] } {
  let look: string | null = null; const shots: Shot[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim().replace(/^\|/, '').replace(/\|$/, (m) => (raw.trim().startsWith('|') ? '' : m)).replace(/^\s*(?:[-*•]\s+|\d+[.)]\s+)/, '').trim();
    const l = line.match(/^\W*look\W*:\W*(.+)$/i);
    if (l) { look = l[1]!.replace(/\*+$/, '').trim().slice(0, 1500); continue; }
    if (!line.includes('|') || /^[\s|:-]+$/.test(line)) continue;
    let cells = line.split('|').map((c) => c.trim());
    if (/^(shot\s*)?#?\d+$/i.test(cells[0]!) && cells.length > 2) cells = cells.slice(1); // a numbered column of its own
    if (/^\W*(picture|image|shot|no\.?)?\W*$/i.test(cells[0]!) && /^\W*(movement|motion|picture)\W*$/i.test(cells[1] ?? '')) continue; // the table's heading
    const said = (cells[2] ?? '').replace(/^["“]|["”]$/g, '');
    const sec = Number((cells[3] ?? '').match(/\d+(\.\d+)?/)?.[0]);
    shots.push({ picture: cells[0]!.slice(0, 600), motion: (cells[1] ?? '').slice(0, 300), line: /^(-|–|—|none|no line|n\/a)?$/i.test(said) ? '' : said.slice(0, 300), seconds: sec > 0 ? sec : null });
  }
  return { look, shots: shots.slice(0, MAX_SHOTS) };
}
const MAKES: Record<Kind, string> = { content: 'short social video', ad: 'UGC-style ad made with AI tools', film: 'episode of an AI-made micro drama', shop: 'short video that sells a product' };
/** What to ask any free AI chat for a shot list; its answer is pasted back in. */
export function shotsPrompt(it: Pick<PipelineItem, 'title' | 'kind' | 'script' | 'hook' | 'angle' | 'notes' | 'series' | 'work'>, product?: string | null): string {
  const words = spokenText(it);
  return [`Write the shot list for a vertical (9:16) ${MAKES[it.kind]}.`, `Title: ${it.title}`, it.series && `Series or campaign: ${it.series}`, product && `Product: ${product}`,
    it.hook && `Opening line: ${it.hook}`, it.angle && `Angle: ${it.angle}`, words && `Script:\n${words}`, it.work.look && `Keep this look exactly: ${it.work.look}`,
    `Answer with nothing but these lines:\n${it.work.look ? '' : 'LOOK: one line describing each character (age, face, hair, clothes), the place, light and camera style, to repeat in every shot\n'}picture | movement | spoken line | seconds`,
    'One line for each shot, 5 to 15 shots, 3 to 8 seconds each. "picture" describes the still image in full, naming who is in it. "movement" is what moves and what the camera does. Use - when nobody speaks. The first shot must stop someone scrolling.'
      + (it.kind === 'film' ? ' End on a cliffhanger.' : it.kind === 'ad' || it.kind === 'shop' ? ' End with the product and what to do next. Do not invent claims, prices or reviews.' : '')].filter(Boolean).join('\n\n');
}

/** A fresh idea like this one: the episode after the last of its series (same look, new script; `titles` are the series' ideas), else the same video to make again. */
const EPISODE = /^(.*\bEp(?:isode)? )(\d+)/i;
export const isEpisode = (title: string) => EPISODE.test(title);
export function another(it: PipelineItem, titles: string[] = []): Pick<PipelineItem, 'title' | 'kind' | 'series' | 'platforms' | 'product_id' | 'assignee_id' | 'work'> & Partial<Pick<PipelineItem, 'hook' | 'angle' | 'script' | 'video_id'>> {
  const ep = it.title.match(EPISODE), look: Work = it.work.look ? { look: it.work.look } : {};
  if (it.work.channels) Object.assign(look, { channels: noPosts(it.work.channels) });
  const same = { kind: it.kind, series: it.series, platforms: it.platforms, product_id: it.product_id, assignee_id: it.assignee_id };
  if (ep) return { ...same, title: `${ep[1]}${Math.max(Number(ep[2]), ...titles.map((t) => Number(t.match(EPISODE)?.[2] ?? 0))) + 1}`, work: look };
  return { ...same, title: `${it.title.slice(0, 190)} · again`, hook: it.hook, angle: it.angle ?? null, script: it.script, video_id: it.video_id, work: { ...look, ...freshShots(it.work) } };
}
/** The same channels, posted on none of them yet. */
export const noPosts = (c: Record<string, string | null>) => Object.fromEntries(Object.keys(c).map((id) => [id, null]));
/** The shot list with nothing made yet. */
export const freshShots = (w: Work): Work => (w.shots?.length ? { shots: w.shots.map(({ done: _, ...s }) => s) } : {});

/* Many ideas at once */
export const MAX_BULK = 200;
export interface NewIdea { title: string; hook: string | null; angle?: string | null }
/** One idea a line, "title | hook"; list marks, numbers and repeats are dropped. */
export function readIdeas(text: string): NewIdea[] {
  const seen = new Set<string>();
  return text.split(/\r?\n/).map((l) => l.trim().replace(/^(?:[-*•]\s+|\d+[.)]\s+)/, '').split('|').map((c) => c.trim()))
    .filter(([t]) => t && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase()))
    .map(([title, hook]) => ({ title: title!.slice(0, 200), hook: hook?.slice(0, 500) || null }));
}
export const episodes = (series: string, from: number, count: number): NewIdea[] =>
  Array.from({ length: Math.max(0, Math.min(MAX_BULK, count)) }, (_, i) => ({ title: `${series.trim().slice(0, 180)} · Ep ${from + i}`, hook: null }));
/** Every hook with every angle, one idea each, to test them against each other. */
export function variations(name: string, hooks: string[], angles: string[]): NewIdea[] {
  const as = angles.length ? angles : [null];
  return as.flatMap((angle, a) => hooks.map((hook, h) => ({ title: `${name.trim().slice(0, 170) || 'Ad'} · ${angle ? `angle ${a + 1}, ` : ''}hook ${h + 1}`, hook: hook.slice(0, 500), angle: angle?.slice(0, 500) ?? null })));
}
export const lines = (t: string) => [...new Set(t.split(/\r?\n/).map((l) => l.trim().replace(/^(?:[-*•]\s+|\d+[.)]\s+)/, '')).filter(Boolean))];
/** Posting days for n ideas: so many a day from the first day on, weekends left out if asked. */
export function spreadDates(n: number, start: string, perDay: number, weekdaysOnly: boolean): string[] {
  const out: string[] = [];
  for (let day = start; out.length < n; day = addDays(day, 1)) {
    const w = new Date(`${day}T00:00:00Z`).getUTCDay();
    if (weekdaysOnly && (w === 0 || w === 6)) continue;
    for (let i = 0; i < Math.max(1, perDay) && out.length < n; i++) out.push(day);
  }
  return out;
}
/** What to ask any free AI chat for a list of ideas; its answer is pasted back in. */
export function ideasPrompt(kind: Kind, about: string, n: number): string {
  return [`Give me ${n} ideas for a ${MAKES[kind]}${about.trim() ? ` about: ${about.trim()}` : ''}.`,
    kind === 'film' ? 'They are the episodes of one story, in order. Each one ends on a cliffhanger.' : 'Make each one clearly different: another problem, person, proof or surprise.',
    `Answer with nothing but ${n} lines, one for each, written as:\ntitle | the first line people hear`, 'Titles under 80 characters. No numbers in front. First lines under 12 words.'
      + (kind === 'ad' || kind === 'shop' ? ' Do not invent claims, prices or reviews.' : '')].join('\n\n');
}

/* How it did */
export const hasResult = (it: Pick<PipelineItem, 'work'>) => { const r = it.work.result; return r?.views != null || r?.spend != null || r?.sales != null; };
/** Sales for each 1 spent (ROAS); null when nothing was spent. */
export const roas = (r?: Result) => (r?.spend && r.sales != null ? r.sales / r.spend : null);
/** Posted ideas with numbers by series, the best first: by sales for each 1 spent, then sales, then views. */
export function ranked<T extends Pick<PipelineItem, 'work' | 'series'>>(items: T[]): { series: string | null; items: T[]; spend: number; sales: number; views: number }[] {
  const score = (i: T) => { const r = i.work.result; return [roas(r) ?? -1, r?.sales ?? -1, r?.views ?? -1]; };
  const groups = new Map<string | null, T[]>();
  for (const i of items.filter(hasResult)) groups.set(i.series ?? null, [...(groups.get(i.series ?? null) ?? []), i]);
  const sum = (l: T[], k: 'spend' | 'sales' | 'views') => l.reduce((n, i) => n + (i.work.result?.[k] ?? 0), 0);
  return [...groups].map(([series, l]) => ({ series, items: l.sort((a, b) => { const x = score(a), y = score(b); return y[0]! - x[0]! || y[1]! - x[1]! || y[2]! - x[2]!; }), spend: sum(l, 'spend'), sales: sum(l, 'sales'), views: sum(l, 'views') }))
    .sort((a, b) => (a.series === null ? 1 : b.series === null ? -1 : b.sales - a.sales || b.views - a.views));
}
