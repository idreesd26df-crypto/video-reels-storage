import { cutText, tidyHashtags } from '../../../supabase/functions/_shared/titles';
// Where the page's Save button sits, and links into the web app. Kept free of chrome.* so it can be tested.

export interface Box { top: number; left: number; right: number; bottom: number; width: number; height: number }
export type Placement = { top: number; left: number } | { bottom: number; left: number };

/** Height of YouTube's top bar: the button never goes under it. */
const MASTHEAD = 56;

/**
 * On a YouTube watch page the button belongs to the video being watched, so it sits on the player (top left, inside
 * it). Once the player is scrolled away it moves to the bottom left, over the description and comments of the same
 * video. Never bottom right, where YouTube shows the "Up next" list of other videos.
 */
export function playerPlacement(player: Box | null, viewport: { width: number; height: number }): Placement {
  const visible = !!player && player.width > 200 && player.bottom > MASTHEAD + 104 && player.top < viewport.height - 100;
  if (!visible) return { bottom: 24, left: 24 };
  return { top: Math.max(player!.top, MASTHEAD) + 12, left: Math.max(player!.left, 0) + 12 };
}

/** The web app's page for a saved video, naming its library so the app opens that library. Null without an address. */
export function videoPageLink(base: string | undefined | null, videoId: string, libraryId?: string | null): string | null {
  const b = base?.replace(/\/$/, '');
  if (!b || !/^https?:\/\//.test(b)) return null;
  const lib = libraryId && /^[0-9a-f-]{36}$/i.test(libraryId) ? `?lib=${libraryId}` : '';
  return `${b}/#/video/${encodeURIComponent(videoId)}${lib}`;
}

/** Shortens a title for the button's label. */
export function shortTitle(t: string | undefined | null, max = 28): string {
  // Whole words and whole hashtags only (a title ending "…saw… #carterpcstech #shorts" never shows "#c")
  return cutText(tidyHashtags(t ?? ''), max);
}
