import { aiErrorMessage } from '@vl/core';
import { sb } from './client';
import { tagName } from './model';

export interface TagSuggestion { kind: 'hook' | 'format'; name: string; known: boolean }

/**
 * Asks the server's free Gemini key (suggest-tags) for hook and format tags for one video. Each call counts against the
 * person's daily limit, so callers ask only when someone presses a button. Never throws.
 */
export async function askTagSuggestions(videoId: string): Promise<{ suggestions: TagSuggestion[]; note?: string; limited?: boolean }> {
  try {
    const { data, error } = await sb().functions.invoke('suggest-tags', { body: { videoId } });
    if (error || !data) return { suggestions: [], note: 'Tag suggestions failed' };
    const note = typeof data.note === 'string' ? aiErrorMessage(data.note, data.code) : undefined;
    return { suggestions: Array.isArray(data.suggestions) ? data.suggestions : [], note, limited: !!note && /limit|daily|tomorrow/i.test(note) };
  } catch { return { suggestions: [], note: 'Tag suggestions failed' }; }
}

/** Adds a tag to a video (the tag is created in the library if new). AI picks are marked as such and show dashed. */
export async function addVideoTag(libraryId: string, videoId: string, t: { kind: string; name: string }, by: 'ai' | 'member' = 'ai'): Promise<string | null> {
  const tag = await sb().from('tags').upsert({ library_id: libraryId, kind: t.kind, name: tagName(t.name) }, { onConflict: 'library_id,kind,name' }).select('id').single();
  if (tag.error) return tag.error.message;
  const r = await sb().from('video_tags').insert({ library_id: libraryId, video_id: videoId, tag_id: tag.data.id, added_by: by });
  if (r.error && !/duplicate/i.test(r.error.message)) return r.error.message;
  return null;
}
