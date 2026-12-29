// 0.11.0: downloads all videos of the creator whose profile is open (or the ones you picked). You start it and can stop it.
// It uses the files the profile's own lists hold, scrolls the visible page so the site loads the rest, and waits when
// you look at another tab. Four files at a time.
import type { FeedItem } from '@vl/core';
import { whenOnline } from './download';

export interface BulkState { running: boolean; saved: number; skipped: number; failed: number; found: number; text: string }
export interface BulkOptions {
  /** The creator's videos loaded so far. */
  list: () => FeedItem[];
  /** Makes the page load more; false once it has no more. */
  more: () => Promise<boolean>;
  save: (item: FeedItem) => Promise<void>;
  /** Downloaded before. */
  had: (id: string) => boolean;
  /** Only the newest so many; null = all. */
  limit: number | null;
  /** Only these videos. */
  only?: ReadonlySet<string>;
  onState: (s: BulkState) => void;
  parallel?: number;
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const plural = (n: number) => `${n} ${n === 1 ? 'video' : 'videos'}`;

export function startBulk(o: BulkOptions): { stop: (why?: string) => void; done: Promise<BulkState> } {
  let stopped = '', ended = false, active = 0;
  const seen = new Set<string>();
  const s: BulkState = { running: true, saved: 0, skipped: 0, failed: 0, found: 0, text: 'Reading the videos…' };
  const say = (text?: string) => { if (text) s.text = text; o.onState({ ...s }); };
  const count = () => say(`${s.saved + s.skipped + s.failed} of ${s.found}${ended ? '' : '+'}`);
  const usable = () => {
    const all = o.list().filter((i) => i.files?.length && (!o.only || o.only.has(i.platform_id)));
    if (!o.limit) return all;
    // The newest: pinned videos may be old ones, so go by date
    return all.sort((a, b) => (b.published_at ?? '').localeCompare(a.published_at ?? '')).slice(0, o.limit);
  };
  /** Enough loaded to know the newest N (three more, since pinned ones come first), or every picked video found. */
  const enough = () => { const n = o.list().filter((i) => i.files?.length && (!o.only || o.only.has(i.platform_id))).length; return o.only ? n >= o.only.size : !!o.limit && n >= o.limit + 3; };

  async function one(item: FeedItem) {
    if (o.had(item.platform_id)) { s.skipped++; count(); return; }
    // A second try covers a connection that dropped for a moment
    for (let n = 0; ; n++) {
      try { await o.save(item); s.saved++; break; } catch { if (navigator.onLine === false && !stopped) { say('Waiting for the internet…'); await whenOnline(() => !!stopped); n = -1; if (!stopped) { await wait(800); continue; } } if (n || stopped) { s.failed++; break; } await wait(800); }
    }
    count();
  }
  async function worker() {
    active++;
    while (!stopped) {
      // With a limit the newest are known only once loading is over
      const next = o.limit && !ended ? undefined : usable().find((i) => !seen.has(i.platform_id));
      if (next) { seen.add(next.platform_id); s.found = Math.max(s.found, usable().length); count(); await one(next); continue; }
      if (ended) break;
      await wait(150);
    }
    active--;
  }
  async function loader() {
    while (!stopped && !enough()) {
      // Only as far ahead as the downloads need: hundreds of covers loading at once slowed the files down many times over
      if (!o.limit && !o.only && usable().length - seen.size > 6) { await wait(150); continue; }
      if (!(await o.more())) break;
      s.found = usable().length;
      if (o.limit || !active) say(`Found ${plural(s.found)}…`); else count();
    }
    ended = true; s.found = usable().length;
  }
  const done = (async () => {
    say();
    await Promise.all([loader(), ...Array.from({ length: o.parallel ?? 4 }, worker)]);
    s.running = false;
    const missing = o.only ? o.only.size - s.found : 0;
    const extra = [s.skipped ? `${s.skipped} already downloaded` : '', s.failed ? `${s.failed} failed: run it again for those` : '', missing > 0 && !stopped ? `${missing} not found in the Posts grid` : ''].filter(Boolean);
    say(!s.found && !stopped ? 'No videos found on this page' : `${stopped ? `${stopped}. ` : ''}Downloaded ${plural(s.saved)}${extra.length ? ` (${extra.join(', ')})` : ''}`);
    return { ...s };
  })();
  return { stop: (why = 'Stopped') => { stopped ||= why; }, done };
}

/** Scrolls the grid's box to its end and waits for more videos: false after three waits without any, or when `gone`. */
export function gridLoader(o: { doc: Document; box: () => Element; count: () => number; gone: () => boolean; hidden: (on: boolean) => void; waitMs?: number }) {
  let tries = 0;
  return async (): Promise<boolean> => {
    while (o.doc.hidden && !o.gone()) { o.hidden(true); await wait(500); }
    o.hidden(false);
    // Without internet nothing more shows, which is not the end of the list
    await whenOnline(o.gone);
    if (o.gone()) return false;
    const before = o.count(), box = o.box();
    // Up a little first: at the very end already, no scroll would be noticed
    box.scrollTo({ top: Math.max(0, box.scrollHeight - box.clientHeight * 1.6), behavior: 'instant' }); await wait(120);
    box.scrollTo({ top: box.scrollHeight, behavior: 'instant' });
    const until = Date.now() + (o.waitMs ?? 4000);
    while (Date.now() < until && !o.gone()) { await wait(200); if (o.count() > before) { tries = 0; await wait(500); return true; } }
    return ++tries < 3 && !o.gone();
  };
}
