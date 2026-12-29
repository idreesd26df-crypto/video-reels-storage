// 0.9.0 "Creator stats" and "Sort videos": a panel in the page button's shadow root on TikTok and Instagram profiles and
// YouTube channel pages. Plain DOM (no React on other sites' pages); every text from a page or the library goes in
// through textContent, never as HTML.
// 0.9.2: a live sorted grid in the place of the profile's own grid. The site's tiles are never moved: Instagram takes
// rows out of the page as you scroll and TikTok reuses its tiles, so a reordered page would break. Videos seen once stay
// in the sorted grid, and scrolling past its end scrolls the page under it, which then loads more as it always does.
import { engagementRate, filterMinViews, percent, shortCount, sortByStat, statReason, type CreatorStats, type SortDir, type SortKey, type StatKey } from '@vl/core';

export interface PanelItem {
  platform_id: string; url: string; title?: string | null; caption?: string | null; published_at?: string | null; seconds?: number;
  thumbnail_url?: string | null;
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
  /** Read again every second while open (pages that load more as you scroll). */
  live: boolean;
  send?(kind: SendKind, saveIds: string[], data: PanelData): Promise<{ ok: boolean; text: string }>;
  /** Downloads the ticked videos (TikTok and Instagram). */
  download?(ids: string[], onText: (t: string) => void): Promise<{ ok: boolean; text: string }>;
  /** 0.15: all of the creator's videos (or the rest of them), the quality with its sizes, and the folder. */
  downloads?: {
    all(resume: boolean, onText: (t: string) => void): Promise<{ ok: boolean; text: string }>; stop(): void; paused(): string | null;
    quality(): number | null; setQuality(q: number | null): void; sizes(ids: readonly string[]): { q: number; name: string; bytes: number; real: string }[];
    folder(): string; setFolder(raw: string): void;
  };
  check?(): Promise<{ ok: boolean; text: string }>;
  track?(): Promise<{ ok: boolean; text: string }>;
  /** The site's own video grid: the sorted grid covers it, and scrolling on moves the page under it. */
  grid?(): Element | null;
  openCompetitors(): void;
}

export const CREATOR_CSS = `
  .statsbtn { all: initial; box-sizing: border-box; position: fixed; right: var(--vl-right, 20px); left: var(--vl-left, auto); bottom: 144px; z-index: 2147483647; display: inline-flex; align-items: center; gap: 6px;
    height: 32px; padding: 0 12px; max-width: min(320px, calc(100vw - 40px)); font: 600 12px/1 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #0f766e; background: #fff;
    border-radius: 999px; cursor: pointer; box-shadow: 0 6px 18px rgba(0,0,0,.18), inset 0 0 0 1.5px #5eead4; white-space: nowrap; }
  .statsbtn span { overflow: hidden; text-overflow: ellipsis; }
  .statsbtn:hover { background: #f0fdfa; }
  .statsbtn:focus-visible, .cpanel button:focus-visible, .cpanel select:focus-visible, .cpanel input:focus-visible, .cpanel a:focus-visible { outline: 3px solid #5eead4; outline-offset: 2px; }
  .cpanel { all: initial; box-sizing: border-box; position: fixed; inset: 0; z-index: 2147483646; display: flex; flex-direction: column; background: #fff; color: #1c1c28; outline: none;
    font: 13px/1.4 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; box-shadow: 0 0 0 1px rgba(0,0,0,.08), 0 0 48px rgba(20,10,80,.18); overflow: hidden; }
  .cpanel * { box-sizing: border-box; font: inherit; }
  .cpanel .top { padding: 12px 20px; border-bottom: 1px solid #eee; display: grid; gap: 10px; }
  .cpanel .head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .cpanel .ttl { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
  .cpanel .ttl strong { font-weight: 700; font-size: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .cpanel .ttl .h { color: #6b6b80; font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .cpanel .x { all: unset; cursor: pointer; width: 28px; height: 28px; border-radius: 8px; display: grid; place-items: center; color: #666; font-size: 16px; flex: none; }
  .cpanel .x:hover { background: #f1f1f5; }
  .cpanel .kpis { display: flex; flex-wrap: wrap; gap: 4px 22px; margin: 0; }
  .cpanel .kpi { display: flex; align-items: baseline; gap: 5px; min-width: 0; }
  .cpanel .kpi dt { order: 1; font-size: 12px; color: #6b6b80; }
  .cpanel .kpi dd { margin: 0; font-size: 16px; font-weight: 700; font-variant-numeric: tabular-nums; }
  .cpanel .kpi .why { display: none; }
  .cpanel .sum { display: block; font-weight: 600; color: inherit; margin-bottom: 2px; }
  @media (max-height: 700px) { .cpanel .src, .cpanel .fine { display: none; } .cpanel .top { padding-top: 8px; padding-bottom: 8px; gap: 6px; } .cpanel .foot { padding-top: 8px; padding-bottom: 8px; } }
  .cpanel .src, .cpanel .loaded { font-size: 11.5px; color: #6b6b80; }
  .cpanel .loaded strong { color: #1c1c28; font-weight: 700; }
  .cpanel .controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .cpanel .controls label { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: #444; }
  .cpanel select, .cpanel input { border: 1px solid #d9d9e3; border-radius: 8px; padding: 5px 8px; background: #fff; color: #1c1c28; font-size: 12px; }
  .cpanel input[type="number"] { width: 92px; }
  .cpanel .seg { display: inline-flex; flex-wrap: wrap; gap: 4px; }
  .cpanel .chip { all: unset; box-sizing: border-box; cursor: pointer; height: 32px; padding: 0 12px; border-radius: 999px; display: inline-flex; align-items: center; background: #f1f1f5; color: #44445a; font-size: 12.5px; font-weight: 600; white-space: nowrap; }
  .cpanel .chip:hover { background: #e6e6ee; }
  .cpanel .chip[aria-pressed="true"] { background: #0f766e; color: #fff; }
  .cpanel .gap { flex: 1; }
  .cpanel .grid { list-style: none; margin: 0; padding: 14px 20px 20px; display: grid; grid-template-columns: repeat(auto-fill, minmax(168px, 1fr)); gap: 16px 12px; }
  .cpanel .grid.wide { grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); }
  .cpanel .vc { position: relative; min-width: 0; display: grid; gap: 6px; align-content: start; }
  .cpanel .cover { position: relative; display: block; aspect-ratio: 3 / 4; border-radius: 10px; overflow: hidden; background: linear-gradient(160deg, #24303a, #1a1a20); color: #fff; text-decoration: none; }
  .cpanel .wide .cover { aspect-ratio: 16 / 9; }
  .cpanel .cover img { width: 100%; height: 100%; object-fit: cover; display: block; }
  .cpanel .cover:hover img { filter: brightness(1.08); }
  .cpanel .num { position: absolute; left: 0; right: 0; bottom: 0; padding: 26px 10px 8px; background: linear-gradient(transparent, rgba(0,0,0,.78)); font-size: 18px; font-weight: 750; font-variant-numeric: tabular-nums; }
  .cpanel .num small { font-size: 11px; font-weight: 600; opacity: .85; }
  .cpanel .rk { position: absolute; top: 8px; left: 8px; min-width: 24px; height: 24px; padding: 0 7px; border-radius: 999px; display: grid; place-items: center; background: rgba(0,0,0,.66); font-size: 12px; font-weight: 700; }
  .cpanel .vc.best .rk { background: #0f766e; }
  .cpanel .hot { position: absolute; right: 8px; bottom: 10px; padding: 2px 7px; border-radius: 999px; background: #ea580c; font-size: 11px; font-weight: 700; }
  .cpanel .len { position: absolute; right: 8px; top: 40px; padding: 1px 6px; border-radius: 6px; background: rgba(0,0,0,.65); color: #fff; font-size: 11px; font-weight: 600; }
  .cpanel .pk { position: absolute; top: 4px; right: 4px; width: 32px; height: 32px; display: grid; place-items: center; cursor: pointer; }
  .cpanel .pk input { width: 18px; height: 18px; margin: 0; accent-color: #0f766e; cursor: pointer; }
  .cpanel .vc.on .cover { box-shadow: 0 0 0 3px #0f766e; }
  .cpanel .ct { font-size: 12.5px; font-weight: 600; line-height: 1.35; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
  .cpanel .cs { font-size: 11.5px; color: #6b6b80; font-variant-numeric: tabular-nums; }
  .cpanel .tbl { overflow: auto; overscroll-behavior: contain; flex: 1 1 auto; min-height: 80px; outline: none; }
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
  .cpanel .foot { padding: 10px 20px 12px; border-top: 1px solid #eee; display: grid; gap: 6px; }
  .cpanel .acts { display: flex; flex-wrap: wrap; gap: 8px; }
  .cpanel .act { all: unset; cursor: pointer; padding: 8px 12px; border-radius: 999px; font-weight: 700; font-size: 12px; background: #f1f1f5; color: #1c1c28; }
  .cpanel .act.primary { background: linear-gradient(135deg, #0f766e, #0d9488); color: #fff; }
  .cpanel .dls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; } .cpanel .dls:empty { display: none; }
  .cpanel .dls label { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: #6b6b80; }
  .cpanel .dls select, .cpanel .dls input { all: unset; box-sizing: border-box; height: 32px; line-height: 32px; padding: 0 10px; border-radius: 9px; background: #f1f1f5; color: #1c1c28; font-size: 12px; font-weight: 600; } .cpanel .dls input { width: 230px; max-width: 60vw; }
  .cpanel .dl1 { all: unset; position: absolute; top: 40px; right: 6px; width: 28px; height: 28px; border-radius: 50%; display: grid; place-items: center; cursor: pointer; background: rgba(0,0,0,.62); color: #fff; font-size: 15px; line-height: 1; }
  .cpanel .dl1:hover { background: #0f766e; } .cpanel .dl1[disabled] { opacity: .4; cursor: default; }
  .cpanel .act[disabled] { opacity: .55; cursor: default; }
  .cpanel .msg { font-size: 12px; color: #15803d; } .cpanel .msg.err { color: #c42b2b; }
  .cpanel .fine { font-size: 10.5px; color: #8a8a9c; }
  @media (max-width: 560px) { .cpanel td.cap { max-width: 120px; } .cpanel .top, .cpanel .foot { padding-left: 12px; padding-right: 12px; } .cpanel .grid { padding: 12px; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); } }
  button:has(~ .cpanel) { visibility: hidden; }
  @media (prefers-color-scheme: dark) {
    .statsbtn { background: #1c1c24; color: #5eead4; }
    .cpanel { color-scheme: dark; background: #1c1c24; color: #ececf1; box-shadow: 0 18px 48px rgba(0,0,0,.6), 0 0 0 1px rgba(255,255,255,.08); }
    .cpanel .top, .cpanel .foot { border-color: #2a2a35; } .statsbtn:hover { background: #14302e; } .cpanel .chip { background: #2a2a35; color: #d5d5e0; } .cpanel .chip:hover { background: #353542; } .cpanel .chip[aria-pressed="true"] { background: #0d9488; color: #fff; } .cpanel .kpi dt, .cpanel .src, .cpanel .loaded, .cpanel .cs, .cpanel .ttl .h, .cpanel .fine { color: #a3a3b5; } .cpanel .msg { color: #4ade80; } .cpanel .msg.err { color: #f87171; } .cpanel th { background: #20202a; color: #bbb; border-color: #2a2a35; }
    .cpanel td { border-color: #24242e; } .cpanel td.cap a { color: #ececf1; } .cpanel .loaded strong { color: #ececf1; }
    .cpanel select, .cpanel input { background: #14141a; color: #ececf1; border-color: #3a3a48; }
    .cpanel .act, .cpanel .dls select, .cpanel .dls input { background: #2a2a35; color: #ececf1; } .cpanel .dls option { background: #2a2a35; } .cpanel .x:hover { background: #2a2a35; } .cpanel .controls label { color: #ccc; } .cpanel .empty { color: #ccc; }
  }
`;

const SORTS: { key: SortKey; label: string }[] = [
  { key: 'views', label: 'Views' }, { key: 'likes', label: 'Likes' }, { key: 'comments', label: 'Comments' }, { key: 'shares', label: 'Shares' },
  { key: 'saves', label: 'Saves' }, { key: 'engagement', label: 'Engagement' }, { key: 'date', label: 'Date' },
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

/** "47 videos loaded — keep scrolling to load more", and what is still missing. */
export function loadedLine(d: PanelData): string {
  const n = d.items.length;
  if (d.platform === 'youtube') return n ? `${n} videos known from YouTube's official API` : 'No videos known yet';
  const what = d.platform === 'instagram' ? (n === 1 ? 'Reel' : 'Reels') : n === 1 ? 'video' : 'videos';
  return `${n} ${what} loaded — keep scrolling to load more`;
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
  const sorts = el('div', 'seg sorts'); sorts.setAttribute('role', 'group'); sorts.setAttribute('aria-label', 'Sort by');
  const views = el('div', 'seg views'); views.setAttribute('role', 'group'); views.setAttribute('aria-label', 'Show as');
  const minLab = el('label', undefined, 'Min views'); const minIn = el('input'); minIn.type = 'number'; minIn.min = '0'; minIn.step = '1000'; minIn.placeholder = 'any';
  minIn.setAttribute('aria-label', 'Minimum views'); minLab.append(minIn);
  controls.append(sorts, el('span', 'gap'), minLab, views);
  top.append(head, kp, controls, loaded, src);
  const tbl = el('div', 'tbl');
  const foot = el('div', 'foot'); const dls = el('div', 'dls'); const acts = el('div', 'acts'); const msg = el('div', 'msg'); msg.setAttribute('role', 'status');
  const fine = el('div', 'fine');
  foot.append(dls, acts, msg, fine);
  panel.append(top, tbl, foot);
  root.append(panel);

  let data: PanelData | null = null;
  let key: SortKey = 'views'; let order: SortDir = 'desc'; let min = 0;
  let view: 'grid' | 'list' = 'grid';
  /** Every video seen while open: Instagram takes tiles out of the page as you scroll past them. */
  const known = new Map<string, PanelItem>();
  const cards = new Map<string, { li: HTMLLIElement; update: (n: number, med: number | null) => void }>();
  let drawn = '';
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
    // TikTok sometimes answers "Something went wrong" in place of its grid: scrolling can't load more then
    const stuck = d.platform === 'tiktok' && !!deps.live && d.items.length > 0 && !!deps.grid && !deps.grid();
    loaded.append(document.createTextNode(stuck ? ' — TikTok stopped showing videos on this page. Reload the page to load more.' : rest + hint));
    const sum = summaryLine(d.items); if (sum) { const s = el('span', 'sum', sum); s.title = 'Worked out from the videos loaded here (pinned ones left out)'; loaded.prepend(s); }
    const best = bestLine(d.items); if (best) { const s = el('span', 'sum', best); s.title = 'Middle views of each group against this creator’s middle video, from the videos loaded here. Days and hours are in your time zone. A pattern to try, not a promise.'; loaded.append(s); }
    minLab.hidden = false;
  }

  /** Picks a sort; picking the same one again turns the order round. */
  function sortBy(k: SortKey) { if (key === k) order = order === 'desc' ? 'asc' : 'desc'; else { key = k; order = 'desc'; } tbl.scrollTop = 0; renderTable(); }
  const words = (k: SortKey) => (k === 'date' ? ['Newest first', 'Oldest first'] : ['Most first', 'Fewest first'])[order === 'desc' ? 0 : 1]!;
  function renderControls(d: PanelData) {
    const chip = (text: string, on: boolean, title: string, go: () => void) => {
      const b = el('button', 'chip', text); b.type = 'button'; b.setAttribute('aria-pressed', String(on)); b.title = title; b.addEventListener('click', go); return b;
    };
    const focused = (root.activeElement as HTMLElement | null)?.dataset?.key;
    sorts.replaceChildren(...SORTS.filter((s) => (d.platform === 'tiktok' || s.key !== 'saves') && (s.key !== 'shares' || d.platform === 'tiktok' || d.items.some((i) => i.shares != null))).map((s) => {
      const on = s.key === key;
      const b = chip(on ? `${s.label} ${order === 'desc' ? '↓' : '↑'}` : s.label, on, on ? `${words(s.key)}. Press again to turn it round.` : `Sort by ${s.label.toLowerCase()}`, () => sortBy(s.key));
      b.dataset.key = s.key; if (on) b.setAttribute('aria-label', `${s.label}, ${words(s.key).toLowerCase()}`);
      return b;
    }));
    views.replaceChildren(...(['grid', 'list'] as const).map((v) => {
      const b = chip(v === 'grid' ? 'Grid' : 'List', view === v, v === 'grid' ? 'Show covers' : 'Show every number in a table', () => { view = v; tbl.scrollTop = 0; renderTable(); });
      b.dataset.key = v; return b;
    }));
    if (focused) panel.querySelector<HTMLElement>(`.chip[data-key="${focused}"]`)?.focus();
  }

  /** The number a card shows large, in words: "4.2M views", "7.5% engagement", "12 Dec". */
  function big(i: PanelItem): [string, string] {
    if (key === 'engagement') return [percent(engagementRate(i)), 'engagement'];
    if (key === 'date') return [i.published_at ? shortDate(i.published_at) : '—', ''];
    return [shortCount(i[key]), key];
  }
  /** One card, kept and updated in place, so covers don't load again when the order changes. */
  function card(id: string, canPick: boolean) {
    const li = el('li', 'vc'); const a = el('a', 'cover'); a.target = '_blank'; a.rel = 'noopener noreferrer';
    const rk = el('span', 'rk'); const num = el('span', 'num'); const hot = el('span', 'hot'); hot.hidden = true; const len = el('span', 'len');
    const ct = el('div', 'ct'); const cs = el('div', 'cs');
    a.append(rk, num, hot, len); li.append(a, ct, cs);
    let cb: HTMLInputElement | null = null; let src = '';
    if (canPick) {
      const lab = el('label', 'pk'); cb = el('input'); cb.type = 'checkbox'; lab.title = 'Pick to save'; lab.append(cb); li.append(lab);
      if (deps.download && deps.downloads) { const b1 = el('button', 'dl1', '↓'); b1.type = 'button'; b1.title = 'Download this video'; b1.setAttribute('aria-label', 'Download this video'); b1.addEventListener('click', () => void runDownload((say) => deps.download!([id], say))); li.append(b1); }
      cb.addEventListener('change', () => { if (cb!.checked) picked.add(id); else picked.delete(id); li.classList.toggle('on', cb!.checked); renderActs(); });
    }
    const update = (n: number, med: number | null) => {
      const i = known.get(id)!; const platform = data!.platform;
      const label = (i.title || i.caption || noTitle(i, data!.platform)).replace(/\s+/g, ' ').trim();
      const href = safeLink(i.url, platform); if (href) a.href = href;
      a.setAttribute('aria-label', `Open ${label}`);
      const pic = platform === 'youtube' ? (/^[A-Za-z0-9_-]{11}$/.test(id) ? `https://i.ytimg.com/vi/${id}/mqdefault.jpg` : '') : i.thumbnail_url ?? '';
      // The first picture is kept: the sites sign the same picture again with a new address on every answer
      if (pic && !src && /^https:\/\//.test(pic)) {
        src = pic; const img = el('img'); img.alt = ''; img.loading = 'lazy'; img.referrerPolicy = 'no-referrer';
        img.addEventListener('error', () => { img.remove(); }); img.src = pic; a.prepend(img);
      }
      rk.textContent = `${n}${i.pinned ? ' 📌' : ''}`; li.classList.toggle('best', n <= 3);
      const [v, unit] = big(i); num.replaceChildren(document.createTextNode(`${v} `), el('small', undefined, unit));
      const x = med && i.views != null ? i.views / med : 0;
      hot.hidden = x < 2; hot.textContent = `${x >= 10 ? Math.round(x) : x.toFixed(1)}×`; hot.title = 'Views compared with this creator’s middle video loaded here';
      len.textContent = i.seconds ? clock(i.seconds) : ''; len.hidden = !i.seconds;
      ct.textContent = label; ct.title = label;
      const part = (k: StatKey, name: string) => (k !== key && i[k] != null ? `${shortCount(i[k])} ${name}` : '');
      const rate = (k: StatKey, name: string) => (i.views && i[k] != null ? `${name}: ${percent(i[k]! / i.views)} of views` : '');
      cs.title = [rate('likes', 'Likes'), rate('comments', 'Comments'), rate('shares', 'Shares'), rate('saves', 'Saves')].filter(Boolean).join('\n');
      cs.textContent = [part('views', 'views'), part('likes', 'likes'), part('comments', 'comments'), part('shares', 'shares'), part('saves', 'saves'), key !== 'engagement' && engagementRate(i) != null ? `${percent(engagementRate(i))} eng.` : '', key !== 'date' && i.published_at ? shortDate(i.published_at) : ''].filter(Boolean).join(' · ');
      if (cb) { cb.checked = picked.has(id); cb.setAttribute('aria-label', `Pick ${label}`); li.classList.toggle('on', cb.checked); }
    };
    return { li, update };
  }
  function renderGrid(list: PanelItem[]) {
    const canPick = !!deps.send && data!.platform !== 'youtube';
    let ul = tbl.querySelector<HTMLUListElement>('ul.grid');
    if (!ul) { ul = el('ul', data!.platform === 'youtube' ? 'grid wide' : 'grid'); tbl.replaceChildren(ul); }
    const med = median(data!.items.filter((i) => !i.pinned).flatMap((i) => (i.views != null ? [i.views] : [])));
    const lis = list.slice(0, 1000).map((i, n) => {
      let c = cards.get(i.platform_id); if (!c) { c = card(i.platform_id, canPick); cards.set(i.platform_id, c); }
      c.update(n + 1, med); return c.li;
    });
    // Only cards whose place changed are moved
    lis.forEach((li, n) => { if (ul!.children[n] !== li) ul!.insertBefore(li, ul!.children[n] ?? null); });
    while (ul.children.length > lis.length) ul.lastElementChild!.remove();
  }

  function renderTable() {
    if (!data) return;
    const list = shown();
    renderControls(data);
    if (data.items.length && !list.length) { tbl.replaceChildren(el('div', 'empty', `No loaded video has ${min.toLocaleString()} views or more.`)); renderFine(); return; }
    if (data.items.length && view === 'grid') { renderGrid(list); renderFine(); return; }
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
        b.addEventListener('click', () => sortBy(c.key));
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
        const cap = el('td', 'l cap'); const label = (i.title || i.caption || noTitle(i, data!.platform)).replace(/\s+/g, ' ').trim();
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
    renderFine();
  }
  function renderFine() {
    if (!data) return;
    const unknown = data.items.filter((i) => i.views == null).length;
    fine.textContent = `${unknown ? `${unknown} ${unknown === 1 ? 'video has' : 'videos have'} no view count yet (listed last). ` : ''}Unknown numbers show “—”, never 0. Engagement = (likes + comments + shares + saves) ÷ views, calculated by Video Library.${data.platform === 'youtube' ? ' Numbers from the YouTube Data API.' : ''}`;
  }

  let downloading = false;
  /** Runs one download with its progress in the message line. */
  async function runDownload(on: (say: (t: string) => void) => Promise<{ ok: boolean; text: string }>) {
    if (busy) return;
    busy = downloading = true; renderActs(); setMsg('Starting…');
    try { const r = await on((t) => setMsg(t)); setMsg(r.text, r.ok); } catch (e) { setMsg(e instanceof Error ? e.message : String(e), false); }
    busy = downloading = false; renderActs();
  }
  let dlsKey = '';
  /** The download row: quality with the size it makes, the folder, and the buttons. */
  function renderDownloads() {
    const w = deps.downloads; if (!data || !w || !deps.download) return;
    const d = data, sel = d.items.filter((i) => picked.has(i.platform_id)).map((i) => i.platform_id), left = w.paused();
    const sizes = w.sizes(sel.length ? sel : d.items.map((i) => i.platform_id));
    // Redrawn only when something in it changes, so an open list or a half-typed folder stays
    const now = JSON.stringify([sel.length, left, sizes, w.quality(), w.folder(), busy, downloading]);
    if (now === dlsKey || dls.contains((panel.getRootNode() as ShadowRoot).activeElement) && (panel.getRootNode() as ShadowRoot).activeElement?.tagName === 'INPUT') return;
    dlsKey = now; dls.replaceChildren();
    if (downloading) { const b = el('button', 'act primary', 'Stop downloading'); b.type = 'button'; b.addEventListener('click', () => w.stop()); dls.append(b); return; }
    const q = el('label', undefined, 'Quality'), s = el('select'), cur = w.quality() ?? 0;
    const near = sizes.some((x) => x.q === cur) ? cur : cur > 720 ? 720 : cur > 540 ? 540 : 360;
    for (const x of sizes) { const op = el('option', undefined, `${x.name}${x.real && x.real !== x.name ? ` (${x.real})` : ''}${x.bytes ? ` · ${mb(x.bytes)}` : ''}`); op.value = String(x.q); op.selected = x.q === near; s.append(op); }
    s.title = sel.length ? 'Sizes are for the videos you ticked' : 'Sizes are for the videos loaded so far';
    s.addEventListener('change', () => { w.setQuality(Number(s.value) || null); s.blur(); }); q.append(s);
    const f = el('label', undefined, 'Folder in Downloads'), inp = el('input'); inp.type = 'text'; inp.value = w.folder(); inp.spellcheck = false; inp.title = 'Kept for this creator. Use / for a folder inside a folder.';
    inp.addEventListener('change', () => { w.setFolder(inp.value); inp.value = w.folder(); }); f.append(inp);
    const b = (text: string, on: (say: (t: string) => void) => Promise<{ ok: boolean; text: string }>, off = false) => { const x = el('button', 'act', text); x.type = 'button'; x.disabled = off || busy; x.addEventListener('click', () => { if (inp.value !== w.folder()) w.setFolder(inp.value); void runDownload(on); }); return x; };
    dls.append(q, f, b(`Download selected${sel.length ? ` (${sel.length})` : ''}`, (say) => deps.download!(sel, say), !sel.length),
      b(d.stats?.video_count ? `Download all (${shortCount(d.stats.video_count)})` : 'Download all', (say) => w.all(false, say)), ...(left ? [b(`Continue (${left} done)`, (say) => w.all(true, say))] : []));
  }
  const mb = (n: number) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1000))} KB` : n < 1e9 ? `${Math.round(n / 1e6)} MB` : `${(n / 1e9).toFixed(1)} GB`);

  function renderActs() {
    if (!data) return;
    renderDownloads();
    acts.replaceChildren();
    const btn = (text: string, primary: boolean, on: () => Promise<{ ok: boolean; text: string }>, disabled = false) => {
      const b = el('button', primary ? 'act primary' : 'act', text); b.type = 'button'; b.disabled = disabled || busy;
      b.addEventListener('click', async () => {
        if (busy) return;
        busy = true; renderActs(); setMsg('Working…');
        try { const r = await on(); setMsg(r.text, r.ok); } catch (e) { setMsg(e instanceof Error ? e.message : String(e), false); }
        busy = false; renderActs();
        // YouTube numbers arrive through the library a little later
        if (!deps.live) { void refresh(); window.setTimeout(() => { if (panel.isConnected) void refresh(); }, 5000); }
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
    if (data.items.length) {
      const csv = el('button', 'act', 'Export CSV'); csv.type = 'button'; csv.title = 'Download the videos listed here as a spreadsheet';
      csv.addEventListener('click', () => {
        const a = el('a'); a.href = URL.createObjectURL(new Blob(['\ufeff', panelCsv(shown())], { type: 'text/csv;charset=utf-8' }));
        a.download = `${data!.platform}-${data!.handle.replace(/[^\w.-]/g, '')}-videos.csv`; a.click(); window.setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      });
      acts.append(csv);
    }
    const open = el('button', 'act', 'Open Competitors'); open.type = 'button'; open.addEventListener('click', () => deps.openCompetitors());
    acts.append(open);
  }

  async function refresh() {
    try {
      const d = await deps.load();
      if (!panel.isConnected) return;
      // Another creator's profile opened in the same tab: start again
      if (data && (data.handle !== d.handle || data.platform !== d.platform)) { known.clear(); cards.clear(); picked.clear(); tbl.replaceChildren(); }
      for (const i of d.items) known.set(i.platform_id, keep(known.get(i.platform_id), i));
      data = { ...d, items: [...known.values()] };
      place();
      // Nothing new since the last look: leave the page alone
      const now = JSON.stringify([!deps.grid?.(), d.stats, d.feedSeen, d.reelsTab, d.tracked, d.note, data.items.map((i) => [i.platform_id, i.views, i.likes, i.comments, i.shares, i.saves, !!i.thumbnail_url, !!i.caption])]);
      if (now === drawn) return;
      drawn = now;
      renderTop(data); renderTable(); if (!busy) renderActs();
    } catch (e) { if (!data) { tbl.replaceChildren(el('div', 'empty', `Couldn't read this profile: ${e instanceof Error ? e.message : String(e)}`)); } }
  }

  /** Covers the site's own grid column (the site's menu stays usable beside it); the whole window when that is narrow. */
  function place() {
    const r = deps.grid?.()?.getBoundingClientRect();
    const left = r && r.width >= 560 ? Math.max(0, Math.round(r.left) - 20) : 0;
    const right = r && r.width >= 560 ? Math.max(0, Math.round(innerWidth - r.right) - 20) : 0;
    panel.style.left = `${left}px`; panel.style.right = `${right}px`;
  }
  /** At the end of the sorted grid your own scrolling goes on to the page under it, which then loads more. */
  const atEnd = () => tbl.scrollTop + tbl.clientHeight >= tbl.scrollHeight - 4;
  const pass = (by: number) => { if (by > 0 && deps.live && atEnd()) scrollerOf(deps.grid?.() ?? null).scrollBy(0, by); };
  tbl.addEventListener('wheel', (e) => pass(e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY), { passive: true });
  let touchY = 0;
  tbl.addEventListener('touchstart', (e) => { touchY = e.touches[0]?.clientY ?? 0; }, { passive: true });
  tbl.addEventListener('touchmove', (e) => { const y = e.touches[0]?.clientY ?? touchY; pass(touchY - y); touchY = y; }, { passive: true });
  addEventListener('resize', place);
  minIn.addEventListener('input', () => { const v = Number(minIn.value); min = Number.isFinite(v) && v > 0 ? v : 0; renderTable(); });
  const close = () => { clearInterval(timer); removeEventListener('resize', place); panel.remove(); };
  x.addEventListener('click', close);
  panel.addEventListener('keydown', (e) => {
    // The site's own shortcuts (TikTok: arrows, M, L) must not act on keys meant for this panel
    e.stopPropagation();
    if (e.key === 'Escape') close();
    else if (e.key === 'PageDown' || e.key === 'End' || (e.key === ' ' && e.target === tbl)) pass(innerHeight);
  });
  const timer = deps.live ? window.setInterval(() => { if (!panel.isConnected) close(); else if (!document.hidden) void refresh(); }, 1000) : undefined;
  tbl.tabIndex = 0; tbl.setAttribute('aria-label', 'Videos');
  panel.tabIndex = -1;
  void refresh().then(() => panel.focus());
  return { close, refresh, panel };
}

/** A video read again: a known number, caption or picture is never lost to an unknown one. */
function keep(a: PanelItem | undefined, b: PanelItem): PanelItem {
  if (!a) return b;
  return { ...a, ...b, caption: b.caption ?? a.caption, published_at: b.published_at ?? a.published_at, thumbnail_url: b.thumbnail_url ?? a.thumbnail_url,
    views: b.views ?? a.views, likes: b.likes ?? a.likes, comments: b.comments ?? a.comments, shares: b.shares ?? a.shares, saves: b.saves ?? a.saves, pinned: a.pinned || b.pinned, seconds: b.seconds ?? a.seconds };
}

/** Instagram's own list has no captions: the kind and date say more than "Untitled". */
const noTitle = (i: PanelItem, platform: PanelData['platform']) => `${i.pinned ? 'Pinned ' : ''}${platform === 'instagram' ? 'Reel' : 'video'}${i.published_at ? ` from ${shortDate(i.published_at)}` : ''}`.replace(/^./, (c) => c.toUpperCase());
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** The middle view count, once enough videos are known for it to mean something. */
export function median(values: number[]): number | null {
  if (values.length < 8) return null;
  const v = [...values].sort((a, b) => a - b); const m = v.length >> 1;
  return v.length % 2 ? v[m]! : (v[m - 1]! + v[m]!) / 2;
}

/** "Typical video 45K views · 6.2% engagement · 4.1 posts a week", from the loaded videos; '' when there are too few. */
export function summaryLine(items: PanelItem[], now = Date.now()): string {
  const list = items.filter((i) => !i.pinned);
  const views = median(list.flatMap((i) => (i.views != null ? [i.views] : [])));
  const eng = median(list.flatMap((i) => { const e = engagementRate(i); return e != null ? [e] : []; }));
  const times = list.flatMap((i) => (i.published_at ? [Date.parse(i.published_at)] : [])).filter(Number.isFinite);
  const days = times.length >= 8 ? Math.max(1, (now - Math.min(...times)) / 86400_000) : 0;
  return [views != null ? `Typical video ${shortCount(views)} views` : '', eng != null ? `${percent(eng)} engagement` : '', !days ? '' : `${(times.length / days).toFixed(1)} posts a day${days < 7 ? '' : ` (${(times.length / (days / 7)).toFixed(1)} a week)`}`].filter(Boolean).join(' · ');
}

const DAYS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
const PARTS = ['at night (12–6 am)', 'in the morning (6 am–12)', 'in the afternoon (12–6 pm)', 'in the evening (6 pm–12)'];
/**
 * "Works best: Tuesdays 1.8× · in the evening 1.6× · #airfryer 2.4×": the day, part of the day and hashtag whose middle
 * video beats the creator's own middle video by 20 % or more. Only groups of 3 or more videos count; '' when none does.
 */
export function bestLine(items: PanelItem[]): string {
  const list = items.filter((i) => !i.pinned && i.views != null);
  const all = median(list.map((i) => i.views!));
  if (!all) return '';
  const top = (groupsOf: (i: PanelItem) => string[]) => {
    const groups = new Map<string, number[]>();
    for (const i of list) for (const g of new Set(groupsOf(i))) groups.set(g, [...(groups.get(g) ?? []), i.views!]);
    let best: [string, number] | null = null;
    for (const [g, v] of groups) {
      if (v.length < 3 || v.length > list.length * 0.8) continue; // too few to mean anything, or nearly every video
      v.sort((a, b) => a - b); const x = (v[(v.length - 1) >> 1]! + v[v.length >> 1]!) / 2 / all;
      if (x >= 1.2 && (!best || x > best[1])) best = [g, x];
    }
    return best ? `${best[0]} ${best[1].toFixed(1)}×` : '';
  };
  const at = (i: PanelItem) => { const d = i.published_at ? new Date(i.published_at) : null; return d && Number.isFinite(d.getTime()) ? d : null; };
  const found = [top((i) => { const d = at(i); return d ? [DAYS[d.getDay()]!] : []; }), top((i) => { const d = at(i); return d ? [PARTS[Math.floor(d.getHours() / 6)]!] : []; }),
    top((i) => (i.caption ?? '').toLowerCase().match(/#[\p{L}\p{N}_]{2,40}/gu) ?? [])].filter(Boolean);
  return found.length ? `Works best: ${found.join(' · ')}` : '';
}

/** The listed videos as CSV. A caption that a spreadsheet would run as a formula is kept as text. */
export function panelCsv(items: PanelItem[]): string {
  const cell = (v: unknown) => { let t = v == null ? '' : String(v); if (typeof v === 'string' && /^[=+\-@\t\r]/.test(t)) t = `'${t}`; return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const rows = items.map((i) => { const e = engagementRate(i); return [i.title ?? i.caption, i.url, i.published_at?.slice(0, 10), i.seconds, i.views, i.likes, i.comments, i.shares, i.saves, e == null ? null : Number((e * 100).toFixed(2))]; });
  return [['Caption', 'Link', 'Published', 'Seconds', 'Views', 'Likes', 'Comments', 'Shares', 'Saves', 'Engagement %'], ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
}

/** What scrolls the site's grid: the nearest scrolling box around it, else the page. */
export function scrollerOf(grid: Element | null): Element {
  for (let e = grid?.parentElement ?? null; e && e !== document.body && e !== document.documentElement; e = e.parentElement) {
    if (e.scrollHeight > e.clientHeight + 50 && /auto|scroll|overlay/.test(getComputedStyle(e).overflowY)) return e;
  }
  return document.scrollingElement ?? document.documentElement;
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
