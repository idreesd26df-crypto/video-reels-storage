// 0.13.0: working as a team. Who may open what (the database holds the same rules), tasks, and how each person is doing.
import { useEffect, useState } from 'react';
import { sb } from './client';
import { must } from './data';
import { localDate } from './dates';
import type { Role } from './model';
import { ITEM_SELECT, moveItem, type Person, type PipelineItem } from './pipeline';
import { stepsOf, toggleStep, type StepId } from './work';

/* Access */
export const AREAS = [
  { id: 'library', label: 'Library', what: 'Saved videos, inbox, hooks and notes' },
  { id: 'competitors', label: 'Competitors', what: 'Creators, their numbers and alerts' },
  { id: 'products', label: 'Products', what: 'Products and what they earn' },
  { id: 'pipeline', label: 'Pipeline', what: 'Every idea, the week plan and the calendar' },
] as const;
export type Area = (typeof AREAS)[number]['id'];
export type Level = 'off' | 'see' | 'add';
export type Access = 'manager' | 'editor' | 'team' | 'viewer';
export const ACCESS: { id: Access; label: string; what: string }[] = [
  { id: 'manager', label: 'Manager', what: 'Changes everything, gives out tasks and approves work' },
  { id: 'editor', label: 'Editor', what: 'Saves, tags, tracks and plans everywhere' },
  { id: 'team', label: 'Team member', what: 'Sees only their own tasks and the parts you switch on' },
  { id: 'viewer', label: 'Viewer', what: 'Looks at everything and comments, changes nothing' },
];
export interface Rights { role: Role; manager?: boolean | null; areas?: string[] | null }
export interface Member extends Rights { user_id: string; display_name: string; paused: boolean }

export const accessOf = (m: Rights): Access | 'owner' => (m.role === 'owner' ? 'owner' : m.areas ? 'team' : m.role === 'viewer' ? 'viewer' : m.manager ? 'manager' : 'editor');
export const accessLabel = (m: Rights) => { const a = accessOf(m); return a === 'owner' ? 'Owner' : ACCESS.find((x) => x.id === a)!.label; };
export const rightsFor = (a: Access, areas: string[]): Required<Rights> => ({ role: a === 'manager' || a === 'editor' ? 'editor' : 'viewer', manager: a === 'manager', areas: a === 'team' ? areas : null });
export const levelOf = (areas: string[], a: Area): Level => (areas.includes(`${a}+`) ? 'add' : areas.includes(a) ? 'see' : 'off');
export const withLevel = (areas: string[], a: Area, l: Level) => [...areas.filter((x) => x !== a && x !== `${a}+`), ...(l === 'add' ? [a, `${a}+`] : l === 'see' ? [a] : [])];
/** "Library (can add), Products, 2 channels": what a team member can open. */
export function areasText(areas: string[]): string {
  const parts: string[] = AREAS.flatMap((a) => { const l = levelOf(areas, a.id); return l === 'off' ? [] : [l === 'add' ? `${a.label} (can add)` : a.label]; });
  const ch = areas.filter((a) => a.startsWith('ch:')).length;
  if (ch) parts.push(`${ch} ${ch === 1 ? 'channel' : 'channels'}`);
  return parts.join(', ') || 'Only their own tasks';
}
export const canSee = (l: Rights | null | undefined, a: Area) => !!l && (!l.areas || l.areas.includes(a) || (a === 'pipeline' && l.areas.some((x) => x.startsWith('ch:'))));
export const canAdd = (l: Rights | null | undefined, a: Area) => !!l && (l.areas ? l.areas.includes(`${a}+`) : l.role !== 'viewer');
export const canManage = (l: Rights | null | undefined) => !!l && !l.areas && (l.role === 'owner' || (l.role === 'editor' && !!l.manager));

export async function loadMembers(lib: string): Promise<Member[]> {
  const [names, rows] = await Promise.all([must(sb().rpc('library_people', { lib })) as Promise<Person[]>,
    must(sb().from('library_members').select('user_id, role, areas, manager, paused').eq('library_id', lib)) as Promise<Omit<Member, 'display_name'>[]>]);
  return names.map((n) => ({ paused: false, ...n, ...rows.find((r) => r.user_id === n.user_id) }));
}

/** The names in a library, read once and shared by every "Added by" on the screen. */
const names = new Map<string, Promise<Map<string, string>>>();
export function useNames(lib: string): Map<string, string> {
  const [got, setGot] = useState<Map<string, string>>(() => new Map());
  useEffect(() => {
    let live = true;
    let p = names.get(lib);
    if (!p) { p = (must(sb().rpc('library_people', { lib })) as Promise<Person[]>).then((l) => new Map(l.map((x) => [x.user_id, x.display_name]))); names.set(lib, p); p.catch(() => names.delete(lib)); }
    p.then((m) => { if (live) setGot(m); }, () => undefined);
    return () => { live = false; };
  }, [lib]);
  return got;
}
export const forgetNames = () => names.clear();

/* Tasks */
export type TaskStatus = 'todo' | 'submitted' | 'changes' | 'done';
export interface Task {
  id: string; library_id: string; item_id: string | null; step: StepId | null; title: string; details: string | null; assignee_id: string; created_by: string | null; due: string | null; status: TaskStatus;
  link: string | null; note: string | null; feedback: string | null; sent_back: number; first_submitted_at: string | null; submitted_at: string | null; approved_at: string | null; created_at: string;
}
export const isLate = (t: Pick<Task, 'due' | 'status'>, today = localDate()) => !!t.due && t.due < today && (t.status === 'todo' || t.status === 'changes');
/** Handed in by the end of its day, in the reader's own time zone. */
export const onTime = (t: Pick<Task, 'due' | 'first_submitted_at'>) => !t.due || (!!t.first_submitted_at && localDate(new Date(t.first_submitted_at)) <= t.due);

export async function loadTasks(lib: string): Promise<Task[]> {
  const all: Task[] = [];
  for (let from = 0; ; from += 1000) {
    const rows = await must(sb().from('tasks').select('*').eq('library_id', lib).order('due', { ascending: true, nullsFirst: false }).order('created_at', { ascending: false }).order('id').range(from, from + 999)) as Task[];
    all.push(...rows);
    if (rows.length < 1000) return all;
  }
}
/** A person's list in the order to work on it. */
export function myWork(tasks: Task[], me: string, today = localDate()): { id: string; label: string; tasks: Task[] }[] {
  const mine = tasks.filter((t) => t.assignee_id === me);
  const open = mine.filter((t) => t.status === 'todo');
  const groups = [
    { id: 'changes', label: 'Sent back to you', tasks: mine.filter((t) => t.status === 'changes') },
    { id: 'late', label: 'Late', tasks: open.filter((t) => isLate(t, today)) },
    { id: 'today', label: 'Today', tasks: open.filter((t) => t.due === today) },
    { id: 'next', label: 'Coming up', tasks: open.filter((t) => !!t.due && t.due > today) },
    { id: 'any', label: 'No date', tasks: open.filter((t) => !t.due) },
    { id: 'waiting', label: 'Waiting for approval', tasks: mine.filter((t) => t.status === 'submitted') },
    { id: 'done', label: 'Approved', tasks: mine.filter((t) => t.status === 'done').sort((a, b) => (b.approved_at ?? '').localeCompare(a.approved_at ?? '')).slice(0, 30) },
  ];
  return groups.filter((g) => g.tasks.length);
}

export interface PersonResult { id: string; open: number; late: number; waiting: number; done: number; onTime: number | null; sentBack: number; views: number; sales: number }
/** How each person is doing since a day (null: ever). Views and sales are those of the videos they did approved work on. */
export function teamResults(tasks: Task[], items: Pick<PipelineItem, 'id' | 'work'>[], since: string | null, today = localDate()): PersonResult[] {
  const results = new Map(items.map((i) => [i.id, i.work.result]));
  return [...new Set(tasks.map((t) => t.assignee_id))].map((id) => {
    const mine = tasks.filter((t) => t.assignee_id === id);
    const done = mine.filter((t) => t.status === 'done' && (!since || localDate(new Date(t.approved_at ?? t.created_at)) >= since));
    const dated = done.filter((t) => t.due);
    const r = [...new Set(done.flatMap((t) => (t.item_id ? [t.item_id] : [])))].map((i) => results.get(i));
    return { id, open: mine.filter((t) => t.status === 'todo' || t.status === 'changes').length, late: mine.filter((t) => isLate(t, today)).length, waiting: mine.filter((t) => t.status === 'submitted').length,
      done: done.length, onTime: dated.length ? dated.filter(onTime).length / dated.length : null, sentBack: done.reduce((n, t) => n + t.sent_back, 0),
      views: r.reduce((n, x) => n + (x?.views ?? 0), 0), sales: r.reduce((n, x) => n + (x?.sales ?? 0), 0) };
  }).sort((a, b) => b.done - a.done);
}

/** Tells the people concerned on their phones and computers; who that is, the server works out. Never holds anything up. */
export function tell(ids: string[]) { if (ids.length) void Promise.resolve(sb().functions.invoke('enrich-video', { body: { taskIds: ids } })).catch(() => undefined); }

export async function giveTasks(lib: string, rows: Pick<Task, 'item_id' | 'step' | 'title' | 'details' | 'assignee_id' | 'due'>[]) {
  const data = await must(sb().from('tasks').insert(rows.map((r) => ({ library_id: lib, ...r }))).select('id')) as { id: string }[];
  tell(data.map((d) => d.id));
}
export async function submitTask(id: string, link: string, note: string) {
  await must(sb().rpc('submit_task', { t: id, work_link: link.trim(), work_note: note.trim() }));
  tell([id]);
}
/** The stage an idea reaches with a step (or, without one, all of its work) approved; null: it stays where it is. */
export function stageAfter(it: Pick<PipelineItem, 'kind' | 'stage' | 'work'>, step: StepId | null) {
  if (it.stage === 'posted' || it.stage === 'made') return null;
  if (!step) return 'made' as const;
  if (!stepsOf(it).some((s) => s.id === step)) return null; // not a step of this sort of video (its type was changed)
  const to = toggleStep({ ...it, work: { ...it.work, done: (it.work.done ?? []).filter((x) => x !== step) } }, step).stage;
  return to === it.stage || (to === 'saved') ? null : to;
}
export async function reviewTask(t: Task, approve: boolean, comment: string) {
  await must(sb().rpc('review_task', { t: t.id, approve, comment: comment.trim() }));
  tell([t.id]);
  if (!approve || !t.item_id) return;
  const it = await loadItem(t.item_id);
  const to = it && stageAfter(it, t.step);
  if (it && to) await moveItem(it, to, it.due_date);
}
export async function loadItem(id: string): Promise<(PipelineItem & { products: { name: string; url: string | null } | null }) | null> {
  const rows = await must(sb().from('pipeline_items').select(`${ITEM_SELECT}, products(name, url)`).eq('id', id)) as (PipelineItem & { products: { name: string; url: string | null } | null })[];
  const it = rows[0];
  return it ? { ...it, kind: it.kind ?? 'content', work: it.work ?? {} } : null;
}
