// The quick tag and note panel on the page's Save button (kept free of chrome.* and the DOM so it can be tested).
import type { Folder, Tag } from './messages';

export interface QuickPatch {
  video_id: string; library_id: string;
  tags: { kind: 'hook' | 'format' | 'product' | 'custom'; name: string }[];
  notes?: string; folder_id?: string;
}

/** One spelling per tag everywhere (web, extension, phone): trimmed, single spaces, lower case, at most 40 characters. */
export function tagName(raw: string): string { return raw.replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 40); }

/** The library's tags of one kind to offer as chips: most used first when counts are known, else by name, at most `n`. */
export function chipsFor(tags: (Tag & { uses?: number })[], kind: Tag['kind'], n = 10): string[] {
  return [...new Map(tags.filter((t) => t.kind === kind).map((t) => [tagName(t.name), t])).values()]
    .sort((a, b) => (b.uses ?? 0) - (a.uses ?? 0) || a.name.localeCompare(b.name))
    .slice(0, n).map((t) => tagName(t.name));
}

/** A note added from the page goes under any note already there, never over it. */
export function mergeNotes(existing: string | null | undefined, added: string | null | undefined): string | null {
  const a = (added ?? '').trim(); const e = (existing ?? '').trim();
  if (!a) return e || null;
  if (!e) return a.slice(0, 5000);
  if (e.includes(a)) return e;
  return `${e}\n${a}`.slice(0, 5000);
}

/** The patch to send, or null when nothing was picked (Done with nothing changed just closes the panel). */
export function buildPatch(p: { video_id: string; library_id: string; picked: { kind: QuickPatch['tags'][number]['kind']; name: string }[]; note?: string; folder_id?: string; folders?: Folder[] }): QuickPatch | null {
  const seen = new Set<string>();
  const tags = p.picked.flatMap((t) => {
    const name = tagName(t.name); const key = `${t.kind}:${name}`;
    if (!name || seen.has(key)) return [];
    seen.add(key); return [{ kind: t.kind, name }];
  }).slice(0, 20);
  const notes = p.note?.trim() ? p.note.trim().slice(0, 5000) : undefined;
  const folder_id = p.folder_id && (!p.folders || p.folders.some((f) => f.id === p.folder_id)) ? p.folder_id : undefined;
  if (!tags.length && !notes && !folder_id) return null;
  return { video_id: p.video_id, library_id: p.library_id, tags, ...(notes ? { notes } : {}), ...(folder_id ? { folder_id } : {}) };
}

/** A short line for the button once the panel's changes are in. */
export function patchSummary(p: QuickPatch): string {
  const bits = [p.tags.length ? `${p.tags.length} tag${p.tags.length === 1 ? '' : 's'}` : '', p.notes ? 'note' : '', p.folder_id ? 'folder' : ''].filter(Boolean);
  return bits.length ? `Added ${bits.join(', ')}` : 'Nothing changed';
}
