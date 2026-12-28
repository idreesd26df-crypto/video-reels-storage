import type { PageReader, ReadResult } from '../types';
import { youtubeReader } from './youtube';
import { tiktokReader } from './tiktok';
import { instagramReader } from './instagram';

export const READERS: PageReader[] = [youtubeReader, tiktokReader, instagramReader];

export function pickReader(url: URL): PageReader | null {
  return READERS.find((r) => r.matches(url)) ?? null;
}

/** Reads the open page; returns null when it isn't a supported video page. Never throws. */
export function readPage(doc: Document, url: URL): ReadResult | null {
  const reader = pickReader(url);
  if (!reader) return null;
  try {
    return reader.read(doc, url);
  } catch {
    return null;
  }
}

export { youtubeId, youtubeLiveTitle } from './youtube';
