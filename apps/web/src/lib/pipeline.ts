import { sb } from './client';
import { must } from './data';
import type { Platform } from '@vl/core';
import type { Stage } from './model';
import type { Kind, Work } from './work';

export type PostPlatform = 'tiktok' | 'reels' | 'shorts' | 'youtube';
export const POST_PLATFORMS: { id: PostPlatform; label: string }[] = [
  { id: 'tiktok', label: 'TikTok' }, { id: 'reels', label: 'Reels' }, { id: 'shorts', label: 'Shorts' }, { id: 'youtube', label: 'YouTube' },
];

export interface PipelineItem {
  id: string; stage: Stage; title: string; due_date: string | null; assignee_id: string | null; version: number; video_id: string | null;
  hook: string | null; angle?: string | null; notes: string | null; script: Record<string, unknown> | null; product_id: string | null;
  platforms: PostPlatform[]; repurpose: Partial<Record<PostPlatform, boolean>>; kind: Kind; series: string | null; work: Work;
  /** 0.13: who added it, and when. */ added_by?: string | null; created_at?: string;
  videos: { thumbnail_url: string | null; platform: Platform; url?: string | null } | null;
}
export interface Person { user_id: string; display_name: string; role: 'owner' | 'editor' | 'viewer' }

export const ITEM_SELECT = 'id, stage, title, due_date, assignee_id, version, video_id, hook, angle, notes, script, product_id, platforms, repurpose, kind, series, work, added_by, created_at, videos(thumbnail_url, platform, url)';
const PAGE = 1000;

export async function loadItems(lib: string): Promise<PipelineItem[]> {
  const q = (from: number) => sb().from('pipeline_items').select(ITEM_SELECT).eq('library_id', lib)
    .order('due_date', { ascending: true, nullsFirst: false }).order('updated_at', { ascending: false }).order('id').range(from, from + PAGE - 1);
  const all: PipelineItem[] = [];
  // The server gives at most 1000 rows an answer; adding ideas in bulk gets there
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await q(from);
    if (error) throw new Error(error.message);
    all.push(...((data ?? []) as unknown as PipelineItem[]).map((i) => ({ ...i, kind: i.kind ?? 'content', series: i.series ?? null, work: i.work ?? {} })));
    if ((data ?? []).length < PAGE) return all;
  }
}

/** The angle only goes into a write when there is one (or one is being cleared), so items still save before the 0.8 update. */
export function withAngle(angle: string, before?: string | null): { angle?: string | null } {
  const a = angle.trim().slice(0, 500);
  if (a) return { angle: a };
  return before ? { angle: null } : {};
}
export const loadPeople = (lib: string) => must(sb().rpc('library_people', { lib })) as Promise<Person[]>;

export class ConflictError extends Error { constructor() { super('Someone else changed this item a moment ago. The board has been refreshed, so try again.'); } }

/** Moves an item to a stage and date; answers its new version (for an Undo that must name the version it undoes). */
export async function moveItem(it: Pick<PipelineItem, 'id' | 'version'>, stage: Stage, due: string | null): Promise<number> {
  const { data, error } = await sb().rpc('move_pipeline_item', { item: it.id, new_stage: stage, new_due: due, expected_version: it.version });
  if (error) throw /changed|conflict|version/i.test(error.message) ? new ConflictError() : new Error(error.message);
  return typeof data === 'number' ? data : it.version + 1;
}

export type ItemValues = Partial<Pick<PipelineItem, 'title' | 'due_date' | 'assignee_id' | 'hook' | 'angle' | 'notes' | 'script' | 'product_id' | 'platforms' | 'repurpose' | 'kind' | 'series' | 'work' | 'stage'>>;

export async function editItem(it: Pick<PipelineItem, 'id' | 'version'>, values: ItemValues) {
  const { data, error } = await sb().from('pipeline_items').update({ ...values, version: it.version + 1, updated_at: new Date().toISOString() })
    .eq('id', it.id).eq('version', it.version).select('id');
  if (error) throw new Error(error.message);
  if (!data?.length) throw new ConflictError();
}

/** The same change to many ideas, a few at a time. Answers how many could not be changed (someone else had just changed them). */
export async function editMany(items: PipelineItem[], change: (it: PipelineItem, i: number) => ItemValues): Promise<number> {
  let failed = 0;
  for (let at = 0; at < items.length; at += 8)
    failed += (await Promise.allSettled(items.slice(at, at + 8).map((it, i) => editItem(it, change(it, at + i))))).filter((r) => r.status === 'rejected').length;
  return failed;
}

/** The names of the library's series and campaigns, for picking one again. */
export async function loadSeries(lib: string): Promise<string[]> {
  const rows = await must(sb().from('pipeline_items').select('series').eq('library_id', lib).not('series', 'is', null).order('created_at', { ascending: false }).limit(1000)) as { series: string }[];
  return [...new Set(rows.map((r) => r.series))].sort((a, b) => a.localeCompare(b));
}

/** Many new ideas in one go: all of them, or none if the server refuses one. */
export async function createIdeas(libraryId: string, rows: (ItemValues & { title: string })[]) {
  const { error } = await sb().from('pipeline_items').insert(rows.map((r) => ({ library_id: libraryId, ...r })));
  if (error) throw new Error(error.message);
}

/** How far an idea is through its posting plan: posted on how many of the platforms it's meant for. */
export function repurposeProgress(it: Pick<PipelineItem, 'platforms' | 'repurpose'>): { done: number; total: number } {
  const total = it.platforms?.length ?? 0;
  return { done: (it.platforms ?? []).filter((p) => it.repurpose?.[p]).length, total };
}

/** A new pipeline idea from a saved video, a hook or an AI script. */
export async function createIdea(libraryId: string, values: ItemValues & { title: string; video_id?: string | null; stage?: Stage }) {
  const { data, error } = await sb().from('pipeline_items').insert({ library_id: libraryId, stage: 'saved', ...values, title: values.title.slice(0, 200) }).select('id').single();
  if (error) throw new Error(error.message);
  return data.id as string;
}
