// Right-click menu settings and the words shown after a save (kept apart from chrome.* so they can be tested).
import type { SaveOutcome } from './messages';

/** Pages where "Save this video" shows. */
export const VIDEO_SITES = ['https://www.youtube.com/*', 'https://m.youtube.com/*', 'https://www.tiktok.com/*', 'https://www.instagram.com/*'];

/** Links that "Save link to Video Library" shows on, on any page (Chrome match patterns). */
export const VIDEO_LINK_PATTERNS = [
  '*://*.youtube.com/watch*', '*://*.youtube.com/shorts/*', '*://youtu.be/*',
  '*://*.tiktok.com/*/video/*', '*://vm.tiktok.com/*', '*://vt.tiktok.com/*', '*://*.tiktok.com/t/*',
  '*://*.instagram.com/reel/*', '*://*.instagram.com/reels/*', '*://*.instagram.com/p/*', '*://*.instagram.com/*/reel/*',
];

/** One line for a notification or the page button. */
export function outcomeText(o: SaveOutcome, max = 120): string {
  const t = o.ok
    ? o.status === 'queued' ? `Will send when the library can be reached${o.reason ? ` (${o.reason})` : ''}` : o.existed ? `Already in ${o.libraryName}` : `Saved to ${o.libraryName}`
    : o.error;
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

/** The page button's label for a video that's already in the library. */
export function knownLabel(k: { savedBy: string | null; mine: boolean }): string {
  if (k.mine) return 'Saved by you';
  return k.savedBy ? `Saved by ${k.savedBy.length > 24 ? `${k.savedBy.slice(0, 23)}…` : k.savedBy}` : 'Already saved';
}
