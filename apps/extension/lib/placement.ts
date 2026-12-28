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

/** The bottom-right corner the page buttons use when nothing is in the way (Save at 96px, Tag/Products above it). */
export const CORNER_STACK = { right: 20, bottom: 96, width: 320, height: 132 };

/**
 * True for a box that looks like a page's right-side column (TikTok's Comments / Creator videos panel next to the
 * video): tall, not most of the page wide, and reaching the right edge.
 */
export function looksLikeSideColumn(b: Box, viewport: { width: number; height: number }): boolean {
  return b.width >= 200 && b.width <= viewport.width * 0.65 && b.height >= viewport.height * 0.5
    && b.left >= viewport.width * 0.3 && b.right >= viewport.width - 64 && b.bottom > viewport.height - CORNER_STACK.bottom - CORNER_STACK.height;
}

/**
 * Where the bottom-right button stack should go so it doesn't cover a side panel: `{ right }` just left of the panel,
 * `{ left }` at the left edge when there isn't room beside the panel, or null when nothing overlaps the corner.
 */
export function avoidSidePanel(panels: Box[], viewport: { width: number; height: number }, stack = CORNER_STACK): { right: number } | { left: number } | null {
  const top = viewport.height - stack.bottom - stack.height, bottom = viewport.height - stack.bottom;
  let right = stack.right;
  // Again from each new place: beside TikTok's comments column come its like and share buttons
  for (;;) {
    const area = { left: viewport.width - right - stack.width, right: viewport.width - right };
    const hits = panels.filter((p) => p.width > 0 && p.height > 0 && p.left < area.right && p.right > area.left && p.top < bottom && p.bottom > top);
    if (!hits.length) break;
    right = Math.round(viewport.width - Math.min(...hits.map((p) => p.left)) + 16);
  }
  if (right === stack.right) return null;
  // Not enough room beside the panel for the widest button: the left edge of the page instead
  if (viewport.width - right - stack.width < 8) return { left: 16 };
  return { right };
}

const toBox = (r: DOMRect | Box): Box => ({ top: r.top, left: r.left, right: r.right, bottom: r.bottom, width: r.width, height: r.height });

/**
 * Right-side panels open on the page now: TikTok's comments / browse column (found by its data-e2e names), and any
 * side column under the button corner (found by what is under it). `skip` is the extension's own element.
 */
export function sidePanels(doc: Document, viewport: { width: number; height: number }, skip: Element | null, stack = CORNER_STACK): Box[] {
  const out: Box[] = [];
  const seen = new Set<Element>();
  // From an element up to the outermost box that still looks like the side column (a list inside the column is one too)
  const add = (start: Element | null) => {
    let found: Box | null = null;
    for (let n = start, depth = 0; n && n !== doc.body && n !== doc.documentElement && depth < 25; n = n.parentElement, depth++) {
      if (seen.has(n)) break;
      seen.add(n);
      const b = toBox(n.getBoundingClientRect());
      if (looksLikeSideColumn(b, viewport)) found = b;
    }
    if (found) out.push(found);
  };
  // TikTok names its comments panel and list with data-e2e ("comment-list", "comment-level-1", "browse-comment" …)
  Array.from(doc.querySelectorAll('[data-e2e*="comment"], [data-e2e*="browse-video"], [class*="CommentContainer"], [class*="CommentListContainer"]')).slice(0, 6).forEach(add);
  // TikTok's like / comment / save / share buttons next to a video: covered, they could not be pressed
  const rail = Array.from(doc.querySelectorAll('[data-e2e="like-icon"], [data-e2e="comment-icon"], [data-e2e="share-icon"]')).slice(0, 30)
    .map((e) => toBox(e.getBoundingClientRect())).filter((b) => b.width > 0 && b.width < 120 && b.bottom > 0 && b.top < viewport.height);
  out.push(...rail);
  // Whatever sits under the corner where the buttons go
  if (typeof doc.elementsFromPoint === 'function') {
    const x1 = viewport.width - stack.right - 12, x2 = viewport.width - stack.right - stack.width / 2;
    const y1 = viewport.height - stack.bottom - 20, y2 = viewport.height - stack.bottom - stack.height + 12;
    for (const [x, y] of [[x1, y1], [x1, y2], [x2, y1]] as const) {
      if (x < 0 || y < 0) continue;
      const under = doc.elementsFromPoint(x, y).find((e) => e !== skip && !(skip && skip.contains(e)));
      add(under ?? null);
    }
  }
  return out;
}
