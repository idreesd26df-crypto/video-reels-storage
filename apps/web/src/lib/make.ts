// 0.12.0: from idea to posted. The words to read while filming, the text to post on each platform, one idea per hook,
// and the plan as a calendar file. Works on what an idea already has; nothing here needs the AI or a database change.
import type { Script } from './assist';
import { addDays } from './dates';
import type { PipelineItem, PostPlatform } from './pipeline';

/** A script kept on an idea; `words` is what the person typed for the teleprompter (it wins over the AI's beats). */
export type OwnScript = Script & { words?: string };
export const emptyScript = (hook?: string | null): OwnScript => ({ kind: 'script', hooks: hook ? [hook] : [], beats: [], on_screen_text: [], cta: '', caption: '', hashtags: [], length_seconds: null });

const isScript = (s: unknown): s is OwnScript => !!s && typeof s === 'object' && (s as { kind?: unknown }).kind === 'script';
export function scriptOf(it: Pick<PipelineItem, 'script' | 'hook'>): OwnScript {
  if (isScript(it.script)) return { ...emptyScript(), ...it.script };
  // A creator brief keeps its words and caption beside the brief
  const b = (it.script ?? {}) as Partial<OwnScript>;
  return { ...emptyScript(it.hook), ...(b.words ? { words: b.words } : {}), ...(b.caption ? { caption: b.caption } : {}), ...(Array.isArray(b.hashtags) ? { hashtags: b.hashtags } : {}) };
}
/** The idea's script (or brief) with these fields put in; everything else in it stays. */
export const withScript = (it: Pick<PipelineItem, 'script' | 'hook'>, put: Partial<Pick<OwnScript, 'words' | 'caption' | 'hashtags'>>): Record<string, unknown> => ({ ...(it.script ?? emptyScript(it.hook)), ...put });

/** What to say, top to bottom: the person's own words, else hook, beats and call to action, else the hook and notes. */
export function spokenText(it: Pick<PipelineItem, 'script' | 'hook' | 'notes'>): string {
  const s = scriptOf(it);
  if (s.words?.trim()) return s.words.trim();
  const said = s.beats.map((b) => String(b?.say ?? '').trim()).filter(Boolean);
  if (!said.length) return [it.hook, it.notes].map((x) => x?.trim()).filter(Boolean).join('\n\n');
  const same = (a: string, b: string) => a.toLowerCase().replace(/\W+/g, '') === b.toLowerCase().replace(/\W+/g, '');
  const hook = (it.hook ?? s.hooks[0] ?? '').trim(), cta = s.cta.trim();
  // The first beat is usually one of the hook options: the chosen hook takes its place
  const rest = hook && (/hook/i.test(s.beats[0]?.label ?? '') || s.hooks.some((h) => same(h, said[0]!))) ? said.slice(1) : said;
  return [hook, ...rest, cta && !rest.some((x) => same(x, cta)) ? cta : ''].filter(Boolean).join('\n\n');
}
export const countWords = (t: string) => t.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
/** Seconds it takes to say the text at this many words a minute. */
export const sayingSeconds = (t: string, wpm: number) => Math.round((countWords(t) / wpm) * 60);

/** What each platform takes, and where its upload page is. */
export const POSTING: Record<PostPlatform, { max: number; tags: number | null; upload: string }> = {
  tiktok: { max: 4000, tags: null, upload: 'https://www.tiktok.com/tiktokstudio/upload' },
  reels: { max: 2200, tags: 5, upload: 'https://www.instagram.com/' },
  shorts: { max: 5000, tags: null, upload: 'https://www.youtube.com/upload' },
  youtube: { max: 5000, tags: null, upload: 'https://www.youtube.com/upload' },
};
export const YT_TITLE = 100;
export const isYouTube = (p: PostPlatform) => p === 'shorts' || p === 'youtube';

/** Hashtags from whatever was typed ("#a, b  c"): no #, no repeats, at most 30. */
export function readTags(text: string): string[] {
  const seen = new Set<string>();
  return text.split(/[\s,#]+/).map((t) => t.replace(/[^\p{L}\p{M}\p{N}_]/gu, '')).filter((t) => t && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase())).slice(0, 30);
}
/** The text to paste on one platform, with only as many hashtags as it takes, and what to fix first. */
export function postText(p: PostPlatform, caption: string, tags: string[]): { text: string; left: number; note: string | null } {
  const { max, tags: most } = POSTING[p];
  const used = most == null ? tags : tags.slice(0, most);
  const text = [caption.trim(), used.map((t) => `#${t}`).join(' ')].filter(Boolean).join('\n\n');
  const left = max - [...text].length;
  return { text, left, note: left < 0 ? `${-left} characters too long` : used.length < tags.length ? `Only the first ${most} hashtags: Instagram takes no more` : null };
}

/** One idea per hook, to post the same video with different openings and see which wins: the hooks this idea isn't using. */
export function hookTests(it: Pick<PipelineItem, 'title' | 'script' | 'hook'>): { title: string; hook: string; script: OwnScript }[] {
  if (!isScript(it.script)) return [];
  const s = scriptOf(it), now = (it.hook ?? s.hooks[0] ?? '').trim();
  return s.hooks.map((h) => String(h).trim()).filter((h, i, a) => h && h !== now && a.indexOf(h) === i)
    .map((hook, i) => ({ title: `${it.title.slice(0, 180)} · hook ${i + 2}`, hook, script: { ...s, words: undefined, hooks: [hook, ...s.hooks.filter((h) => h !== hook)] } }));
}

const esc = (s: string) => s.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\r?\n/g, '\\n');
/** Lines over 75 bytes are folded, as calendar apps expect. */
function fold(line: string): string {
  const out: string[] = []; let cur = '', bytes = 0;
  for (const ch of line) { const n = new TextEncoder().encode(ch).length; if (bytes + n > 74) { out.push(cur); cur = ' '; bytes = 1; } cur += ch; bytes += n; }
  return [...out, cur].join('\r\n');
}
/** The dated ideas as a calendar file (all-day events), for a phone's or Google's calendar. Importing it again updates them. */
export function calendarFile(items: Pick<PipelineItem, 'id' | 'title' | 'due_date' | 'hook' | 'stage' | 'platforms'>[], name: string, now = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]|\.\d+/g, ''), day = (d: string) => d.replace(/-/g, '');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Video Library//Plan//EN', `X-WR-CALNAME:${esc(name)}`,
    ...items.filter((i) => i.due_date).flatMap((i) => ['BEGIN:VEVENT', `UID:${i.id}@video-library`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${day(i.due_date!)}`, `DTEND;VALUE=DATE:${day(addDays(i.due_date!, 1))}`,
      `SUMMARY:${esc(`${i.stage === 'posted' ? '✓ ' : ''}${i.title}`)}`, ...(i.hook || i.platforms?.length ? [`DESCRIPTION:${esc([i.hook, i.platforms?.join(', ')].filter(Boolean).join('\n'))}`] : []), 'END:VEVENT']),
    'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
}
