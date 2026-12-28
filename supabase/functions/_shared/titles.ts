// Titles as they are stored and shown: hashtags kept whole or removed whole, never cut in the middle of a word.
// No imports, so it runs in Deno (enrich-video), the browser (web app, extension) and Node tests.

const WORD = '[\\p{L}\\p{N}_]';

/**
 * Tidies the hashtags in a title or caption line, keeping the ones that are whole:
 * - a fragment glued in front of the hashtag it was cut from goes ("#c#carterpcstech" → "#carterpcstech"),
 * - other hashtags glued together are split ("#tiktokshop#gadgets" → "#tiktokshop #gadgets"),
 * - a lone "#" or "@" with no word goes, and the same hashtag twice is kept once.
 * Words and their spelling are never changed.
 */
export function tidyHashtags(raw: string): string {
  let t = raw.replace(/\s+/g, ' ');
  // "#c#carterpcstech": a cut-off copy of the next hashtag, glued to it
  t = t.replace(new RegExp(`#(${WORD}+)#(?=\\1${WORD})`, 'giu'), '#');
  // Different hashtags glued together get a space between them
  t = t.replace(new RegExp(`(#${WORD}+)(?=#${WORD})`, 'gu'), '$1 ');
  // A lone # or @ (a hashtag cut down to nothing)
  t = t.replace(/(^|\s)[#@]+(?=\s|$)/g, '$1');
  // The same hashtag twice: the first one stays
  const seen = new Set<string>();
  t = t.replace(new RegExp(`(^|\\s)#(${WORD}+)(?=\\s|$)`, 'gu'), (whole, lead: string, tag: string) => {
    const k = tag.toLowerCase();
    if (seen.has(k)) return lead;
    seen.add(k);
    return whole;
  });
  return t.replace(/\s+/g, ' ').trim();
}

/** The hashtags and @mentions at the end of a line removed whole (and any lone # or @ left there). */
export function stripTrailingTags(raw: string): string {
  return tidyHashtags(raw).replace(new RegExp(`(\\s*[#@]${WORD}[\\p{L}\\p{N}_.]*)+\\s*$`, 'u'), '').replace(/[\s#@]+$/, '').trim();
}

/**
 * Shortens text to at most `max` characters on a word boundary, adding "…". Never cuts a word or hashtag in two: when
 * the cut would land inside one it goes back to the space before it, and a hashtag or @mention left at the end with
 * nothing after it is dropped rather than shown half.
 */
export function cutText(raw: string, max: number): string {
  const s = raw.replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  const room = Math.max(1, max - 1);
  let cut = s.slice(0, room);
  const nextIsSpace = s.charAt(room) === ' ';
  if (!nextIsSpace) {
    const space = cut.lastIndexOf(' ');
    // A single word longer than the room is cut as it is (better than nothing)
    if (space > 0) cut = cut.slice(0, space);
  }
  // A hashtag at the very end of a shortened text reads as cut off: leave the run of tags out
  const trimmed = cut.replace(new RegExp(`(\\s+[#@]${WORD}*)+$`, 'u'), '');
  if (trimmed.trim()) cut = trimmed;
  return `${cut.replace(/[\s,;:\-–—|]+$/, '')}…`;
}

/** A title ready to store: spaces tidied, hashtags whole, at most `max` characters (YouTube's own limit is 100). */
export function tidyTitle(raw: string | null | undefined, max = 300): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const t = tidyHashtags(raw);
  if (!t) return undefined;
  return cutText(t, max);
}
