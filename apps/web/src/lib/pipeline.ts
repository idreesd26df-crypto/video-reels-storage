import { sb } from './client';
import { must } from './data';
import type { Stage } from './model';

export interface PipelineItem {
  id: string; stage: Stage; title: string; due_date: string | null; assignee_id: string | null; version: number; video_id: string | null;
  videos: { thumbnail_url: string | null; platform: 'youtube' | 'tiktok' | 'instagram' } | null;
}
export interface Person { user_id: string; display_name: string; role: 'owner' | 'editor' | 'viewer' }

export const loadItems = (lib: string) => must(sb().from('pipeline_items')
  .select('id, stage, title, due_date, assignee_id, version, video_id, videos(thumbnail_url, platform)')
  .eq('library_id', lib).order('due_date', { ascending: true, nullsFirst: false }).order('updated_at', { ascending: false })) as Promise<PipelineItem[]>;
export const loadPeople = (lib: string) => must(sb().rpc('library_people', { lib })) as Promise<Person[]>;

export class ConflictError extends Error { constructor() { super('Someone else changed this item a moment ago. The board has been refreshed, so try again.'); } }

export async function moveItem(it: PipelineItem, stage: Stage, due: string | null) {
  const { error } = await sb().rpc('move_pipeline_item', { item: it.id, new_stage: stage, new_due: due, expected_version: it.version });
  if (error) throw /changed|conflict|version/i.test(error.message) ? new ConflictError() : new Error(error.message);
}

export async function editItem(it: PipelineItem, values: { title: string; due_date: string | null; assignee_id: string | null }) {
  const { data, error } = await sb().from('pipeline_items').update({ ...values, version: it.version + 1, updated_at: new Date().toISOString() })
    .eq('id', it.id).eq('version', it.version).select('id');
  if (error) throw new Error(error.message);
  if (!data?.length) throw new ConflictError();
}
