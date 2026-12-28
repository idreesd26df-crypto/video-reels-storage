// 0.9.0 "Creator stats" and "Sort videos": a panel in the page button's shadow root on TikTok and Instagram profiles and
// YouTube channel pages. Plain DOM (no React on other sites' pages); every text from a page or the library goes in
// through textContent, never as HTML. It never changes the site's own page: TikTok's grid stays as it is.
import { engagementRate, filterMinViews, percent, shortCount, sortByStat, statReason, type CreatorStats, type SortDir, type SortKey, type StatKey } from '@vl/core';

export interface PanelItem {
  platform_id: string; url: string; title?: string | null; caption?: string | null; published_at?: string | null;
  views: number | null; likes: number | null; comments: number | null; shares: number | null; saves: number | null;
  from?: 'tile' | 'feed' | 'api'; pinned?: boolean;
}
export interface PanelData {
  platform: 'tiktok' | 'instagram' | 'youtube';
  handle: string;
  name?: string;
  stats: (Omit<CreatorStats, 'source' | 'platform' | 'handle'> & { source?: string | null; checked_at?: string | null }) | null;
  items: PanelItem[];
  /** TikTok/Instagram: the page's own list answers were seen (likes, comments and the rest are known). */
  feedSeen: boolean;
  reelsTab?: boolean;
  /** YouTube: what the library knows (tracked, account id), and why nothing is shown when nothing is. */
  tracked?: boolean;
  accountId?: string | null;
  note?: string;
}
export type SendKind = 'save-selected' | 'save-top' | 'stats';
export interface PanelDeps {
  load(): Promise<PanelData>;
  /** Read again every 2 seconds while open (pages that load more as you scroll). */
  live: boolean;
  send?(kind: SendKind, saveIds: string[], data: PanelData): Promise<{ ok: boolean; text: string }>;
  check?(): Promise<{ ok: boolean; text: string }>;
  track?(): Promise<{ ok: boolean; text: string }>;
  openCompetitors(): void;
}

export const CREATOR_CSS = `
  .statsbtn { all: initial; box-sizing: border-box; position: fixed; right: var(--vl-right, 20px); left: var(--vl-left, auto); bottom: 144px; z-index: 2147483647; display: inline-flex; align-items: center; gap: 6px;
    height: 32px; padding: 0 12px; max-width: min(320px, calc(100vw - 40px)); font: 600 12px/1 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #0f766e; background: #fff;
    border-radius: 999px; cursor: pointer; box-shadow: 0 6px 18px rgba(0,0,0,.18), inset 0 0 0 1.5px #5eead4; white-space: nowrap; }
  .statsbtn span { overflow: hidden; text-overflow: ellipsis; }
  .statsbtn:hover { background: #f0fdfa; }
  .statsbtn:focus-visible, .cpanel button:focus-visible, .cpanel select:focus-visible, .cpanel input:focus-visible, .cpanel a:focus-visible { outline: 3px solid #5eead4; outline-offset: 2px; }
  .cpanel { all: initial; box-sizing: border-box; position: fixed; right: var(--vl-right, 20px); left: var(--vl-left, auto); bottom: 188px; z-index: 2147483647; width: min(680px, calc(100vw - 40px));
    max-height: min(720px, calc(100vh - 220px)); display: flex; flex-direction: column; border-radius: 16px; background: #fff; color: #1c1c28;
    font: 13px/1.4 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; box-shadow: 0 18px 48px rgba(20,10,80,.28), 0 0 0 1px rgba(0,0,0,.06); overflow: hidden; }
  .cpanel * { box-sizing: border-box; font: inherit; }
  .cpanel .top { padding: 14px 14px 10px; border-bottom: 1px solid #eee; display: grid; gap: 10px; }
  .cpanel .head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .cpanel .ttl { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
  .cpanel .ttl strong { font-weight: 700; font-size: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .cpanel .ttl .h { color: #6b6b80; font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .cpanel .x { all: unset; cursor: pointer; width: 28px; height: 28px; border-radius: 8px; display: grid; place-items: center; color: #666; font-size: 16px; flex: none; }
  .cpanel .x:hover { background: #f1f1f5; }
  .cpanel .kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
  .cpanel .kpi { padding: 8px 10px; border-radius: 10px; background: #f6f6fa; min-width: 0; }
  .cpanel .kpi dt { font-size: 10.5px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; color: #6b6b80; }
  .cpanel .kpi dd { margin: 2px 0 0; font-size: 17px; font-weight: 700; font-variant-numeric: tabular-nums; }
  .cpanel .kpi .why { display: block; font-size: 10.5px; color: #8a8a9c; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .cpanel .src, .cpanel .loaded { font-size: 11.5px; color: #6b6b80; }
  .cpanel .loaded strong { color: #1c1c28; font-weight: 700; }
  .cpanel .controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .cpanel .controls label { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: #444; }
  .cpanel select, .cpanel input { border: 1px solid #d9d9e3; border-radius: 8px; padding: 5px 8px; background: #fff; color: #1c1c28; font-size: 12px; }
  .cpanel input[type="number"] { width: 92px; }
  .cpanel .dir { all: unset; cursor: pointer; padding: 5px 10px; border-radius: 8px; border: 1px solid #d9d9e3; font-size: 12px; font-weight: 600; }
  .cpanel .tbl { overflow: auto; flex: 1 1 auto; min-height: 80px; }
  .cpanel table { border-collapse: collapse; width: 100%; font-size: 12px; font-variant-numeric: tabular-nums; }
  .cpanel th { position: sticky; top: 0; background: #fafafd; z-index: 1; text-align: right; font-weight: 700; color: #555; padding: 7px 8px; border-bottom: 1px solid #eee; white-space: nowrap; }
  .cpanel th.l, .cpanel td.l { text-align: left; }
  .cpanel th button { all: unset; cursor: pointer; }
  .cpanel th[aria-sort="descending"] button::after { content: " ↓"; } .cpanel th[aria-sort="ascending"] button::after { content: " ↑"; }
  .cpanel td { padding: 6px 8px; border-bottom: 1px solid #f2f2f6; text-align: right; white-space: nowrap; }
  .cpanel td.cap { max-width: 220px; overflow: hidden; text-overflow: ellipsis; }
  .cpanel td.cap a { color: #1c1c28; text-decoration: none; } .cpanel td.cap a:hover { text-decoration: underline; }
  .cpanel td.na { color: #a0a0b2; }
  .cpanel td.rank { color: #8a8a9c; }
  .cpanel tr.pin td.cap::before { content: "📌 "; }
  .cpanel .empty { padding: 18px 14px; color: #555; }
  .cpanel .foot { padding: 10px 14px 12px; border-top: 1px solid #eee; display: grid; gap: 8px; }
  .cpanel .acts { display: flex; flex-wrap: wrap; gap: 8px; }
  .cpanel .act { all: unset; cursor: pointer; padding: 8px 12px; border-radius: 999px; font-weight: 700; font-size: 12px; background: #f1f1f5; color: #1c1c28; }
  .cpanel .act.primary { background: linear-gradient(135deg, #0f766e, #0d9488); color: #fff; }
  .cpanel .act[disabled] { opacity: .55; cursor: default; }
  .cpanel .msg { font-size: 12px; color: #15803d; } .cpanel .msg.err { color: #c42b2b; }
  .cpanel .fine { font-size: 10.5px; color: #8a8a9c; }
  @media (max-width: 560px) { .cpanel .kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); } .cpanel td.cap { max-width: 120px; } }
  @media (prefers-color-scheme: dark) {
    .statsbtn { background: #1c1c24; color: #5eead4; }
    .cpanel { background: #1c1c24; color: #ececf1; box-shadow: 0 18px 48px rgba(0,0,0,.6), 0 0 0 1px rgba(255,255,255,.08); }
    .cpanel .top, .cpanel .foot { border-color: #2a2a35; } .cpanel .kpi { background: #24242e; } .cpanel th { background: #20202a; color: #bbb; border-color: #2a2a35; }
    .cpanel td { border-color: #24242e; } .cpanel td.cap a { color: #ececf1; } .cpanel .loaded strong { color: #ececf1; }
    .cpanel select, .cpanel input { background: #14141a; color: #ececf1; border-color: #3a3a48; } .cpanel .dir { border-color: #3a3a48; }
    .cpanel .act { background: #2a2a35; color: #ececf1; } .cpanel .x:hover { background: #2a2a35; } .cpanel .controls label { color: #ccc; } .cpanel .empty { color: #ccc; }
  }
`;

const SORTS: { key: SortKey; label: string }[] = [
  { key: 'views', label: 'Views' }, { key: 'likes', label: 'Likes' }, { key: 'comments', label: 'Comments' }, { key: 'shares', label: 'Shares' },
  { key: 'saves', label: 'Saves' }, { key: 'engagement', label: 'Engagement %' }, { key: 'date', label: 'Upload date' },
];
const COLS: { key: SortKey; label: string; title: string }[] = [
  { key: 'views', label: 'Views', title: 'Views' }, { key: 'likes', label: 'Likes', title: 'Likes' }, { key: 'comments', label: 'Comm.', title: 'Comments' },
  { key: 'shares', label: 'Shares', title: 'Shares' }, { key: 'saves', label: 'Saves', title: 'Saves (bookmarks)' },
  { key: 'engagement', label: 'Eng.', title: 'Engagement: (likes + comments + shares + saves) ÷ views, calculated by Video Library' }, { key: 'date', label: 'Date', title: 'Upload date' },
];
const PLATFORM = { tiktok: 'TikTok', instagram: 'Instagram', youtube: 'YouTube' } as const;

/** Only links to the platform's own site are made clickable. */
export function safeLink(url: string, platform: PanelData['platform']): string | null {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, '');
    const ok = platform === 'tiktok' ? host === 'tiktok.com' : platform === 'instagram' ? host === 'instagram.com' : host === 'youtube.com' || host === 'youtu.be';
    return u.protocol === 'https:' && ok ? u.href : null;
  } catch { return null; }
}

/** The four totals for a platform, with "—" and a reason where a number isn't known. */
export function kpis(d: PanelData): { label: string; value: string; why: string }[] {
  const s = d.stats;
  const cell = (label: string, v: number | null | undefined, what: Parameters<typeof statReason>[1]) =>
    ({ label, value: shortCount(v ?? null), why: v == null ? statReason(d.platform, what, { loaded: !!s }) : '' });
  if (d.platform === 'youtube') return [
    cell('Subscribers', s?.followers, 'followers'), cell('Videos', s?.video_count, 'video_count'), cell('Total views', s?.total_views, 'total_views'),
    { label: 'Following', value: '—', why: statReason('youtube', 'following') },
  ];
  if (d.platform === 'instagram') return [
    cell('Followers', s?.followers, 'followers'), cell('Following', s?.following, 'following'), cell('Posts', s?.video_count, 'video_count'),
    { label: 'Total likes', value: '—', why: statReason('instagram', 'total_likes') },
  ];
  return [cell('Followers', s?.followers, 'followers'), cell('Following', s?.following, 'following'), cell('Total likes', s?.total_likes, 'total_likes'), cell('Videos', s?.video_count, 'video_count')];
}

/** "47 videos loaded — scroll to load more", and what is still missing. */
export function loadedLine(d: PanelData): string {
  const n = d.items.length;
  if (d.platform === 'youtube') return n ? `${n} videos known from YouTube's official API` : 'No videos known yet';
  const what = d.platform === 'instagram' ? (n === 1 ? 'Reel' : 'Reels') : n === 1 ? 'video' : 'videos';
  return `${n} ${what} loaded — scroll the page to load more`;
}

export function openCreatorPanel(root: ShadowRoot, deps: PanelDeps) {
  root.querySelector('.cpanel')?.remove();
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
    const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e;
  };
  const panel = el('div', 'cpanel'); panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Creator stats and sorting');
  const top = el('div', 'top');
  const head = el('div', 'head'); const ttl = el('div', 'ttl'); const name = el('strong', undefined, 'Creator stats'); const handle = el('span', 'h');
  ttl.append(name, handle);
  const x = el('button', 'x', '✕'); x.type = 'button'; x.setAttribute('aria-label', 'Close');
  head.append(ttl, x);
  const kp = el('dl', 'kpis');
  const src = el('div', 'src');
  const loaded = el('div', 'loaded');
  const controls = el('div', 'controls');
  const sortLab = el('label', undefined, 'Sort by'); const sortSel = el('select'); sortSel.setAttribute('aria-label', 'Sort by');
  for (const s of SORTS) { const o = el('option', undefined, s.label); o.value = s.key; sortSel.append(o); }
  sortLab.append(sortSel);
  const dir = el('button', 'dir'); dir.type = 'button';
  const minLab = el('label', undefined, 'Min views'); const minIn = el('input'); minIn.type = 'number'; minIn.min = '0'; minIn.step = '1000'; minIn.placeholder = 'any';
  minIn.setAttribute('aria-label', 'Minimum views'); minLab.append(minIn);
  controls.append(sortLab, dir, minLab);
  top.append(head, kp, src, loaded, controls);
  const tbl = el('div', 'tbl');
  const foot = el('div', 'foot'); const acts = el('div', 'acts'); const msg = el('div', 'msg'); msg.setAttribute('role', 'status');
  const fine = el('div', 'fine');
  foot.append(acts, msg, fine);
  panel.append(top, tbl, foot);
  root.append(panel);

  let data: PanelData | null = null;
  let key: SortKey = 'views'; let order: SortDir = 'desc'; let min = 0;
  const picked = new Set<string>();
  let busy = false;

  const shown = () => (data ? sortByStat(filterMinViews(data.items, min), key, order) : []);
  const setMsg = (text: string, ok = true) => { msg.textContent = text; msg.className = ok ? 'msg' : 'msg err'; };

  function renderTop(d: PanelData) {
    name.textContent = d.name || (d.platform === 'youtube' && !d.handle.startsWith('@') ? 'YouTube channel' : `@${d.handle.replace(/^@/, '')}`);
    handle.textContent = `${PLATFORM[d.platform]}${d.name ? ` · @${d.handle.replace(/^@/, '')}` : ''}`;
    kp.replaceChildren(...kpis(d).map((k) => {
      const box = el('div', 'kpi'); const dt = el('dt', undefined, k.label); const dd = el('dd', undefined, k.value);
      box.append(dt, dd);
      if (k.why) { const w = el('span', 'why', k.why); w.title = k.why; box.append(w); box.title = k.why; }
      return box;
    }));
    if (d.platform === 'youtube') {
      src.textContent = d.stats?.checked_at ? `From YouTube’s official API · checked ${ago(d.stats.checked_at)}${d.stats.followers != null ? ' · subscribers are rounded by YouTube' : ''}`
        : d.note ?? (d.tracked ? 'Waiting for the first check through YouTube’s official API' : 'Track this channel to get its numbers from YouTube’s official API');
    } else src.textContent = d.note ?? 'Read from this page just now. Nothing is fetched or scrolled for you.';
    const hint = d.platform === 'youtube' ? '' : !d.feedSeen
      ? (d.platform === 'tiktok' ? ' · likes, comments, shares and saves show once TikTok loads more videos as you scroll (or reload the page once)'
        : ' · likes and comments show once Instagram loads more as you scroll (or reload the page once)')
      : d.platform === 'instagram' && !d.reelsTab ? ' · open the Reels tab to see views' : '';
    loaded.replaceChildren();
    const b = el('strong', undefined, loadedLine(d).split(' — ')[0]!); loaded.append(b);
    const rest = loadedLine(d).includes(' — ') ? ` — ${loadedLine(d).split(' — ')[1]}` : '';
    loaded.append(document.createTextNode(rest + hint));
    minLab.hidden = false;
  }

  function renderTable() {
    if (!data) return;
    const list = shown();
    sortSel.value = key;
    dir.textContent = order === 'desc' ? 'Most first' : 'Fewest first';
    dir.setAttribute('aria-label', order === 'desc' ? 'Most first; switch to fewest first' : 'Fewest first; switch to most first');
    if (!data.items.length) {
      tbl.replaceChildren(el('div', 'empty', data.platform === 'youtube'
        ? (data.tracked ? 'No videos known yet. Press Check now, or wait for the daily check.' : 'Track this channel and its videos come from YouTube’s official API (the newest 200).')
        : 'No videos loaded yet. Scroll the profile’s grid and they show here.'));
    } else {
      const table = el('table'); const thead = el('thead'); const hr = el('tr');
      const canPick = !!deps.send && data.platform !== 'youtube';
      if (canPick) {
        const th = el('th', 'l'); const all = el('input'); all.type = 'checkbox'; all.setAttribute('aria-label', 'Pick all shown');
        all.checked = list.length > 0 && list.every((i) => picked.has(i.platform_id));
        all.addEventListener('change', () => { list.forEach((i) => (all.checked ? picked.add(i.platform_id) : picked.delete(i.platform_id))); renderTable(); renderActs(); });
        th.append(all); hr.append(th);
      }
      hr.append(el('th', 'l', '#'), el('th', 'l', data.platform === 'youtube' ? 'Video' : 'Caption'));
      for (const c of COLS) {
        if (data.platform === 'youtube' && (c.key === 'shares' || c.key === 'saves')) continue;
        if (data.platform === 'instagram' && c.key === 'saves') continue;
        const th = el('th'); th.title = c.title;
        if (c.key === key) th.setAttribute('aria-sort', order === 'desc' ? 'descending' : 'ascending');
        const b = el('button', undefined, c.label); b.type = 'button';
        b.addEventListener('click', () => { if (key === c.key) order = order === 'desc' ? 'asc' : 'desc'; else { key = c.key; order = 'desc'; } renderTable(); });
        th.append(b); hr.append(th);
      }
      thead.append(hr);
      const tb = el('tbody');
      list.slice(0, 500).forEach((i, n) => {
        const tr = el('tr'); if (i.pinned) tr.className = 'pin';
        if (canPick) {
          const td = el('td', 'l'); const cb = el('input'); cb.type = 'checkbox'; cb.checked = picked.has(i.platform_id);
          cb.setAttribute('aria-label', `Pick ${i.title || i.caption || i.platform_id}`);
          cb.addEventListener('change', () => { if (cb.checked) picked.add(i.platform_id); else picked.delete(i.platform_id); renderActs(); });
          td.append(cb); tr.append(td);
        }
        tr.append(el('td', 'l rank', String(n + 1)));
        const cap = el('td', 'l cap'); const label = (i.title || i.caption || (i.pinned ? 'Pinned video' : 'Untitled')).replace(/\s+/g, ' ').trim();
        const href = safeLink(i.url, data!.platform);
        if (href) { const a = el('a', undefined, label); a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer'; cap.append(a); } else cap.textContent = label;
        cap.title = label; tr.append(cap);
        const num = (k: StatKey) => {
          const v = i[k]; const td = el('td', v == null ? 'na' : undefined, shortCount(v));
          if (v == null) td.title = statReason(data!.platform, k, { fromTile: i.from === 'tile', reelsTab: data!.reelsTab, loaded: data!.platform !== 'youtube' || !!i.from });
          else td.title = v.toLocaleString();
          return td;
        };
        tr.append(num('views'), num('likes'), num('comments'));
        if (data!.platform !== 'youtube') tr.append(num('shares'));
        if (data!.platform === 'tiktok') tr.append(num('saves'));
        const eng = engagementRate(i); const et = el('td', eng == null ? 'na' : undefined, percent(eng)); et.title = eng == null ? 'Needs views and likes' : 'Calculated by Video Library'; tr.append(et);
        tr.append(el('td', i.published_at ? undefined : 'na', i.published_at ? shortDate(i.published_at) : '—'));
        tb.append(tr);
      });
      table.append(thead, tb);
      const keepScroll = tbl.scrollTop;
      tbl.replaceChildren(table);
      tbl.scrollTop = keepScroll;
    }
    const unknown = data.items.filter((i) => i.views == null).length;
    fine.textContent = `${unknown ? `${unknown} ${unknown === 1 ? 'video has' : 'videos have'} no view count yet (listed last). ` : ''}Unknown numbers show “—”, never 0. Engagement = (likes + comments + shares + saves) ÷ views, calculated by Video Library.${data.platform === 'youtube' ? ' Numbers from the YouTube Data API.' : ''}`;
  }

  function renderActs() {
    if (!data) return;
    acts.replaceChildren();
    const btn = (text: string, primary: boolean, on: () => Promise<{ ok: boolean; text: string }>, disabled = false) => {
      const b = el('button', primary ? 'act primary' : 'act', text); b.type = 'button'; b.disabled = disabled || busy;
      b.addEventListener('click', async () => {
        if (busy) return;
        busy = true; renderActs(); setMsg('Working…');
        try { const r = await on(); setMsg(r.text, r.ok); } catch (e) { setMsg(e instanceof Error ? e.message : String(e), false); }
        busy = false; renderActs();
      });
      return b;
    };
    if (data.platform !== 'youtube' && deps.send) {
      const d = data;
      const sel = d.items.filter((i) => picked.has(i.platform_id)).map((i) => i.platform_id);
      acts.append(
        btn(`Save selected to Inbox${sel.length ? ` (${sel.length})` : ''}`, false, () => deps.send!('save-selected', sel, d), sel.length === 0),
        // The 10 highest by the chosen column (whichever way the list is turned), among those shown
        btn('Save top 10', false, () => deps.send!('save-top', sortByStat(filterMinViews(d.items, min), key, 'desc').filter((i) => sortValueKnown(i, key)).slice(0, 10).map((i) => i.platform_id), d), d.items.length === 0),
        btn('Send stats to Competitors', true, () => deps.send!('stats', [], d), d.items.length === 0 && !d.stats),
      );
    } else {
      if (!data.tracked && deps.track) acts.append(btn('Track this channel', true, deps.track));
      if (data.tracked && data.accountId && deps.check) acts.append(btn('Check now', true, deps.check));
    }
    const open = el('button', 'act', 'Open Competitors'); open.type = 'button'; open.addEventListener('click', () => deps.openCompetitors());
    acts.append(open);
  }

  async function refresh() {
    try {
      const d = await deps.load();
      if (!panel.isConnected) return;
      const first = !data;
      data = d;
      if (first && d.platform === 'youtube') { key = 'views'; order = 'desc'; }
      renderTop(d); renderTable(); if (!busy) renderActs();
    } catch (e) { if (!data) { tbl.replaceChildren(el('div', 'empty', `Couldn't read this profile: ${e instanceof Error ? e.message : String(e)}`)); } }
  }

  sortSel.addEventListener('change', () => { key = sortSel.value as SortKey; renderTable(); });
  dir.addEventListener('click', () => { order = order === 'desc' ? 'asc' : 'desc'; renderTable(); });
  minIn.addEventListener('input', () => { const v = Number(minIn.value); min = Number.isFinite(v) && v > 0 ? v : 0; renderTable(); });
  const close = () => { clearInterval(timer); panel.remove(); };
  x.addEventListener('click', close);
  panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } });
  const timer = deps.live ? window.setInterval(() => { if (!panel.isConnected) clearInterval(timer); else void refresh(); }, 2000) : undefined;
  void refresh().then(() => sortSel.focus());
  return { close, refresh, panel };
}

function sortValueKnown(i: PanelItem, key: SortKey): boolean {
  if (key === 'engagement') return engagementRate(i) != null;
  if (key === 'date') return !!i.published_at;
  return i[key] != null;
}

function shortDate(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '—';
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(undefined, sameYear ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
}

function ago(iso: string): string {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (!Number.isFinite(s)) return 'some time ago';
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} days ago`;
}
