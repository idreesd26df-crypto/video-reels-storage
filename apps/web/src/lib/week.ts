import { addDays } from './dates';
import type { Person, PipelineItem } from './pipeline';

export const NOBODY = 'Nobody yet';

/** The Monday of the week a YYYY-MM-DD date falls in. */
export function mondayOf(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dow = new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay(); // 0 = Sunday
  return addDays(ymd, -((dow + 6) % 7));
}

export const weekDays = (monday: string) => Array.from({ length: 7 }, (_, i) => addDays(monday, i));

export interface WeekRow { key: string; name: string; days: Record<string, PipelineItem[]>; total: number; posted: number }
export interface WeekPlan { days: string[]; rows: WeekRow[]; unscheduled: PipelineItem[]; count: number }

/**
 * What each person has planned for the week starting `monday`: one row per member who can make things (owners and
 * editors, by name), then "Nobody yet" for ideas with no owner or whose owner left. Ideas with no date that aren't posted
 * are listed apart, so they can be given a day.
 */
export function weekPlan(items: PipelineItem[], people: Person[], monday: string): WeekPlan {
  const days = weekDays(monday);
  const makers = people.filter((p) => p.role !== 'viewer').sort((a, b) => a.display_name.localeCompare(b.display_name));
  const empty = () => Object.fromEntries(days.map((d) => [d, [] as PipelineItem[]]));
  const rows: WeekRow[] = makers.map((p) => ({ key: p.user_id, name: p.display_name, days: empty(), total: 0, posted: 0 }));
  const nobody: WeekRow = { key: '', name: NOBODY, days: empty(), total: 0, posted: 0 };
  let count = 0;
  for (const it of items) {
    if (!it.due_date || !(it.due_date in nobody.days)) continue;
    const row = rows.find((r) => r.key === it.assignee_id) ?? nobody;
    row.days[it.due_date]!.push(it);
    row.total++; if (it.stage === 'posted') row.posted++;
    count++;
  }
  if (nobody.total > 0 || rows.length === 0) rows.push(nobody);
  return { days, rows, unscheduled: items.filter((i) => !i.due_date && i.stage !== 'posted'), count };
}
