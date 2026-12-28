// 0.13.0 Similar channels: the words to look for, read from a creator's own titles and bio.
import type { SimilarChannel } from '../../../../supabase/functions/_shared/similar';
export type { SimilarChannel };

const SMALL = new Set(('a an the and or but if so of to in on at by for from with without about into over under up down out off as is are was were be been being am do does did done have has had having not no yes can could will would should may might must '
  + 'i me my mine we us our ours you your yours he him his she her hers it its they them their theirs this that these those there here what which who whom whose when where why how all any both each few more most other some such only own same than too very just now then again '
  + 'get got make made making one two new best top part ep episode video videos short shorts reel reels tiktok instagram youtube viral fyp foryou foryoupage trending subscribe follow like comment link bio official channel watch full day days time really dont im ive youre vs via amp http https www com').split(' '));
/** The 3 or 4 words a creator uses most (their bio counts double), as a search to edit. */
export function searchWords(titles: (string | null | undefined)[], bio?: string | null, category?: string | null): string {
  const n = new Map<string, number>();
  const count = (t: string, by: number) => {
    // Once for each title, so one title repeating a word doesn't decide it
    for (const w of new Set(t.toLowerCase().replace(/https?:\/\/\S+|@[\w.]+/g, ' ').replace(/['’]/g, '').match(/[\p{L}\p{N}]+/gu) ?? [])) if (w.length > 2 && !/^\d+$/.test(w) && !SMALL.has(w)) n.set(w, (n.get(w) ?? 0) + by);
  };
  for (const t of new Set(titles)) if (t) count(t, 1);
  if (bio) count(bio, 2);
  const often = [...n].filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1]).slice(0, category ? 3 : 4).map(([w]) => w);
  return [category?.toLowerCase(), ...often].filter(Boolean).join(' ').slice(0, 120);
}
