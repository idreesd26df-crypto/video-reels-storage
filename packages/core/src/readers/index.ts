import type { PageReader, ReadResult } from '../types';
import { youtubeReader } from './youtube';
import { tiktokReader } from './tiktok';
import { instagramReader } from './instagram';
import { tidyTitle } from '../../../../supabase/functions/_shared/titles';

export const READERS: PageReader[] = [youtubeReader, tiktokReader, instagramReader];

export function pickReader(url: URL): PageReader | null {
  return READERS.find((r) => r.matches(url)) ?? null;
}

/** Reads the open page; returns null when it isn't a supported video page. Never throws. */
export function readPage(doc: Document, url: URL): ReadResult | null {
  const reader = pickReader(url);
  if (!reader) return null;
  try {
    const r = reader.read(doc, url);
    // Titles as stored: hashtags whole (a cut-off "#c" glued to "#carterpcstech" goes), never cut mid-word
    if (r.title !== undefined) {
      const t = tidyTitle(r.title);
      if (t) r.title = t; else delete r.title;
    }
    return r;
  } catch {
    return null;
  }
}

export { youtubeId, youtubeLiveTitle } from './youtube';
