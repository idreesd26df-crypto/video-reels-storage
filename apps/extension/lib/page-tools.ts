// 0.10.0: the Download and Auto scroll buttons on TikTok, Instagram and YouTube Shorts, each with its small settings menu.
import { pickVideoFile, type FeedItem, type VideoFile } from '@vl/core';
import { cleanScrollPrefs, createAutoScroll, MAX_WAIT, SCROLL_DEFAULTS, type ScrollKind, type ScrollPrefs } from './auto-scroll';
import { fetchCover, fetchVideo, fileLabel, fileName, fileNote, saveBlob, type Joiner } from './download';

export const TOOLS_KEY = 'vl-tools';
const svg = (d: string) => `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const DOWN = svg('<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>'), SCROLL = svg('<rect x="7" y="2" width="10" height="20" rx="5"/><path d="M12 7v4M9.5 15l2.5 2.5 2.5-2.5"/>');
const STOP = svg('<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/>'), CARET = svg('<path d="M6 15l6-6 6 6"/>');

export const TOOLS_CSS = `
  .tools { all: initial; position: fixed; z-index: 2147483647; right: var(--vl-right, 20px); left: var(--vl-left, auto); bottom: 144px; display: inline-flex; gap: 8px; }
  .tools:not([data-running]):has(~ .cpanel), .toolmenu:has(~ .cpanel) { display: none; }
  .tools .grp { display: inline-flex; height: 36px; border-radius: 999px; overflow: hidden; background: rgba(24,24,32,.94); box-shadow: 0 6px 20px rgba(0,0,0,.35), inset 0 0 0 1px rgba(255,255,255,.18); }
  .tools button { position: static; height: 36px; padding: 0 4px 0 12px; gap: 6px; border-radius: 0; background: none; box-shadow: none; font-size: 12.5px; max-width: 230px; font-variant-numeric: tabular-nums; }
  .tools button:hover { transform: none; box-shadow: none; background: rgba(255,255,255,.12); }
  .tools button.more { padding: 0 10px 0 6px; }
  .tools button:focus-visible { outline-offset: -3px; border-radius: 999px; }
  .tools button[disabled] { cursor: progress; }
  .tools .grp[data-on] { background: linear-gradient(135deg, #0f766e, #0d9488); }
  .toolmenu { all: initial; box-sizing: border-box; position: fixed; z-index: 2147483647; right: var(--vl-right, 20px); left: var(--vl-left, auto); width: 272px; max-width: calc(100vw - 40px); max-height: calc(100vh - 220px); overflow: auto;
    display: grid; gap: 4px; padding: 12px; border-radius: 14px; background: #fff; color: #1c1c28; color-scheme: light; box-shadow: 0 14px 44px rgba(0,0,0,.35); font: 500 13px/1.4 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  .toolmenu * { box-sizing: border-box; }
  .toolmenu strong { font-weight: 700; font-size: 14px; padding: 0 4px 4px; }
  .toolmenu button { position: static; display: flex; justify-content: space-between; width: 100%; max-width: none; height: auto; min-height: 38px; gap: 10px; white-space: nowrap; padding: 6px 10px; border-radius: 9px; background: none; box-shadow: none; color: #1c1c28; }
  .toolmenu button:hover { transform: none; box-shadow: none; background: #f1f1f5; }
  .toolmenu button small { font: 500 11.5px/1.3 ui-sans-serif, system-ui, sans-serif; color: #6b6b80; text-align: right; white-space: normal; }
  .toolmenu button[aria-pressed="true"] { background: #ece9ff; color: #4537c9; }
  .toolmenu button.go { justify-content: center; margin-top: 6px; background: #0f766e; color: #fff; }
  .toolmenu .row { display: grid; gap: 6px; padding: 4px; }
  .toolmenu .row > span { display: flex; justify-content: space-between; font-weight: 600; }
  .toolmenu .seg { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px; }
  .toolmenu .seg button { justify-content: center; background: #f1f1f5; }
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
}
const NO_FILE = 'No video file found. Open the video on its own page, reload, and try again.';

export function createPageTools(o: ToolsOptions) {
  const doc = o.root.ownerDocument;
  let scroll: ScrollPrefs = SCROLL_DEFAULTS, quality: number | null = null, menu: HTMLElement | null = null, busy = false, noteTimer = 0;
  const box = doc.createElement('div'); box.className = 'tools'; box.hidden = true;
  box.innerHTML = `<div class="grp" data-tool="download"><button type="button" class="run">${DOWN}<span class="label">Download</span></button><button type="button" class="more" aria-label="Choose the quality, or download the cover" title="Quality and cover" aria-expanded="false">${CARET}</button></div>
    <div class="grp" data-tool="scroll"><button type="button" class="run">${SCROLL}<span class="label">Auto scroll</span></button><button type="button" class="more" aria-label="Scroll speed and waiting time" title="Speed and waiting time" aria-expanded="false">${CARET}</button></div>`;
  o.root.append(box);
  const [dl, sc] = Array.from(box.querySelectorAll<HTMLElement>('.grp')) as [HTMLElement, HTMLElement];
  const run = (g: HTMLElement) => g.querySelector<HTMLButtonElement>('.run')!, more = (g: HTMLElement) => g.querySelector<HTMLButtonElement>('.more')!;
  const label = (g: HTMLElement, t: string, title = t) => { const s = run(g).querySelector('.label')!; if (s.textContent !== t) s.textContent = t; run(g).title = title; };
  run(dl).title = 'Download this video without the watermark'; run(sc).title = 'Scroll to the next video by itself';
  run(dl).setAttribute('aria-live', 'polite');
  void o.load().then((raw) => {
    const v = (raw && typeof raw === 'object' ? raw : {}) as { scroll?: unknown; quality?: unknown };
    scroll = cleanScrollPrefs(v.scroll); quality = typeof v.quality === 'number' ? v.quality : null;
  }, () => undefined);
  const keep = () => o.save({ scroll, quality });

  // ---- downloads ----
  const note = (t: string, ms = 5000) => { label(dl, t); clearTimeout(noteTimer); noteTimer = window.setTimeout(() => { if (!busy) label(dl, 'Download', 'Download this video without the watermark'); }, ms); };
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
  const video = (item: FeedItem | null, f: VideoFile | undefined) => work('Starting…', async () => {
    if (!item || !f) throw new Error(NO_FILE);
    const blob = await fetchVideo(f, fetch.bind(globalThis), joiner, (n) => label(dl, `${Math.round(n * 100)}%`));
    saveBlob(doc, blob, fileName(item, `${f.quality}p.mp4`));
    return `Downloaded ${f.quality}p`;
  });
  const cover = (item: FeedItem | null) => work('Cover…', async () => {
    const c = await fetchCover(item?.thumbnail_url, fetch.bind(globalThis));
    saveBlob(doc, c.blob, fileName(item!, `cover.${c.ext}`));
    return 'Downloaded the cover';
  });
  run(dl).addEventListener('click', () => { const i = o.item(); void video(i, pickVideoFile(i?.files ?? [], quality)); });

  // ---- hands-free scrolling ----
  const scroller = createAutoScroll({
    doc, prefs: () => scroll, kind: o.scrollKind, grid: o.grid,
    onState: (s) => {
      if (s.running !== sc.hasAttribute('data-on')) {
        sc.toggleAttribute('data-on', s.running); box.toggleAttribute('data-running', s.running);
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
  function downloadMenu() {
    const item = o.item(), files = item?.files ?? [], m = openMenu(dl, 'Download'), chosen = pickVideoFile(files, quality);
    for (const f of files) {
      const b = choice(m, fileLabel(f), fileNote(f), () => { quality = f.quality; keep(); void video(item, f); });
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
      dl.hidden = !v.download; sc.hidden = !v.scroll; box.hidden = !v.download && !v.scroll;
      if (box.style.bottom !== `${v.bottom}px`) { box.style.bottom = `${v.bottom}px`; if (menu) menu.style.bottom = `${v.bottom + 44}px`; }
      if (box.hidden) { closeMenu(); scroller.stop(); }
    },
    /** Another video: a list of the last one's files must not stay open. */
    moved() { if (menu?.dataset.for === 'download') closeMenu(); },
    destroy() { scroller.stop(); closeMenu(); box.hidden = true; doc.removeEventListener('keydown', onKey, true); doc.removeEventListener('pointerdown', onDown, true); },
  };
}
