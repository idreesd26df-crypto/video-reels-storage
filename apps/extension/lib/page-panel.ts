// The quick tag and note panel inside the page button's shadow root. Plain DOM (no React on other sites' pages);
// every text from the library goes in through textContent, never as HTML.
import { buildPatch, chipsFor, patchSummary, type QuickPatch } from './quick-tag';
import type { Folder, Tag } from './messages';

export const PANEL_CSS = `
  .tagbtn { all: initial; box-sizing: border-box; position: fixed; right: 20px; bottom: 144px; z-index: 2147483647; display: inline-flex; align-items: center; gap: 6px;
    height: 32px; padding: 0 12px; font: 600 12px/1 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #3b2fc9; background: #fff;
    border-radius: 999px; cursor: pointer; box-shadow: 0 6px 18px rgba(0,0,0,.18), inset 0 0 0 1.5px #b7afff; }
  .tagbtn:hover { background: #f4f2ff; }
  .tagbtn:focus-visible, .panel button:focus-visible, .panel input:focus-visible, .panel select:focus-visible, .panel textarea:focus-visible { outline: 3px solid #b7afff; outline-offset: 2px; }
  .panel { all: initial; box-sizing: border-box; position: fixed; right: 20px; bottom: 144px; z-index: 2147483647; width: 320px; max-width: calc(100vw - 40px);
    max-height: calc(100vh - 200px); overflow: auto; padding: 14px; border-radius: 14px; background: #fff; color: #1c1c28;
    font: 13px/1.4 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; box-shadow: 0 18px 48px rgba(20,10,80,.28), 0 0 0 1px rgba(0,0,0,.06); }
  .panel * { box-sizing: border-box; font: inherit; }
  .panel .head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
  .panel strong { font-weight: 700; font-size: 14px; }
  .panel .x { all: unset; cursor: pointer; width: 26px; height: 26px; border-radius: 8px; display: grid; place-items: center; color: #666; font-size: 16px; }
  .panel .x:hover { background: #f1f1f5; }
  .panel .lab { display: block; margin: 10px 0 4px; font-size: 11px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; color: #6b6b80; }
  .panel .chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .panel .chip { all: unset; cursor: pointer; padding: 4px 10px; border-radius: 999px; background: #f1f1f5; color: #333; font-size: 12px; }
  .panel .chip[aria-pressed="true"] { background: #5b4cf0; color: #fff; }
  .panel .none { color: #8a8a9c; font-size: 12px; }
  .panel .add { display: flex; gap: 6px; margin-top: 6px; }
  .panel input, .panel select, .panel textarea { width: 100%; border: 1px solid #d9d9e3; border-radius: 8px; padding: 6px 8px; background: #fff; color: #1c1c28; }
  .panel .add select { width: 92px; flex: none; }
  .panel textarea { min-height: 56px; resize: vertical; }
  .panel .foot { display: flex; gap: 8px; align-items: center; justify-content: space-between; margin-top: 12px; }
  .panel .done { all: unset; cursor: pointer; padding: 8px 14px; border-radius: 999px; background: linear-gradient(135deg, #5b4cf0, #9a4cf0); color: #fff; font-weight: 700; }
  .panel .done[disabled] { opacity: .6; cursor: progress; }
  .panel .link { all: unset; cursor: pointer; color: #5b4cf0; font-weight: 600; font-size: 12px; }
  .panel .msg { margin-top: 8px; font-size: 12px; color: #c42b2b; }
  @media (prefers-color-scheme: dark) {
    .panel { background: #1c1c24; color: #ececf1; box-shadow: 0 18px 48px rgba(0,0,0,.6), 0 0 0 1px rgba(255,255,255,.08); }
    .panel .chip { background: #2a2a35; color: #ddd; } .panel .x:hover { background: #2a2a35; }
    .panel input, .panel select, .panel textarea { background: #14141a; color: #ececf1; border-color: #3a3a48; }
    .tagbtn { background: #1c1c24; color: #c9c2ff; } .tagbtn:hover { background: #2a2740; }
  }
`;

export interface PanelDeps {
  /** The library's folders and tags (from the extension, cached there for 2 minutes). */
  extras(): Promise<{ folders: Folder[]; tags: Tag[] } | null>;
  /** Sends the changes; answers an error message, or null when they're in. */
  send(patch: QuickPatch): Promise<string | null>;
  /** Opens the video in the web app. */
  open(): void;
  /** After Done: a line for the page button ("Added 2 tags, note"). */
  done(summary: string): void;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

/** Builds the panel for one saved video. Esc closes it, Ctrl+Enter is Done. Returns the element, already in `root`. */
export function openQuickPanel(root: ShadowRoot, video: { video_id: string; library_id: string }, deps: PanelDeps): HTMLElement {
  root.querySelector('.panel')?.remove();
  const panel = el('div', 'panel');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Tag this video');
  const head = el('div', 'head');
  head.append(el('strong', undefined, 'Tag this video'));
  const close = el('button', 'x', '×'); close.type = 'button'; close.setAttribute('aria-label', 'Close');
  head.append(close);
  panel.append(head);
  const body = el('div'); body.append(el('span', 'none', 'Loading your tags…'));
  panel.append(body);
  const msg = el('div', 'msg'); msg.setAttribute('role', 'alert'); msg.hidden = true;
  const foot = el('div', 'foot');
  const open = el('button', 'link', 'Open in library'); open.type = 'button';
  const done = el('button', 'done', 'Done'); done.type = 'button';
  foot.append(open, done);
  panel.append(msg, foot);
  root.append(panel);

  const picked = new Map<string, { kind: 'hook' | 'format' | 'product' | 'custom'; name: string }>();
  let folders: Folder[] = [];
  let folderSel: HTMLSelectElement | null = null;
  const note = el('textarea'); note.placeholder = 'Note: what to copy, which product fits'; note.maxLength = 5000; note.setAttribute('aria-label', 'Note');
  const remove = () => { panel.remove(); };
  close.addEventListener('click', remove);
  open.addEventListener('click', () => deps.open());

  const chipRow = (kind: 'hook' | 'format', names: string[]) => {
    const row = el('div', 'chips');
    if (!names.length) row.append(el('span', 'none', kind === 'hook' ? 'No hook tags yet: add one below' : 'No format tags yet: add one below'));
    for (const name of names) row.append(chip(kind, name));
    return row;
  };
  const chip = (kind: 'hook' | 'format' | 'product' | 'custom', name: string) => {
    const c = el('button', 'chip', name); c.type = 'button';
    const key = `${kind}:${name}`;
    c.setAttribute('aria-pressed', picked.has(key) ? 'true' : 'false');
    c.addEventListener('click', () => {
      if (picked.has(key)) picked.delete(key); else picked.set(key, { kind, name });
      c.setAttribute('aria-pressed', picked.has(key) ? 'true' : 'false');
    });
    return c;
  };

  void deps.extras().then((x) => {
    body.textContent = '';
    const tags = x?.tags ?? [];
    folders = x?.folders ?? [];
    const hookRow = chipRow('hook', chipsFor(tags, 'hook'));
    const formatRow = chipRow('format', chipsFor(tags, 'format'));
    body.append(el('span', 'lab', 'Hook'), hookRow, el('span', 'lab', 'Format'), formatRow);
    const add = el('div', 'add');
    const kind = el('select'); kind.setAttribute('aria-label', 'Kind of tag');
    for (const k of ['hook', 'format', 'product']) { const o = el('option', undefined, k); o.value = k; kind.append(o); }
    const input = el('input'); input.placeholder = 'New tag, Enter to add'; input.maxLength = 40; input.setAttribute('aria-label', 'New tag');
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' || e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      const name = input.value.replace(/\s+/g, ' ').trim().toLowerCase().slice(0, 40);
      if (!name) return;
      const k = kind.value as 'hook' | 'format' | 'product';
      picked.set(`${k}:${name}`, { kind: k, name });
      const row = k === 'format' ? formatRow : k === 'hook' ? hookRow : null;
      const c = chip(k, name);
      if (row) { row.querySelector('.none')?.remove(); row.append(c); } else body.insertBefore(c, add.nextSibling);
      input.value = '';
    });
    add.append(kind, input);
    body.append(add);
    if (folders.length) {
      folderSel = el('select'); folderSel.setAttribute('aria-label', 'Folder');
      const none = el('option', undefined, 'No folder'); none.value = ''; folderSel.append(none);
      for (const f of folders) { const o = el('option', undefined, f.name); o.value = f.id; folderSel.append(o); }
      body.append(el('span', 'lab', 'Folder'), folderSel);
    }
    body.append(el('span', 'lab', 'Note'), note);
    (body.querySelector('.chip') as HTMLElement | null ?? input).focus();
  });

  const submit = async () => {
    const patch = buildPatch({ ...video, picked: [...picked.values()], note: note.value, folder_id: folderSel?.value || undefined, folders });
    if (!patch) { remove(); return; }
    done.disabled = true; done.textContent = 'Saving…'; msg.hidden = true;
    const err = await deps.send(patch);
    done.disabled = false; done.textContent = 'Done';
    if (err) { msg.textContent = `Couldn't add: ${err}`; msg.hidden = false; return; }
    remove();
    deps.done(patchSummary(patch));
  };
  done.addEventListener('click', () => void submit());
  panel.addEventListener('keydown', (e) => {
    e.stopPropagation(); // keys typed here are not the site's shortcuts (YouTube's k, j, f…)
    if (e.key === 'Escape') { e.preventDefault(); remove(); }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void submit(); }
  });
  // Typing in the panel must not reach the site's own key handlers either
  for (const t of ['keyup', 'keypress'] as const) panel.addEventListener(t, (e) => e.stopPropagation());
  return panel;
}
