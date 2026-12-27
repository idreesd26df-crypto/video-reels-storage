import { toCsv } from './csv';
import { accountLabel, formatCount } from './model';
import type { HookEntry, HookSource } from './hooks';

/** The group for hooks nobody has given a hook type yet. */
export const UNTYPED = 'No hook type yet';
const SOURCE: Record<HookSource, string> = { breakdown: 'AI breakdown', caption: 'Caption opening line', title: 'Video title' };
const PLATFORM: Record<string, string> = { youtube: 'YouTube', tiktok: 'TikTok', instagram: 'Instagram' };

export interface SwipeGroup { type: string; hooks: HookEntry[] }

const byViews = (a: HookEntry, b: HookEntry) => (b.views ?? -1) - (a.views ?? -1) || (b.outlier ?? 0) - (a.outlier ?? 0);

/**
 * Hooks grouped by hook type for a swipe file: each hook once, under its first hook type; the biggest groups first
 * (ties by name), hooks with no type last; inside a group, most views first.
 */
export function groupSwipe(hooks: HookEntry[]): SwipeGroup[] {
  const m = new Map<string, HookEntry[]>();
  for (const h of hooks) {
    const type = h.hookTags[0] ?? UNTYPED;
    m.set(type, [...(m.get(type) ?? []), h]);
  }
  return [...m.entries()].map(([type, list]) => ({ type, hooks: [...list].sort(byViews) }))
    .sort((a, b) => Number(a.type === UNTYPED) - Number(b.type === UNTYPED) || b.hooks.length - a.hooks.length || a.type.localeCompare(b.type));
}

const creator = (h: HookEntry) => (h.video.accounts ? accountLabel({ platform: h.video.platform, handle: h.video.accounts.handle, display_name: h.video.accounts.display_name }) : null);
/** The facts after a hook: views, how far above usual, platform, creator. */
function facts(h: HookEntry): string[] {
  return [h.views != null ? `${formatCount(h.views)} views` : null, h.outlier != null ? `${h.outlier}x usual` : null, creator(h)].filter((x): x is string => !!x);
}
const count = (n: number) => `${n} hook${n === 1 ? '' : 's'}`;

/** Markdown special characters in someone else's caption are written literally, so the list stays a list. */
const mdText = (s: string) => s.replace(/([\\`*_[\]<>#|])/g, '\\$1').replace(/\s+/g, ' ').trim();

export function swipeMarkdown(title: string, hooks: HookEntry[], date: string): string {
  const out = [`# ${mdText(title)}`, '', `_${count(hooks.length)} · ${date}_`, ''];
  for (const g of groupSwipe(hooks)) {
    out.push(`## ${mdText(g.type)} (${g.hooks.length})`, '');
    g.hooks.forEach((h, i) => {
      const link = /^https?:\/\//.test(h.video.url) ? `[${PLATFORM[h.video.platform] ?? h.video.platform}](${h.video.url.replace(/[()\s]/g, encodeURIComponent)})` : null;
      out.push(`${i + 1}. “${mdText(h.text)}”`, `   ${[...facts(h).map(mdText), link].filter(Boolean).join(' · ')}`);
    });
    out.push('');
  }
  return out.join('\n');
}

export function swipeCsv(hooks: HookEntry[]): string {
  const rows = groupSwipe(hooks).flatMap((g) => g.hooks.map((h) => [g.type === UNTYPED ? '' : g.type, h.text, h.views, h.outlier,
    PLATFORM[h.video.platform] ?? h.video.platform, h.formatTags.join('; '), SOURCE[h.source], creator(h) ?? '', h.video.url]));
  return toCsv(['Hook type', 'Hook', 'Views', 'Outlier (x usual)', 'Platform', 'Formats', 'From', 'Creator', 'Link'], rows);
}

/** For "Copy all": the hooks under each type, ready to paste into notes or a script doc. */
export function swipeText(hooks: HookEntry[]): string {
  return groupSwipe(hooks).map((g) => [`${g.type === UNTYPED ? g.type : g.type.toUpperCase()} (${g.hooks.length})`, ...g.hooks.map((h) => `- ${h.text.replace(/\s+/g, ' ').trim()}`)].join('\n')).join('\n\n');
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** A clean page to print or save as PDF: one section per hook type, big readable hooks, facts underneath. */
export function swipeHtml(title: string, hooks: HookEntry[], date: string): string {
  const groups = groupSwipe(hooks).map((g) => `<section><h2>${esc(g.type)} <small>${g.hooks.length}</small></h2><ol>${
    g.hooks.map((h) => `<li><p class="hook">${esc(h.text)}</p><p class="facts">${esc([...facts(h), PLATFORM[h.video.platform] ?? h.video.platform].join(' · '))}</p></li>`).join('')
  }</ol></section>`).join('');
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>${esc(title)}</title><style>
body{font:14px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;color:#111;max-width:720px;margin:32px auto;padding:0 20px}
h1{font-size:24px;margin:0}.sub{color:#666;margin:4px 0 24px}h2{font-size:13px;text-transform:uppercase;letter-spacing:.08em;color:#5b4cf0;border-bottom:1px solid #ddd;padding-bottom:4px;margin-top:28px}
h2 small{color:#888;font-weight:500}ol{padding-left:22px}li{margin:0 0 12px;break-inside:avoid}.hook{font-size:16px;font-weight:600;margin:0}.facts{color:#666;font-size:12px;margin:2px 0 0}
@media print{body{margin:0 auto}}</style><h1>${esc(title)}</h1><p class="sub">${esc(`${count(hooks.length)} · ${date}`)}</p>${groups}</html>`;
}
