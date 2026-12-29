// 0.10.0: hands-free scrolling. You start it and stop it; it moves the page you are looking at to the next video (or down
// a creator's grid) after a pause you set. It waits while you type, pause the video or look at another tab, and is not
// built to hide from the sites: they can limit accounts that scroll for long stretches.

export type ScrollSpeed = 'slow' | 'normal' | 'fast';
export interface ScrollPrefs { speed: ScrollSpeed; /** Seconds between two scrolls. */ wait: number; /** Let each video play to its end first. */ finish: boolean;
  /** 0.15: your own list of waits, one for each video, in place of the same one every time. */
  own: boolean; times: number[]; /** After the last one: the same order again, or a new mixed order each round. */ order: 'repeat' | 'shuffle';
  /** Stop by itself after so many videos; 0: go on. */ limit: number }
export const SCROLL_DEFAULTS: ScrollPrefs = { speed: 'normal', wait: 2, finish: true, own: false, times: [2, 4, 5, 3], order: 'repeat', limit: 0 };
export const MAX_TIMES = 20;
export const GLIDE_MS: Record<ScrollSpeed, number> = { slow: 1500, normal: 850, fast: 420 };
export const MAX_WAIT = 60;

/** Settings read back from storage: anything missing or odd becomes the default. */
export function cleanScrollPrefs(raw: unknown): ScrollPrefs {
  const p = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof ScrollPrefs, unknown>>;
  const secs = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(MAX_WAIT, Math.max(0, Math.round(v))) : null);
  const times = Array.isArray(p.times) ? p.times.slice(0, MAX_TIMES).map(secs).filter((n): n is number => n != null) : [];
  return {
    speed: typeof p.speed === 'string' && p.speed in GLIDE_MS ? (p.speed as ScrollSpeed) : SCROLL_DEFAULTS.speed,
    wait: typeof p.wait === 'number' && Number.isFinite(p.wait) ? Math.min(MAX_WAIT, Math.max(0, Math.round(p.wait))) : SCROLL_DEFAULTS.wait,
    finish: typeof p.finish === 'boolean' ? p.finish : SCROLL_DEFAULTS.finish,
    own: p.own === true, times: times.length ? times : [...SCROLL_DEFAULTS.times], order: p.order === 'shuffle' ? 'shuffle' : 'repeat',
    limit: typeof p.limit === 'number' && Number.isInteger(p.limit) && p.limit > 0 ? Math.min(1000, p.limit) : 0,
  };
}

/** The wait for each next video: down your list, then again in the same order or mixed anew. */
export function waitList(prefs: () => ScrollPrefs, random: () => number = Math.random): () => number {
  let round: number[] = [];
  return () => {
    const p = prefs();
    if (!p.own || !p.times.length) return p.wait;
    if (!round.length) {
      round = [...p.times];
      if (p.order === 'shuffle') for (let i = round.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [round[i], round[j]] = [round[j]!, round[i]!]; }
    }
    return round.shift()!;
  };
}

/** How far along a scroll is at time t (0 to 1): like a finger's flick, it starts quickly and settles softly. */
export function glide(t: number): number { const x = Math.pow(Math.min(1, Math.max(0, t)), 0.7); return x * x * (3 - 2 * x); }

const area = (e: Element, win: Window) => {
  const r = e.getBoundingClientRect();
  return Math.max(0, Math.min(r.right, win.innerWidth) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, win.innerHeight) - Math.max(r.top, 0));
};
/** The video being watched: the one showing the most on screen. */
export function videoOnScreen(doc: Document): HTMLVideoElement | null {
  const win = doc.defaultView!;
  let best: HTMLVideoElement | null = null, most = 0;
  for (const v of Array.from(doc.querySelectorAll('video'))) { const a = area(v, win); if (a > most) { most = a; best = v; } }
  return best;
}
/** The box that scrolls around an element (the page itself when none does). */
export function scrollerOf(el: Element | null, doc: Document): Element {
  for (let e = el?.parentElement; e && e !== doc.body && e !== doc.documentElement; e = e.parentElement) {
    if (e.scrollHeight <= e.clientHeight + 20 || e.clientHeight <= 100) continue;
    const css = doc.defaultView!.getComputedStyle(e);
    // TikTok sometimes switches its feed to "hidden" and moves it with its own buttons: still the feed, by its snapping
    if (/auto|scroll/.test(css.overflowY) || /mandatory/.test(css.scrollSnapType)) return e;
  }
  return doc.scrollingElement ?? doc.documentElement;
}
/** In a feed of full-height videos: the one in the middle and the one after it. */
export function slides(box: Element): { now: Element | null; next: Element | null } {
  const r = box.getBoundingClientRect(), mid = r.top + r.height / 2;
  let list: Element = box, after: Element | null = null;
  for (let depth = 0; depth < 5; depth++) {
    const kids = Array.from(list.children).filter((c) => c.getBoundingClientRect().height > r.height * 0.4);
    const here = (c: Element) => { const b = c.getBoundingClientRect(); return b.top <= mid && b.bottom > mid; };
    // Once you are further down, a one-screen list has itself left the screen: then the one holding the video in the middle
    const i = kids.some(here) ? kids.findIndex(here) : kids.findIndex((c) => Array.from(c.children).some(here));
    if (i < 0) return { now: null, next: null };
    after = kids[i + 1] ?? after;
    // One list inside the box: the videos are its children. It may be tall, or one screen high with the videos sticking out (YouTube Shorts)
    const tops = Array.from(kids[i]!.children).map((c) => c.getBoundingClientRect()).filter((b) => b.height > r.height * 0.4).map((b) => b.top);
    if (kids[i]!.getBoundingClientRect().height > r.height * 1.6 || (tops.length > 1 && Math.max(...tops) - Math.min(...tops) > r.height * 0.4)) { list = kids[i]!; continue; }
    return { now: kids[i]!, next: after };
  }
  return { now: null, next: null };
}

export type ScrollKind = 'feed' | 'grid';
export interface ScrollerOptions {
  doc: Document;
  prefs: () => ScrollPrefs;
  /** A feed of videos to step through, a creator's grid to move down, or null when this page has neither. */
  kind: () => ScrollKind | null;
  /** Something inside the grid (its scrolling box is found from it). */
  grid?: () => Element | null;
  onState: (s: { running: boolean; text: string }) => void;
}
const TICK = 200;
const NEXT = '[data-e2e="feed-navigation-next"], #navigation-button-down button, [aria-label="Navigate to next reel"]';

export function createAutoScroll(o: ScrollerOptions) {
  const { doc } = o; const win = doc.defaultView!;
  let timer = 0, frame = 0, moving = false, last = 0, waited = 0, ended = false, at = 0, tries = 0;
  let nextWait = waitList(o.prefs), mine = 0, passed = 0;
  let key: unknown = null, box: Element | null = null, unsnap: (() => void) | null = null;

  const say = (text: string) => o.onState({ running: true, text });
  const typing = () => {
    let a = doc.activeElement; while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
    return !!a && ((a as HTMLElement).isContentEditable || a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && !/^(checkbox|radio|range|button)$/.test((a as HTMLInputElement).type)));
  };
  function stop(why = '') {
    if (!timer) return;
    win.clearInterval(timer); timer = 0; endMove();
    win.removeEventListener('wheel', byHand, true); win.removeEventListener('touchmove', byHand, true); win.removeEventListener('keydown', onKey, true);
    o.onState({ running: false, text: why });
  }
  function endMove() { win.cancelAnimationFrame(frame); moving = false; unsnap?.(); unsnap = null; }
  /** You scrolled yourself: your scroll wins, and the pause starts again from there. */
  const byHand = () => { endMove(); waited = 0; tries = 0; };
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') stop('Stopped'); };

  /** Where we are: a value that changes once the page has moved on. */
  function here(kind: ScrollKind): { key: unknown; next: number | null } {
    if (kind === 'grid') { box = scrollerOf(o.grid?.() ?? null, doc); return { key: Math.round(box.scrollTop), next: Math.min(box.clientHeight || win.innerHeight, win.innerHeight) * 0.8 }; }
    // YouTube on a phone moves its Shorts itself, in a box that doesn't scroll
    if (win.location.hostname === 'm.youtube.com') return { key: win.location.href, next: null };
    const v = videoOnScreen(doc);
    if (v) box = scrollerOf(v, doc);
    if (!box?.isConnected) return { key: v ?? win.location.href, next: null };
    const s = slides(box);
    return { key: s.now ?? v ?? win.location.href, next: s.now && s.next ? s.next.getBoundingClientRect().top - s.now.getBoundingClientRect().top : null };
  }

  function move(from: { key: unknown; next: number | null }, kind: ScrollKind) {
    moving = true;
    const target = box as HTMLElement | null, dist = from.next;
    const check = () => {
      if (!timer) return;
      moving = false;
      if (here(kind).key !== from.key) { tries = 0; const max = o.prefs().limit; if (max && ++passed >= max) stop(`Stopped after ${max} ${kind === 'feed' ? 'videos' : 'scrolls'}`); return; }
      if (++tries >= 5) { stop('Reached the end'); return; }
      waited = Math.max(0, (o.prefs().own ? mine : o.prefs().wait) - 1.5); // more may still be loading: look again shortly
      say('Waiting for more videos…');
    };
    if (!target || dist == null) {
      // No next video in the list we can see: the site's own "next" button knows
      const button = doc.querySelector<HTMLElement>(NEXT);
      // YouTube on a phone has no such button, but its Down arrow key does the same
      if (button) button.click(); else if (win.location.hostname === 'm.youtube.com') doc.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40, bubbles: true }));
      win.setTimeout(check, 1500); return;
    }
    const start = target.scrollTop, ms = GLIDE_MS[o.prefs().speed], t0 = win.performance.now();
    // The feed pulls each video into place by itself, which would fight a smooth scroll: off until we arrive
    // (and so would the page's own smooth scrolling, starting again at every step)
    const css = target.style, was = [css.scrollSnapType, css.scrollBehavior] as const;
    css.scrollSnapType = 'none'; css.scrollBehavior = 'auto';
    unsnap = () => { [css.scrollSnapType, css.scrollBehavior] = was; };
    const step = (now: number) => {
      const t = Math.min(1, (now - t0) / ms);
      target.scrollTop = start + dist * glide(t);
      if (t < 1) { frame = win.requestAnimationFrame(step); return; }
      unsnap?.(); unsnap = null;
      win.setTimeout(check, 500);
    };
    frame = win.requestAnimationFrame(step);
  }

  function tick() {
    const now = win.performance.now(), dt = Math.min(1000, now - last) / 1000; last = now;
    const kind = o.kind();
    if (!kind) { stop('Stopped: no videos to scroll here'); return; }
    if (moving) return;
    if (doc.hidden) { say('Paused: tab in the background'); return; }
    if (typing()) { say('Paused while you type'); return; }
    const pos = here(kind), p = o.prefs();
    if (pos.key !== key) { key = pos.key; waited = 0; ended = false; at = 0; mine = nextWait(); }
    let wait = p.own ? mine : p.wait;
    if (kind === 'feed') {
      const v = videoOnScreen(doc);
      if (!v) { wait = Math.max(wait, 3); ended = true; } // a photo post
      else {
        const len = v.duration;
        if (v.ended || (len > 0 && Number.isFinite(len) && (v.currentTime >= len - 0.35 || (at > len * 0.7 && v.currentTime < len * 0.3)))) ended = true;
        at = v.currentTime;
        if (v.paused && !ended) { say('Paused with the video'); return; }
        if (p.finish && !ended) { say(Number.isFinite(len) && len > 0 ? `Next in ${Math.max(1, Math.ceil((len - v.currentTime) / (v.playbackRate || 1) + wait))}s` : 'Next when it ends'); return; }
      }
    } else wait = Math.max(wait, 1);
    waited += dt;
    if (waited < wait) { say(`Next in ${Math.ceil(wait - waited)}s`); return; }
    say('Scrolling…');
    move(pos, kind);
  }

  return {
    get running() { return timer !== 0; },
    start() {
      if (timer) return;
      last = win.performance.now(); waited = 0; ended = false; at = 0; tries = 0; key = null; box = null; passed = 0; nextWait = waitList(o.prefs);
      win.addEventListener('wheel', byHand, { capture: true, passive: true }); win.addEventListener('touchmove', byHand, { capture: true, passive: true }); win.addEventListener('keydown', onKey, true);
      timer = win.setInterval(tick, TICK); say('Starting…'); tick();
    },
    stop,
  };
}
