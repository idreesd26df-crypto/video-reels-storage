// What a save sends to save_link / save_link_core, and the words shown for its answer.
// Shared by the quick-save function and the web app's direct save (0.8.3), so both send exactly the same payload.
// No imports but a type, so it runs in Deno, in the browser and in Node tests.
import type { VideoLink } from './links.ts';

/** Ways a save can arrive (the videos.saved_via check allows these and a few server-only ones). */
export const SAVED_VIA = new Set(['share', 'shortcut', 'app', 'android', 'web', 'import', 'extension']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The fields save_link_core reads: platform, platform_id, format, url, library_id, folder_id, client_id, notes, saved_via, inbox, tags. */
export interface SavePayload {
  platform: VideoLink['platform']; platform_id: string; format: VideoLink['format']; url: string;
  library_id: string | null; folder_id: string | null; client_id: string | null; notes: string | null;
  saved_via: string; inbox: boolean; tags: { kind: string; name: string }[];
}

/** Builds the payload from a read link and what the caller sent; anything malformed is dropped, never passed on. */
export function buildSavePayload(link: VideoLink, body: Record<string, unknown>, fallbackVia: string): SavePayload {
  const uuid = (v: unknown) => (typeof v === 'string' && UUID.test(v) ? v : null);
  const tags = Array.isArray(body.tags)
    ? body.tags.slice(0, 20).filter((t: any) => t && typeof t.name === 'string' && typeof t.kind === 'string').map((t: any) => ({ kind: t.kind as string, name: t.name as string }))
    : [];
  return {
    platform: link.platform, platform_id: link.platform_id, format: link.format, url: link.url,
    library_id: uuid(body.library_id), folder_id: uuid(body.folder_id), client_id: uuid(body.client_id),
    notes: typeof body.notes === 'string' ? body.notes.slice(0, 5000) : null,
    saved_via: typeof body.saved_via === 'string' && SAVED_VIA.has(body.saved_via) ? body.saved_via : fallbackVia,
    inbox: body.inbox === false ? false : true,
    tags,
  };
}

function when(iso: string | null | undefined) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return ` on ${d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })}`;
}

/** "Saved to the Inbox in viral" / "Already in viral, saved by Sam on Fri, Dec 25". */
export function saveMessage(saved: { status: string; library_name?: string | null; saved_by_name?: string | null; saved_at?: string | null }): string {
  const name = saved.library_name ?? 'your library';
  return saved.status === 'exists'
    ? `Already in ${name}${saved.saved_by_name ? `, saved by ${saved.saved_by_name}${when(saved.saved_at)}` : ''}`
    : `Saved to the Inbox in ${name}`;
}
