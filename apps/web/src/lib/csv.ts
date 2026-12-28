import { bestStats, hookOf, outlier, type VideoRow } from './model';

/**
 * One spreadsheet cell. Text that starts like a formula (= + - @, tab or return) gets a leading apostrophe so a
 * caption copied from someone else's video can't run as a formula in Excel or Google Sheets.
 */
export function csvCell(v: unknown): string {
  if (v == null) return '';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(headers: string[], rows: unknown[][]): string {
  return [headers, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

const PLATFORM: Record<string, string> = { youtube: 'YouTube', tiktok: 'TikTok', instagram: 'Instagram' };

export function libraryCsv(rows: VideoRow[], folders: { id: string; name: string }[] = []): string {
  const folderName = new Map(folders.map((f) => [f.id, f.name]));
  return toCsv(
    ['Saved', 'Platform', 'Format', 'Title', 'Caption', 'Creator', 'Views', 'Likes', 'Comments', 'Outlier (x usual)', 'Hook', 'Tags', 'Products', 'Folder', 'Saved by', 'Notes', 'Link'],
    rows.map((v) => {
      const s = bestStats(v);
      return [v.created_at.slice(0, 10), PLATFORM[v.platform] ?? v.platform, v.format, v.title, v.caption,
        v.accounts ? v.accounts.display_name ?? v.accounts.handle : null, s.views, s.likes, s.comments, outlier(v), hookOf(v),
        v.video_tags.flatMap((t) => (t.tags ? [`${t.tags.kind}: ${t.tags.name}`] : [])).join('; '),
        v.video_products.flatMap((p) => (p.products ? [p.products.name] : [])).join('; '),
        v.folder_id ? folderName.get(v.folder_id) ?? null : null, v.profiles?.display_name ?? null, v.notes, v.url];
    }),
  );
}

export interface CsvItem {
  title: string; stage: string; due_date: string | null; assignee_id: string | null; platforms?: string[] | null; hook?: string | null;
  notes?: string | null; product_id?: string | null; repurpose?: Record<string, boolean> | null; videos?: { url?: string | null } | null;
  kind?: string; series?: string | null; work?: { result?: { link?: string; views?: number; spend?: number; sales?: number }; channels?: Record<string, string | null> };
}
export function pipelineCsv(items: CsvItem[], people: { user_id: string; display_name: string }[] = [], products: { id: string; name: string }[] = [], channels: { id: string; name: string }[] = []): string {
  const who = new Map(people.map((p) => [p.user_id, p.display_name]));
  const prod = new Map(products.map((p) => [p.id, p.name]));
  return toCsv(['Title', 'Stage', 'Due', 'Assigned to', 'Post on', 'Posted on', 'Hook', 'Product', 'Notes', 'Reference video', 'Type', 'Series', 'Posted link', 'Views', 'Spent', 'Sales', 'Channels'],
    items.map((i) => [i.title, i.stage, i.due_date, i.assignee_id ? who.get(i.assignee_id) ?? null : null, (i.platforms ?? []).join('; '),
      Object.entries(i.repurpose ?? {}).filter(([, done]) => done).map(([p]) => p).join('; '), i.hook ?? null,
      i.product_id ? prod.get(i.product_id) ?? null : null, i.notes ?? null, i.videos?.url ?? null,
      i.kind ?? null, i.series ?? null, i.work?.result?.link ?? null, i.work?.result?.views ?? null, i.work?.result?.spend ?? null, i.work?.result?.sales ?? null,
      channels.filter((c) => i.work?.channels && c.id in i.work.channels).map((c) => c.name).join('; ')]));
}

/** Downloads any text file (Markdown, plain text) with a safe file name. */
export function downloadText(name: string, text: string, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  const a = document.createElement('a');
  a.href = url; a.download = name.replace(/[^\w.-]+/g, '-'); a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Saves text as a .csv file (with a byte-order mark so Excel reads accents and emoji right). */
export function downloadCsv(name: string, text: string) {
  const url = URL.createObjectURL(new Blob(['\ufeff', text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = name.replace(/[^\w.-]+/g, '-'); a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
