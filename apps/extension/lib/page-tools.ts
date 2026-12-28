// 0.10.0: the Download and Auto scroll buttons on TikTok, Instagram and YouTube Shorts, each with its small settings menu.
import { pickVideoFile, type FeedItem, type VideoFile } from '@vl/core';
import { cleanScrollPrefs, createAutoScroll, MAX_WAIT, SCROLL_DEFAULTS, scrollerOf, type ScrollKind, type ScrollPrefs } from './auto-scroll';
import { gridLoader, startBulk, type BulkState } from './bulk';
import { fetchCover, fetchVideo, fileLabel, fileName, fileNote, type Joiner } from './download';

export const TOOLS_KEY = 'vl-tools';
const svg = (d: string) => `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const DOWN = svg('<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>'), SCROLL = svg('<rect x="7" y="2" width="10" height="20" rx="5"/><path d="M12 7v4M9.5 15l2.5 2.5 2.5-2.5"/>');
const STOP = svg('<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/>'), CARET = svg('<path d="M6 15l6-6 6 6"/>');

export const TOOLS_CSS = `
  .tools { all: initial; position: fixed; z-index: 2147483647; right: var(--vl-right, 20px); left: var(--vl-left, auto); bottom: 144px; display: inline-flex; gap: 8px; }
  .tools button.run { max-width: 300px; }
  .tools:not([data-running]):has(~ .cpanel), .toolmenu:has(~ .cpanel) { display: none; }
  .tools .grp { display: inline-flex; height: 36px; border-radius: 999px; overflow: hidden; background: rgba(24,24,32,.94); box-shadow: 0 6px 20px rgba(0,0,0,.35), inset 0 0 0 1px rgba(255,255,255,.18); }
  .tools button { position: static; height: 36px; padding: 0 4px 0 12px; gap: 6px; border-radius: 0; background: none; box-shadow: none; font-size: 12.5px; max-width: 230px; font-variant-numeric: tabular-nums; }
  .tools button:hover { transform: none; box-shadow: none; background: rgba(255,255,255,.12); }
  .tools button.more { padding: 0 10px 0 6px; }
  .tools button:focus-visible { outline-offset: -3px; border-radius: 999px; }
  .tools button[disabled] { cursor: progress; }
  .tools .grp[data-on] { background: linear-gradient(135deg, #0f766e, #0d9488); }
  .toolmenu { all: initial; box-sizing: border-box; position: fixed; z-index: 2147483647; right: var(--vl-right, 20px); left: var(--vl-left, auto); width: 272px; max-width: calc(100vw - 40px); max-height: calc(100vh - 250px); overflow: auto;
    display: grid; grid-template-columns: minmax(0, 1fr); gap: 4px; padding: 12px; border-radius: 14px; background: #fff; color: #1c1c28; color-scheme: light; box-shadow: 0 14px 44px rgba(0,0,0,.35); font: 500 13px/1.4 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  .toolmenu * { box-sizing: border-box; }
  .toolmenu strong { font-weight: 700; font-size: 14px; padding: 0 4px 4px; }
  .toolmenu button { position: static; display: flex; justify-content: space-between; width: 100%; max-width: none; height: auto; min-height: 38px; gap: 10px; white-space: nowrap; padding: 6px 10px; border-radius: 9px; background: none; box-shadow: none; color: #1c1c28; }
  .toolmenu button:hover { transform: none; box-shadow: none; background: #f1f1f5; }
  .toolmenu button small { font: 500 11.5px/1.3 ui-sans-serif, system-ui, sans-serif; color: #6b6b80; text-align: right; white-space: normal; }
  .toolmenu button[aria-pressed="true"] { background: #ece9ff; color: #4537c9; }
  .toolmenu button.go { justify-content: center; margin-top: 6px; background: #0f766e; color: #fff; }
  .toolmenu .row { display: grid; gap: 6px; min-width: 0; padding: 4px; }
  .toolmenu .row > span { display: flex; justify-content: space-between; font-weight: 600; }
  .toolmenu .seg { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px; }
  .toolmenu .seg button { justify-content: center; background: #f1f1f5; min-width: 0; padding: 6px 4px; font-size: 12.5px; }
  .toolmenu .seg button[aria-pressed="true"] { background: #0f766e; color: #fff; }
  .toolmenu input[type="range"] { width: 100%; margin: 0; accent-color: #0f766e; }
  .toolmenu label.check { display: flex; gap: 8px; align-items: center; padding: 6px 4px; font-weight: 600; cursor: pointer; }
  .toolmenu input[type="checkbox"] { width: 16px; height: 16px; margin: 0; accent-color: #0f766e; }
  .toolmenu p { margin: 2px 4px 0; font-size: 11.5px; line-height: 1.4; color: #6b6b80; }
`;

export interface ToolsOptions {
  root: ShadowRoot;
  /** The video being watched, with its files and cover, as the page listed it. */
  item: () => FeedItem | null;
  scrollKind: () => ScrollKind | null;
  grid: () => Element | null;
  /** Puts the part that joins picture and sound into this tab. */
  loadJoiner: () => Promise<void>;
  load: () => Promise<unknown>;
  save: (v: unknown) => void;
  /** Hands a finished file to Downloads; `name` may start with folders. */
  saveFile: (blob: Blob, name: string) => Promise<void>;
  /** 0.11.0: the creator whose profile is open (null elsewhere), and their videos loaded so far with files. */
  creator: () => { platform: 'tiktok' | 'instagram'; handle: string; total: number | null } | null;
  videos: (handle: string) => FeedItem[];
  /** Instagram: the Posts grid, whose lists hold the files (the Reels tab's don't). */
  toGrid: () => void;
  /** Ids downloaded before, on this computer. */
  history: { load: () => Promise<string[]>; add: (id: string) => void };
}
export interface BulkRequest { quality: number | null; limit: number | null; skip: boolean; only?: ReadonlySet<string>; onText?: (t: string) => void }
const NO_FILE = 'No video file found. Open the video on its own page, reload, and try again.';

export function createPageTools(o: ToolsOptions) {
  const doc = o.root.ownerDocument;
  let scroll: ScrollPrefs = SCROLL_DEFAULTS, quality: number | null = null, menu: HTMLElement | null = null, busy = false, noteTimer = 0;
  let all: { limit: number | null; skip: boolean } = { limit: null, skip: true }, bulk: { stop: (why?: string) => void; handle: string } | null = null, wide = false;
  const box = doc.createElement('div'); box.className = 'tools'; box.hidden = true;
  box.innerHTML = `<div class="grp" data-tool="download"><button type="button" class="run">${DOWN}<span class="label">Download</span></button><button type="button" class="more" aria-label="Choose the quality, or download the cover" title="Quality and cover" aria-expanded="false">${CARET}</button></div>
    <div class="grp" data-tool="scroll"><button type="button" class="run">${SCROLL}<span class="label">Auto scroll</span></button><button type="button" class="more" aria-label="Scroll speed and waiting time" title="Speed and waiting time" aria-expanded="false">${CARET}</button></div>`;
  o.root.append(box);
  const [dl, sc] = Array.from(box.querySelectorAll<HTMLElement>('.grp')) as [HTMLElement, HTMLElement];
  const run = (g: HTMLElement) => g.querySelector<HTMLButtonElement>('.run')!, more = (g: HTMLElement) => g.querySelector<HTMLButtonElement>('.more')!;
  const label = (g: HTMLElement, t: string, title = t) => { const s = run(g).querySelector('.label')!; if (s.textContent !== t) s.textContent = t; run(g).title = title; };
  run(sc).title = 'Scroll to the next video by itself';
  run(dl).setAttribute('aria-live', 'polite');
  void o.load().then((raw) => {
    const v = (raw && typeof raw === 'object' ? raw : {}) as { scroll?: unknown; quality?: unknown; all?: { limit?: unknown; skip?: unknown } };
    scroll = cleanScrollPrefs(v.scroll); quality = typeof v.quality === 'number' ? v.quality : null;
    all = { limit: typeof v.all?.limit === 'number' ? v.all.limit : null, skip: v.all?.skip !== false };
  }, () => undefined);
  const keep = () => o.save({ scroll, quality, all });
  /** The button's resting words: one video, or a whole creator on a profile. */
  const rest = () => (wide ? label(dl, 'Download all', 'Download all videos of this creator, or the newest ones') : label(dl, 'Download', 'Download this video without the watermark'));
  rest();
  const mark = () => box.toggleAttribute('data-running', scroller.running || !!bulk);

  // ---- downloads ----
  const note = (t: string, ms = 5000) => { label(dl, t); clearTimeout(noteTimer); noteTimer = window.setTimeout(() => { if (!busy && !bulk) rest(); }, ms); };
  async function work(first: string, job: () => Promise<string>) {
    if (busy) return;
    busy = true; closeMenu(); clearTimeout(noteTimer); label(dl, first); run(dl).disabled = true; more(dl).disabled = true;
    let said: string, ok = true;
    try { said = await job(); } catch (e) { ok = false; said = e instanceof Error && e.message ? e.message : 'Could not download'; }
    busy = false; run(dl).disabled = false; more(dl).disabled = false; note(said, ok ? 3500 : 9000);
  }
  const joiner = async (): Promise<Joiner> => {
    const g = globalThis as { __vlJoin?: Joiner };
    if (!g.__vlJoin) await o.loadJoiner();
    if (!g.__vlJoin) throw new Error('Could not prepare this quality. Try 720p.');
    return g.__vlJoin;
  };
  /** Fetches one video and hands it to Downloads, in `folder` when there is one. */
  async function keepVideo(item: FeedItem | null, f: VideoFile | undefined, folder = '', onPart: (n: number) => void = () => undefined): Promise<string> {
    if (!item || !f) throw new Error(NO_FILE);
    const blob = await fetchVideo(f, fetch.bind(globalThis), joiner, onPart);
    await o.saveFile(blob, folder + fileName(item, `${f.quality}p.mp4`));
    o.history.add(item.platform_id);
    return `Downloaded ${f.quality}p`;
  }
  const video = (item: FeedItem | null, f: VideoFile | undefined) => work('Starting…', () => keepVideo(item, f, '', (n) => label(dl, `${Math.round(n * 100)}%`)));

  // ---- a whole creator (0.11.0) ----
  async function creatorVideos(r: BulkRequest): Promise<BulkState> {
    const who = o.creator();
    if (!who || busy || bulk) throw new Error(who ? 'Another download is still running' : 'Open a creator’s profile first');
    closeMenu(); clearTimeout(noteTimer); scroller.stop();
    const { handle } = who;
    bulk = { stop: () => undefined, handle }; mark();
    const show = (t: string) => { label(dl, t, 'Stop downloading'); r.onText?.(t); };
    show('Reading the videos…');
    try {
      const had = new Set(r.skip ? await o.history.load().catch(() => []) : []);
      if (![...(r.only ?? [])].length || o.videos(handle).filter((i) => r.only!.has(i.platform_id)).length < r.only!.size) o.toGrid();
      let gone = '', paused = false;
      const loader = gridLoader({ doc, box: () => scrollerOf(o.grid(), doc), count: () => o.videos(handle).length, gone: () => !!gone,
        hidden: (on) => { if (on !== paused) { paused = on; if (on) show('Waiting: show this tab to load more'); } } });
      // "12 of 240+ · 96 MB · 6.1 MB/s"
      const got = new Map<string, number>(); let words = '', shown = 0, t0 = 0;
      const speed = () => {
        const mb = [...got.values()].reduce((a, n) => a + n, 0) / 1e6, s = (Date.now() - t0) / 1000;
        if (words && !paused && Date.now() - shown > 500) { shown = Date.now(); show(mb >= 1 && s > 1 ? `${words} · ${Math.round(mb)} MB · ${(mb / s).toFixed(1)} MB/s` : words); }
      };
      const b = startBulk({
        list: () => o.videos(handle), more: loader, had: (id) => had.has(id), limit: r.limit, only: r.only,
        save: async (i) => {
          const f = pickVideoFile(i.files ?? [], r.quality); t0 ||= Date.now();
          await keepVideo(i, f, `Video Library/${who.platform} @${handle}/`, (n) => { got.set(i.platform_id, n * (f?.bytes ?? 0)); speed(); });
        },
        onState: (s) => { words = / of /.test(s.text) ? s.text : ''; if (!s.running || !words) { if (!paused || !s.running) show(s.text); } else speed(); },
      });
      bulk = { handle, stop: (why = 'Stopped') => { gone ||= why; b.stop(why); } };
      return await b.done;
    } finally { bulk = null; mark(); }
  }
  /** From the button or the sorted panel: the result stays on the button for a while. */
  const bulkNow = (r: BulkRequest) => creatorVideos(r).then((s) => { note(s.text, 20000); return s; }, (e) => { note(e instanceof Error ? e.message : 'Could not download', 9000); throw e; });
  const cover = (item: FeedItem | null) => work('Cover…', async () => {
    const c = await fetchCover(item?.thumbnail_url, fetch.bind(globalThis));
    await o.saveFile(c.blob, fileName(item!, `cover.${c.ext}`));
    return 'Downloaded the cover';
  });
  run(dl).addEventListener('click', () => { if (bulk) { bulk.stop(); return; } if (wide) { if (menu?.dataset.for === 'download') closeMenu(); else creatorMenu(); return; } const i = o.item(); void video(i, pickVideoFile(i?.files ?? [], quality)); });

  // ---- hands-free scrolling ----
  const scroller = createAutoScroll({
    doc, prefs: () => scroll, kind: o.scrollKind, grid: o.grid,
    onState: (s) => {
      if (s.running !== sc.hasAttribute('data-on')) {
        sc.toggleAttribute('data-on', s.running); mark();
        run(sc).querySelector('svg')!.outerHTML = s.running ? STOP : SCROLL;
        const go = menu?.querySelector('.go'); if (go) go.textContent = s.running ? 'Stop' : 'Start';
      }
      label(sc, s.running ? s.text : 'Auto scroll', s.running ? 'Stop scrolling (Esc)' : s.text || 'Scroll to the next video by itself');
    },
  });
  const toggle = () => { if (scroller.running) scroller.stop(); else { closeMenu(); scroller.start(); } };
  run(sc).addEventListener('click', toggle);

  // ---- menus ----
  function closeMenu() { menu?.remove(); menu = null; for (const g of [dl, sc]) more(g).setAttribute('aria-expanded', 'false'); }
  function openMenu(g: HTMLElement, name: string): HTMLElement {
    closeMenu();
    const m = doc.createElement('div'); m.className = 'toolmenu'; m.setAttribute('role', 'dialog'); m.setAttribute('aria-label', name); m.dataset.for = g.dataset.tool;
    m.style.bottom = `${parseInt(box.style.bottom || '144', 10) + 44}px`;
    const s = doc.createElement('strong'); s.textContent = name; m.append(s);
    box.before(m); // before the creator panel, if open, so the same rule hides both
    menu = m; more(g).setAttribute('aria-expanded', 'true');
    return m;
  }
  const choice = (into: Element, text: string, small: string, on: () => void) => {
    const b = doc.createElement('button'); b.type = 'button'; b.textContent = text;
    if (small) { const s = doc.createElement('small'); s.textContent = small; b.append(s); }
    b.addEventListener('click', on); into.append(b); return b;
  };
  const para = (into: Element, t: string) => { const p = doc.createElement('p'); p.textContent = t; into.append(p); };
  function creatorMenu() {
    const who = o.creator(); if (!who) return;
    const m = openMenu(dl, 'Download all videos');
    m.insertAdjacentHTML('beforeend', `<div class="row"><span>Which videos</span><div class="seg" data-n role="group" aria-label="Which videos"></div></div>
      <div class="row"><span>Quality</span><div class="seg" data-q role="group" aria-label="Quality"></div></div><label class="check"><input type="checkbox"> Skip the ones I already downloaded</label>`);
    const paint = () => {
      m.querySelectorAll<HTMLElement>('[data-n] button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === String(all.limit ?? 0))));
      m.querySelectorAll<HTMLElement>('[data-q] button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === String(quality ?? 0))));
    };
    for (const n of [0, 10, 30, 50, 100, 200]) choice(m.querySelector('[data-n]')!, n ? `Newest ${n}` : 'All', '', () => { all = { ...all, limit: n || null }; keep(); paint(); }).dataset.v = String(n);
    if (quality && ![1080, 720, 540].includes(quality)) quality = quality > 720 ? 720 : quality > 540 ? 540 : 360;
    for (const [q, t] of [[0, 'Best'], [1080, '1080p'], [720, '720p'], [540, '540p'], [360, 'Smallest']] as const) choice(m.querySelector('[data-q]')!, t, '', () => { quality = q || null; keep(); paint(); }).dataset.v = String(q);
    const skip = m.querySelector<HTMLInputElement>('input[type="checkbox"]')!; skip.checked = all.skip;
    skip.addEventListener('change', () => { all = { ...all, skip: skip.checked }; keep(); });
    choice(m, 'Start', '', () => { void bulkNow({ quality, ...all }).catch(() => undefined); }).className = 'go';
    para(m, `Without the added watermark, into Downloads › Video Library › ${who.platform} @${who.handle}. Keep this tab in view: the page scrolls to load the rest.`);
    para(m, 'Sites can limit accounts that load hundreds of videos in one go. Only download what you have the right to use.');
    paint(); m.querySelector<HTMLButtonElement>('.go')!.focus();
  }
  function downloadMenu() {
    if (wide) { creatorMenu(); return; }
    const item = o.item(), files = item?.files ?? [], m = openMenu(dl, 'Download'), chosen = pickVideoFile(files, quality);
    for (const f of files) {
      // The top one keeps "best" as your choice, so the next video gets its own best too
      const b = choice(m, fileLabel(f) + (f === files[0] ? ' · best' : ''), fileNote(f), () => { quality = f.quality === files[0]!.quality ? null : f.quality; keep(); void video(item, f); });
      if (f === chosen) { b.setAttribute('aria-pressed', 'true'); b.title = 'One tap on Download takes this one'; }
    }
    if (!files.length) para(m, NO_FILE);
    if (item?.thumbnail_url) choice(m, 'Cover image', 'Full size', () => void cover(item));
    if (item?.caption) choice(m, 'Copy caption', '', () => { closeMenu(); void navigator.clipboard.writeText(item.caption!).then(() => note('Caption copied', 2500), () => note('Could not copy')); });
    para(m, 'Without the added watermark. Only download what you have the right to use.');
    m.querySelector('button')?.focus();
  }
  function scrollMenu() {
    const m = openMenu(sc, 'Auto scroll');
    m.insertAdjacentHTML('beforeend', `<div class="row"><span>Scroll speed</span><div class="seg" role="group" aria-label="Scroll speed"></div></div>
      <div class="row"><span><label for="vl-wait">Wait after each scroll</label><output></output></span><input id="vl-wait" type="range" min="0" max="${MAX_WAIT}" step="1"></div>
      <label class="check"><input type="checkbox"> Let each video finish first</label>`);
    const seg = m.querySelector('.seg')!, range = m.querySelector<HTMLInputElement>('input[type="range"]')!, out = m.querySelector('output')!, check = m.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    const paint = () => {
      seg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.speed === scroll.speed)));
      out.textContent = scroll.wait === 1 ? '1 second' : `${scroll.wait} seconds`;
    };
    for (const [s, t] of [['slow', 'Slow'], ['normal', 'Normal'], ['fast', 'Fast']] as const) choice(seg, t, '', () => { scroll = { ...scroll, speed: s }; keep(); paint(); }).dataset.speed = s;
    range.value = String(scroll.wait); check.checked = scroll.finish;
    range.addEventListener('input', () => { scroll = { ...scroll, wait: Number(range.value) }; paint(); });
    range.addEventListener('change', keep);
    check.addEventListener('change', () => { scroll = { ...scroll, finish: check.checked }; keep(); });
    choice(m, scroller.running ? 'Stop' : 'Start', '', toggle).className = 'go';
    para(m, 'Pauses while you type, pause the video or leave this tab. Esc stops it. TikTok and Instagram can limit accounts that scroll by themselves for long, so keep it to when you are watching.');
    paint(); range.focus();
  }
  more(dl).addEventListener('click', () => (menu?.dataset.for === 'download' ? closeMenu() : downloadMenu()));
  more(sc).addEventListener('click', () => (menu?.dataset.for === 'scroll' ? closeMenu() : scrollMenu()));
  // Escape closes the menu; a press anywhere else on the page does too
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeMenu(); };
  const onDown = (e: Event) => { if (menu && !e.composedPath().some((n) => n === menu || n === box)) closeMenu(); };
  doc.addEventListener('keydown', onKey, true); doc.addEventListener('pointerdown', onDown, true);

  return {
    el: box,
    /** Which buttons this page gets, and how far above the page's corner they sit. */
    layout(v: { download: boolean; scroll: boolean; bottom: number }) {
      const creator = o.creator();
      if (!!creator !== wide) { wide = !!creator; if (menu?.dataset.for === 'download') closeMenu(); if (!busy && !bulk) rest(); }
      if (bulk && creator?.handle !== bulk.handle) bulk.stop('Stopped: you left the profile');
      dl.hidden = !v.download; sc.hidden = !v.scroll; box.hidden = !v.download && !v.scroll;
      if (box.style.bottom !== `${v.bottom}px`) { box.style.bottom = `${v.bottom}px`; if (menu) menu.style.bottom = `${v.bottom + 44}px`; }
      if (box.hidden) { closeMenu(); scroller.stop(); }
    },
    /** Another video: a list of the last one's files must not stay open. */
    moved() { if (menu?.dataset.for === 'download') closeMenu(); },
    /** The sorted panel's "Download selected". */
    selected: (ids: ReadonlySet<string>) => bulkNow({ quality, limit: null, skip: false, only: ids }),
    /** For the web app's requests: throws with the reason when it didn't work. */
    creatorVideos,
    one: async (q: number | null, onText: (t: string) => void) => { const i = o.item(); return keepVideo(i, pickVideoFile(i?.files ?? [], q), '', (n) => onText(`Downloading ${Math.round(n * 100)}%`)); },
    destroy() { bulk?.stop(); scroller.stop(); closeMenu(); box.hidden = true; doc.removeEventListener('keydown', onKey, true); doc.removeEventListener('pointerdown', onDown, true); },
  };
}
