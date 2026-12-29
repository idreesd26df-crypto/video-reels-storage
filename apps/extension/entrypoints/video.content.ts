import { embeddedVideoData, parseInstagramFeed, parseTikTokItemList, readPage, pickReader, youtubeLiveTitle, youtubeId, youtubeCaptionTrack, json3Url, parseJson3, orFallback, readPageProducts, readTikTokProducts, tiktokProductId, type ProductRead,
  instagramProfileName, mergeFeedItems, readInstagramCreator, readInstagramTiles, readTikTokCreator, readTikTokTiles, readCreatorProfile, tiktokProfileName, type CreatorProfile, type CreatorStats, type FeedItem } from '@vl/core';
import { fillRead, videoFrame, type CoverSource } from '../lib/cover';
import { FEED_READY, FEED_SOURCE, FeedStore } from '../lib/feed-hook';
import { videoOnScreen, type ScrollKind } from '../lib/auto-scroll';
import { saveBlob } from '../lib/download';
import { NO_DOWNLOADS } from '../lib/phone';
import type { PageJob } from '../lib/jobs';
import { createPageTools, PAUSED_KEY, TOOLS_CSS, TOOLS_KEY, type Paused } from '../lib/page-tools';
import { CREATOR_CSS, openCreatorPanel, type PanelData, type SendKind } from '../lib/creator-panel';
import type { AccountStatus, CreatorInfo, CreatorSendOutcome, Folder, KnownVideo, Prefs, ProductOutcome, ProductsOutcome, ProductsSaveRequest, SaveOutcome, Tag, TrackOutcome } from '../lib/messages';
import { BAG_ICON, openPickPanel, openProductPanel, PRODUCT_CSS, productButtonLabel, productResultText, productsButtonLabel } from '../lib/product-page';
import { openQuickPanel, PANEL_CSS } from '../lib/page-panel';
import { profilePage, trackLabel } from '../lib/profile-page';
import { knownLabel, outcomeText } from '../lib/menus';
import { avoidSidePanel, CORNER_STACK, playerPlacement, shortTitle, sidePanels } from '../lib/placement';
import { ACCOUNT_KEY, accountIdOf as accountId } from '../lib/page-account';
import { askExtension, claimPage, contextAlive, HOST_ID, NO_ANSWER, OWNER_ATTR, ownsPage, removeStaleButtons, saveOutcomeFrom, UPDATED } from '../lib/runtime';

const ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 21l-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>';
const CHECK = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
const CLOCK = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
/** Longest the button waits for the extension's answer (the background has its own limits; this is the last guard). */
const ANSWER_MS = 30000;
const RADAR = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M19.07 4.93A10 10 0 1 1 12 2"/><path d="M16.24 7.76A6 6 0 1 1 12 6"/><circle cx="12" cy="12" r="2"/><path d="m13.4 10.6 6-6"/></svg>';
const CHART = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M3 3v18h18"/><path d="M8 17V11M13 17V7M18 17v-4"/></svg>';
const ALERT = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16.5v.5"/></svg>';

export default defineContentScript({
  matches: ['https://www.youtube.com/*', 'https://m.youtube.com/*', 'https://www.tiktok.com/*', 'https://www.instagram.com/*'],
  runAt: 'document_idle',
  main(ctx) {
    // This copy of the script owns the page button from now on. Buttons left by older copies (an orphaned one after the
    // extension was reloaded, or an older version that keeps adding its own) are removed, now and whenever they reappear.
    const token = Math.random().toString(36).slice(2);
    const docEl = document.documentElement;
    claimPage(docEl, token);
    removeStaleButtons(docEl, token);
    const host = document.createElement('div');
    host.id = HOST_ID;
    host.setAttribute(OWNER_ATTR, token);
    host.dataset.vlVersion = chrome.runtime.getManifest().version;
    const stale = new MutationObserver(() => {
      if (ownsPage(docEl, token)) removeStaleButtons(docEl, token);
      else { stale.disconnect(); host.remove(); } // a newer copy took over
    });
    stale.observe(docEl, { childList: true });
    /** Always settles: an answer, a timeout, or "orphaned" once the extension was reloaded. */
    const alive = () => contextAlive(() => chrome.runtime);
    const ask = <T = unknown>(msg: unknown, ms: number) => askExtension<T>((m) => chrome.runtime.sendMessage(m) as Promise<T>, msg, ms, alive);
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <style>
        :host { all: initial; }
        /* The buttons set their own display, which would beat the hidden attribute: hidden must always hide (0.9.0 fix) */
        [hidden] { display: none !important; }
        button { all: initial; box-sizing: border-box; position: fixed; z-index: 2147483647;
          top: var(--vl-top, auto); left: var(--vl-left, auto); right: var(--vl-right, 20px); bottom: var(--vl-bottom, 96px);
          display: inline-flex; align-items: center; gap: 8px; height: 40px; padding: 0 16px 0 12px; max-width: min(320px, calc(100vw - 40px));
          font: 600 13px/1 ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; letter-spacing: .01em;
          color: #fff; background: linear-gradient(135deg, #5b4cf0, #9a4cf0); border-radius: 999px; cursor: pointer;
          box-shadow: 0 6px 20px rgba(60, 40, 200, .35), 0 1px 2px rgba(0,0,0,.2), inset 0 0 0 1px rgba(255,255,255,.15);
          transition: transform .12s ease, box-shadow .12s ease, background .2s; }
        button:hover { transform: translateY(-1px); box-shadow: 0 10px 28px rgba(60, 40, 200, .45), inset 0 0 0 1px rgba(255,255,255,.2); }
        button:active { transform: translateY(0); }
        button:focus-visible { outline: 3px solid #b7afff; outline-offset: 3px; }
        button[data-state="busy"] { cursor: progress; }
        button[data-state="ok"] { background: linear-gradient(135deg, #15803d, #22a35a); box-shadow: 0 6px 20px rgba(21,128,61,.35); }
        button[data-state="err"] { background: linear-gradient(135deg, #c42b2b, #e04848); box-shadow: 0 6px 20px rgba(196,43,43,.35); }
        button[data-state="wait"] { background: linear-gradient(135deg, #b45309, #d97706); box-shadow: 0 6px 20px rgba(180,83,9,.35); }
        button[data-state="updated"] { background: #1f2937; box-shadow: 0 6px 20px rgba(0,0,0,.3); }
        button[data-state="known"] { background: #fff; color: #15803d; box-shadow: 0 6px 20px rgba(0,0,0,.18), inset 0 0 0 1.5px #22a35a; }
        .label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        kbd { font: 500 11px/1 ui-monospace, monospace; padding: 3px 5px; border-radius: 5px; background: rgba(255,255,255,.18); }
        @media (hover: none) { kbd { display: none; } }
        .spin { width: 14px; height: 14px; border: 2px solid rgba(255,255,255,.9); border-right-color: transparent; border-radius: 50%; animation: s .7s linear infinite; }
        @keyframes s { to { transform: rotate(360deg); } }
        button[data-mode="track"] { background: linear-gradient(135deg, #0f766e, #0d9488); box-shadow: 0 6px 20px rgba(13,148,136,.35); }
        button[data-mode="track"][data-state="known"] { background: #fff; color: #0f766e; box-shadow: 0 6px 20px rgba(0,0,0,.18), inset 0 0 0 1.5px #0d9488; }
        @media (prefers-reduced-motion: reduce) { button { transition: none; } .spin { animation: none; } }
        ${PANEL_CSS}
        ${PRODUCT_CSS}
        ${CREATOR_CSS}
        ${TOOLS_CSS}
        /* On YouTube watch pages the buttons sit on the player (see place()); elsewhere bottom right as before */
        .tagbtn { top: var(--vl-tag-top, auto); left: var(--vl-left, auto); right: var(--vl-right, 20px); bottom: var(--vl-tag-bottom, 144px); }
        .panel { top: var(--vl-panel-top, auto); left: var(--vl-left, auto); right: var(--vl-right, 20px); bottom: var(--vl-panel-bottom, 144px);
          max-height: var(--vl-panel-max, calc(100vh - 200px)); }
        button[data-mode="product"] { background: linear-gradient(135deg, #c2410c, #ea580c); box-shadow: 0 6px 20px rgba(234,88,12,.35); }
      </style>
      <button type="button" aria-label="Save this video to your library" title="Save to your library (Alt+Shift+S)"></button>
      <button type="button" class="tagbtn" hidden aria-label="Add tags, a note or a folder to this video">＋ Tag &amp; note</button>
      <button type="button" class="prodbtn" hidden></button>
      <button type="button" class="statsbtn" hidden aria-label="Creator stats and sort the videos this page loaded"></button>`;
    const btn = root.querySelector('button')!;
    const tagBtn = root.querySelector<HTMLButtonElement>('.tagbtn')!;
    const prodBtn = root.querySelector<HTMLButtonElement>('.prodbtn')!;
    const statsBtn = root.querySelector<HTMLButtonElement>('.statsbtn')!;
    statsBtn.innerHTML = `${CHART}<span>Creator stats &amp; sort</span>`;
    // 0.9.0: the video lists TikTok or Instagram fetched for this page (read by the page-world script, passed by message)
    const feed = /(^|\.)tiktok\.com$/.test(location.hostname) ? new FeedStore('tiktok') : /(^|\.)instagram\.com$/.test(location.hostname) ? new FeedStore('instagram') : null;
    /** The video in the address, with what the page's head didn't say filled from the lists it loaded. */
    const readHere = () => { const r = readPage(document, new URL(location.href)); return r && fillRead(r, feed?.byId(r.platform_id), document); };
    /** Its cover: the picture link, and a still of the playing video in case that link can't be copied. */
    const coverHere = (r = readHere()): CoverSource | null => (r && r.platform !== 'youtube' ? { url: r.thumbnail_url, frame: videoFrame(document) } : null);
    /** The video a save was started for: its result must not show on another video you moved to meanwhile. */
    let savingFor = '';
    /** Saved videos whose missing cover was already looked for in this tab. */
    const covered = new Set<string>();
    /** save: on a video page. track: on a creator's profile page. product: on a TikTok product page. feed: TikTok's For You and Following. */
    let mode: 'save' | 'track' | 'product' | 'feed' = 'save';
    /** 0.10.0: the video being watched, for Download. In a feed the address names no video, but TikTok's player does. */
    let lookedIn = '';
    function itemHere(): FeedItem | null {
      if (!feed) return null;
      const player = videoOnScreen(document)?.closest('[id^="xgwrapper-"]')?.id.match(/(\d{8,25})$/)?.[1];
      const id = player ?? readPage(document, new URL(location.href))?.platform_id;
      if (!id) return null;
      if (!feed.byId(id)?.files && lookedIn !== location.href) {
        // The video the page was opened with is written into the page itself, not in a list
        lookedIn = location.href;
        const tt = /(^|\.)tiktok\.com$/.test(location.hostname), platform = tt ? 'tiktok' : 'instagram';
        for (const d of embeddedVideoData(document, platform)) feed.accept({ source: FEED_SOURCE, platform, items: tt ? parseTikTokItemList(d) : parseInstagramFeed(d) }, null);
      }
      const item = feed.byId(id);
      const read = player && !location.pathname.includes(id) ? null : readHere();
      if (!item && !read?.thumbnail_url) return null;
      return { platform: feed.platform, platform_id: id, url: location.href, views: null, likes: null, comments: null, shares: null, saves: null, from: 'feed',
        ...(read?.author_handle ? { handle: read.author_handle } : {}), ...(read?.caption ? { caption: read.caption } : {}), ...item, thumbnail_url: item?.thumbnail_url ?? read?.thumbnail_url };
    }
    const isShorts = () => /(^|\.)youtube\.com$/.test(location.hostname) && /^\/shorts\//.test(location.pathname);
    /** TikTok's own feeds, whose address stays the same from video to video. */
    const isFeed = () => /(^|\.)tiktok\.com$/.test(location.hostname) && /^\/(?:[a-z]{2}(?:-[A-Za-z]{2,4})?\/?)?(?:foryou|following|friends)?\/?$/.test(location.pathname);
    /** Pages that go on to a next video: a TikTok video does, a single Instagram Reel doesn't (its Reels feed does). */
    const hasNext = () => (feed?.platform === 'instagram' ? /^\/reels\//.test(location.pathname) : !!feed && !!pickReader(new URL(location.href)));
    const scrollKind = (): ScrollKind | null => (orphaned ? null : mode === 'feed' || isShorts() || (mode === 'save' && hasNext()) ? 'feed' : mode === 'track' && feed && creatorHere() ? 'grid' : null);
    const HAD_KEY = 'vl-downloaded'; let hadLine: Promise<unknown> = Promise.resolve();
    const tools = createPageTools({
      root, item: itemHere, scrollKind,
      grid: () => document.querySelector('[data-e2e="user-post-item"], main a[href*="/reel/"], main a[href*="/p/"]'),
      loadJoiner: async () => { await ask({ type: 'load-joiner' }, 10000); },
      load: async () => (await chrome.storage.local.get(TOOLS_KEY))[TOOLS_KEY],
      save: (v) => { try { void chrome.storage.local.set({ [TOOLS_KEY]: v }); } catch { /* cut off: kept for this tab only */ } },
      saveFile: async (blob, name) => {
        const url = URL.createObjectURL(blob);
        const r = await ask<{ ok: boolean; data?: unknown; error?: string }>({ type: 'save-file', url, name }, 125000);
        window.setTimeout(() => URL.revokeObjectURL(url), 60000);
        if (r.kind === 'answer' && r.value?.ok && typeof r.value.data === 'number') return;
        if (r.kind === 'answer' && r.value?.error === 'Canceled') throw new Error('Canceled');
        // A phone browser without downloads for extensions: the page saves it, with the folder in the name
        if (r.kind === 'answer' && r.value?.error === NO_DOWNLOADS) return saveBlob(document, blob, name.split('/').slice(-2).join(' - '));
        // One of many: Chrome quietly drops a page's own downloads after ten, so this one counts as failed
        if (name.includes('/')) throw new Error(r.kind === 'answer' ? r.value?.error ?? 'Chrome could not save the file' : 'The extension did not answer. Reload the page.');
        saveBlob(document, blob, name); // the extension couldn't: the page's own way
      },
      creator: () => { const c = feed && !orphaned && mode === 'track' ? creatorHere() : null; return c && c.platform !== 'youtube' ? { platform: c.platform, handle: c.handle, total: null } : null; },
      videos: (h) => feed!.forHandle(h).filter((i) => i.files?.length),
      toGrid: () => { const c = creatorHere(); if (c?.platform === 'instagram' && location.pathname.replace(/\/$/, '').toLowerCase() !== `/${c.handle}`) document.querySelector<HTMLElement>(`main a[href="/${c.handle}/" i]`)?.click(); },
      openCompetitors: () => { void ask({ type: 'open-web', path: '#/accounts' }, 5000); },
      paused: {
        load: async () => { const v: unknown = (await chrome.storage.local.get(PAUSED_KEY))[PAUSED_KEY]; return v && typeof v === 'object' ? (v as Record<string, Paused>) : {}; },
        // In line with the history, so no two writes cross; the 30 newest creators are kept
        save: (who, p) => { const copy = p && structuredClone(p); hadLine = hadLine.then(async () => {
          const v = ((await chrome.storage.local.get(PAUSED_KEY))[PAUSED_KEY] ?? {}) as Record<string, Paused>;
          delete v[who]; if (copy) v[who] = copy;
          await chrome.storage.local.set({ [PAUSED_KEY]: Object.fromEntries(Object.entries(v).sort((a, b) => b[1].at - a[1].at).slice(0, 30)) });
        }).catch(() => undefined); },
      },
      history: {
        load: async () => { const v: unknown = (await chrome.storage.local.get(HAD_KEY))[HAD_KEY]; return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []; },
        // One after the other, so files that finish together are all remembered
        add: (id) => { hadLine = hadLine.then(async () => { const v: unknown = (await chrome.storage.local.get(HAD_KEY))[HAD_KEY]; const list = Array.isArray(v) ? v.filter((x) => x !== id) : []; await chrome.storage.local.set({ [HAD_KEY]: [...list, id].slice(-10000) }); }).catch(() => undefined); },
      },
    });
    /** Above whatever other buttons show now: Save, then Tag & note or Creator stats, then Products. */
    function syncTools() {
      const kind = scrollKind();
      btn.hidden = mode === 'feed';
      tools.layout({ download: !!feed && !orphaned && (mode === 'feed' || mode === 'save' || (mode === 'track' && creatorHere() !== null)), scroll: kind !== null,
        bottom: mode === 'feed' ? 96 : 144 + (tagBtn.hidden ? 0 : 40) + (statsBtn.hidden ? 0 : 48) + (prodBtn.hidden ? 0 : 48) });
    }
    /** TikTok Shop products the page shows right now (read from the page only; nothing is fetched). */
    let products: ProductRead[] = [];
    let navAt = Date.now();
    /** The video on this page once it's in the library (saved now or before), for the tag panel. */
    let inLibrary: { video_id: string; library_id: string } | null = null;
    /** The creator profile on this page and whether it's tracked. */
    let profile: { url: string; status: AccountStatus | null } | null = null;
    let prefs: Prefs = { badge: 'both', quickPanel: true, trackButton: true };
    /** Set once the extension was reloaded or updated: the button then only offers to reload the page. */
    let orphaned = false;
    /** The video on this page if it's already in the library (looked up on each new video). */
    let known: KnownVideo | null = null;
    let knownFor = '';
    /** The title of the video being watched (YouTube watch pages), read from the page's own heading, never the Up next list. */
    const watchedTitle = () => { try { return youtubeLiveTitle(document, new URL(location.href)); } catch { return undefined; } };
    let labelFor = '';
    const setLabel = (icon: string, text: string, title?: string) => {
      btn.innerHTML = `${icon}<span class="label"></span>`;
      btn.querySelector('.label')!.textContent = text;
      btn.title = title ?? text;
    };
    const idle = () => {
      if (orphaned) return;
      if (mode === 'track') return idleTrack();
      if (mode === 'product') {
        btn.dataset.mode = 'product'; delete btn.dataset.state;
        setLabel(BAG_ICON, products.length ? productButtonLabel(products) : 'Save product', 'Save this product to Products in your library');
        return;
      }
      const title = watchedTitle();
      labelFor = title ?? '';
      if (known) {
        btn.dataset.state = 'known';
        const where = known.libraryName ? ` · ${known.libraryName}` : '';
        setLabel(CHECK, `${knownLabel(known)}${where}`, `${title ? `“${title}”: ` : ''}${knownLabel(known)}${known.libraryName ? ` in ${known.libraryName}` : ''} · click to open it`);
        return;
      }
      delete btn.dataset.state;
      btn.innerHTML = `${ICON}<span class="label"></span><kbd>Alt⇧S</kbd>`;
      btn.querySelector('.label')!.textContent = title ? `Save “${shortTitle(title)}”` : 'Save';
      btn.title = title ? `Save “${title}” to your library (Alt+Shift+S)` : 'Save to your library (Alt+Shift+S)';
    };
    /**
     * YouTube watch pages: the buttons sit on the player, top left (never over the Up next list on the right), and
     * move to the bottom left once the player is scrolled away. Other pages keep the bottom right corner.
     */
    const VARS = ['--vl-top', '--vl-left', '--vl-right', '--vl-bottom', '--vl-tag-top', '--vl-tag-bottom', '--vl-panel-top', '--vl-panel-bottom', '--vl-panel-max'];
    let placedAt = '';
    /** Where the buttons sit on a YouTube watch page (null elsewhere): the Products button goes under them, on the player. */
    let placed: { top: number } | { bottom: number } | null = null;
    function place() {
      const here = new URL(location.href);
      const watch = /(^|\.)youtube\.com$/.test(here.hostname) && here.pathname === '/watch' && mode === 'save';
      if (!watch) {
        placed = null;
        // 0.9.1: bottom right, unless a side panel (TikTok's comments / creator videos) is open there: then beside it
        const vp = { width: window.innerWidth, height: window.innerHeight };
        const widest = Math.max(0, ...[btn, tagBtn, prodBtn, statsBtn, tools.el].filter((b) => !b.hidden).map((b) => b.getBoundingClientRect().width));
        const stack = { ...CORNER_STACK, height: CORNER_STACK.height + 44, width: Math.min(CORNER_STACK.width, Math.max(160, Math.ceil(widest) || CORNER_STACK.width)) };
        const away = avoidSidePanel(sidePanels(document, vp, host, stack), vp, stack);
        const side: Record<string, string> = !away ? {} : 'right' in away ? { '--vl-right': `${away.right}px` } : { '--vl-left': `${away.left}px`, '--vl-right': 'auto' };
        const key = JSON.stringify(side);
        if (key !== placedAt) {
          VARS.forEach((v) => host.style.removeProperty(v));
          for (const [k, v] of Object.entries(side)) host.style.setProperty(k, v);
          placedAt = key; syncProdBtn();
        }
        return;
      }
      const el = document.getElementById('movie_player') ?? document.querySelector('ytd-watch-flexy #player');
      const r = el?.getBoundingClientRect();
      const p = playerPlacement(r ? { top: r.top, left: r.left, right: r.right, bottom: r.bottom, width: r.width, height: r.height } : null, { width: window.innerWidth, height: window.innerHeight });
      const vars: Record<string, string> = 'top' in p
        ? { '--vl-top': `${p.top}px`, '--vl-left': `${p.left}px`, '--vl-right': 'auto', '--vl-bottom': 'auto', '--vl-tag-top': `${p.top + 48}px`, '--vl-tag-bottom': 'auto',
            '--vl-panel-top': `${p.top + 88}px`, '--vl-panel-bottom': 'auto', '--vl-panel-max': `calc(100vh - ${p.top + 108}px)` }
        : { '--vl-top': 'auto', '--vl-left': `${p.left}px`, '--vl-right': 'auto', '--vl-bottom': `${p.bottom}px`, '--vl-tag-top': 'auto', '--vl-tag-bottom': `${p.bottom + 48}px`,
            '--vl-panel-top': 'auto', '--vl-panel-bottom': `${p.bottom + 88}px`, '--vl-panel-max': 'calc(100vh - 200px)' };
      placed = 'top' in p ? { top: p.top } : { bottom: p.bottom };
      const key = JSON.stringify(vars);
      if (key === placedAt) return;
      placedAt = key;
      for (const [k, v] of Object.entries(vars)) host.style.setProperty(k, v);
      syncProdBtn();
    }
    let placeFrame = 0;
    const placeSoon = () => { if (!placeFrame) placeFrame = requestAnimationFrame(() => { placeFrame = 0; if (host.isConnected) place(); }); };
    function idleTrack() {
      btn.dataset.mode = 'track';
      const p = profilePage(location.href);
      if (profile?.status?.tracked) { btn.dataset.state = 'known'; setLabel(CHECK, 'Tracked in Competitors', 'Tracked in Competitors · click to open the Competitors page'); return; }
      delete btn.dataset.state;
      setLabel(RADAR, p ? trackLabel(p) : 'Track this creator', 'Track this creator for outlier alerts (Alt+Shift+T)');
    }
    /** The "+ Tag & note" button shows once the video is in the library (and only if not turned off in Settings). */
    const syncTagBtn = () => {
      tagBtn.hidden = !(mode === 'save' && inLibrary && prefs.quickPanel && !orphaned && btn.dataset.state !== 'busy' && btn.dataset.state !== 'err');
      syncProdBtn();
      syncStatsBtn();
    };
    /** On a creator's profile: only the Track pill and, above it, "Creator stats & sort" (nothing else, so nothing is cut off). */
    function syncStatsBtn() {
      statsBtn.hidden = !(mode === 'track' && !orphaned);
      if (mode === 'track') { tagBtn.hidden = true; prodBtn.hidden = true; }
      if (statsBtn.hidden) root.querySelector('.cpanel')?.remove();
    }
    /** The creator profile open now, if any: platform and handle. */
    function creatorHere(): { platform: 'tiktok' | 'instagram' | 'youtube'; handle: string } | null {
      const url = new URL(location.href);
      const t = tiktokProfileName(url); if (t) return { platform: 'tiktok', handle: t };
      const i = instagramProfileName(url); if (i) return { platform: 'instagram', handle: i };
      const p = profilePage(location.href);
      return p?.platform === 'youtube' ? { platform: 'youtube', handle: p.handle } : null;
    }
    /** What this page shows about its creator: totals and the videos loaded so far (tiles joined with the page's own lists). */
    function readCreatorPage(): { stats: CreatorStats | null; items: FeedItem[]; feedSeen: boolean; reelsTab: boolean } | null {
      const c = creatorHere();
      if (!c || c.platform === 'youtube') return null;
      const url = new URL(location.href);
      const stats = c.platform === 'tiktok' ? readTikTokCreator(document, url) : readInstagramCreator(document, url);
      const tiles = c.platform === 'tiktok' ? readTikTokTiles(document, c.handle) : readInstagramTiles(document, c.handle);
      const items = mergeFeedItems(tiles, feed?.forHandle(c.handle) ?? []);
      return { stats, items, feedSeen: !!feed?.seen, reelsTab: /\/reels\/?$/.test(url.pathname) };
    }
    /** The creator's bio, picture, category and link: from the page's own answers, else its embedded data and header. */
    function creatorProfile(c: { platform: 'tiktok' | 'instagram'; handle: string }): CreatorProfile | undefined {
      try { return { ...readCreatorProfile(document, c.platform, c.handle), ...feed?.profileOf(c.handle) }; } catch { return undefined; }
    }
    async function creatorPanelData(): Promise<PanelData> {
      const c = creatorHere();
      if (!c) throw new Error('This page is not a creator profile');
      if (c.platform === 'youtube') {
        // YouTube numbers come only from YouTube's official API, through the library (never from this page)
        const r = await ask<{ ok: boolean; data?: CreatorInfo | null; error?: string }>({ type: 'creator-info', url: location.href }, 15000);
        if (r.kind === 'orphaned') { markOrphaned(); throw new Error('The extension was updated; reload the page'); }
        const info = r.kind === 'answer' && r.value?.ok ? r.value.data ?? null : null;
        if (r.kind === 'answer' && !r.value?.ok) throw new Error(r.value?.error ?? 'No answer from the extension');
        return { platform: 'youtube', handle: c.handle, name: undefined, feedSeen: true, tracked: !!info?.tracked, accountId: info?.accountId ?? null,
          note: info?.note ?? (info ? undefined : 'Sign in to the extension to see this channel’s numbers'),
          stats: info?.stats ? { followers: info.stats.followers, following: null, total_likes: null, video_count: info.stats.video_count, total_views: info.stats.total_views, source: info.stats.source, checked_at: info.stats.checked_at } : null,
          items: (info?.videos ?? []).map((v) => ({ platform_id: v.platform_id, url: v.url, title: v.title, caption: v.caption, published_at: v.published_at,
            views: v.views, likes: v.likes, comments: v.comments, shares: null, saves: null, from: 'api' as const })) };
      }
      const r = readCreatorPage()!;
      return { platform: c.platform, handle: c.handle, name: r.stats?.name, stats: r.stats, items: r.items, feedSeen: r.feedSeen, reelsTab: r.reelsTab };
    }
    /** The Sort panel's three buttons: one call to the library with the totals and loaded videos (and which to save). */
    async function sendCreator(kind: SendKind, saveIds: string[], d: PanelData): Promise<{ ok: boolean; text: string }> {
      if (d.platform === 'youtube') return { ok: false, text: 'YouTube numbers come from YouTube’s official API' };
      if (kind !== 'stats' && !saveIds.length) return { ok: false, text: 'Pick at least one video first' };
      const s = d.stats;
      const r = await ask<{ ok: boolean; data?: CreatorSendOutcome; error?: string }>({ type: 'creator-send', request: {
        platform: d.platform, handle: d.handle, display_name: d.name, profile: creatorProfile({ platform: d.platform, handle: d.handle }),
        stats: s ? { followers: s.followers, following: s.following, total_likes: s.total_likes, video_count: s.video_count } : null,
        items: d.items.slice(0, 300).map((i) => ({ platform_id: i.platform_id, caption: i.caption ?? undefined, published_at: i.published_at ?? undefined, thumbnail_url: i.thumbnail_url ?? undefined,
          views: i.views, likes: i.likes, comments: i.comments, shares: i.shares, saves: i.saves })),
        save_ids: saveIds, track: kind === 'stats',
      } }, ANSWER_MS);
      if (r.kind === 'orphaned') { markOrphaned(); return { ok: false, text: 'The extension was updated; reload the page' }; }
      const out: CreatorSendOutcome = r.kind === 'answer' && r.value?.ok && r.value.data ? r.value.data
        : { ok: false, error: r.kind === 'timeout' ? NO_ANSWER : r.kind === 'error' ? r.error : r.value?.error ?? 'No answer from the extension' };
      if (!out.ok) return { ok: false, text: out.error };
      if (kind === 'stats') {
        profile = { url: location.href, status: { platform: d.platform, handle: d.handle, accountId: out.accountId, tracked: true, lastError: null } };
        if (!btn.dataset.state || btn.dataset.state === 'known') idle();
        return { ok: true, text: `Sent @${d.handle}’s numbers and ${out.videos} videos to Competitors in ${out.libraryName}.` };
      }
      const already = out.already ? ` (${out.already} ${out.already === 1 ? 'was' : 'were'} already in the library)` : '';
      if (!out.saved && out.already) return { ok: true, text: out.already === 1 ? `This video is already in ${out.libraryName}.` : `All ${out.already} are already in ${out.libraryName}.` };
      return { ok: true, text: `Saved ${out.saved} to the Inbox in ${out.libraryName}${already}.` };
    }
    function openStats() {
      if (orphaned || !ctx.isValid) return;
      const c = creatorHere();
      if (!c) return;
      if (!host.isConnected) document.documentElement.appendChild(host);
      openCreatorPanel(root, {
        load: creatorPanelData,
        live: c.platform !== 'youtube',
        send: c.platform === 'youtube' ? undefined : sendCreator,
        download: c.platform === 'youtube' ? undefined : async (ids, say) => { const s = await tools.selected(new Set(ids), say); return { ok: s.saved > 0 && !s.failed, text: s.text }; },
        downloads: c.platform === 'youtube' ? undefined : { ...tools.settings, stop: tools.stop, all: async (resume, say) => { const s = await tools.all(resume, say); return { ok: !s.failed && s.found > 0, text: s.text }; } },
        check: async () => {
          const id = profile?.status?.accountId;
          if (!id) return { ok: false, text: 'Track this channel first' };
          const r = await ask<{ ok: boolean; data?: { ok: boolean; note?: string; videos?: number }; error?: string }>({ type: 'creator-check', accountId: id }, 35000);
          const d = r.kind === 'answer' && r.value?.ok ? r.value.data : null;
          return d?.ok ? { ok: true, text: d.note ?? `Checked through YouTube’s official API${d.videos ? `: ${d.videos} videos` : ''}.` }
            : { ok: false, text: d?.note ?? (r.kind === 'timeout' ? NO_ANSWER : 'Could not check right now') };
        },
        track: async () => {
          const r = await ask<{ ok: boolean; data?: TrackOutcome; error?: string }>({ type: 'track-account', url: location.href }, ANSWER_MS);
          const t: TrackOutcome = r.kind === 'answer' && r.value?.ok && r.value.data ? r.value.data : { ok: false, error: r.kind === 'timeout' ? NO_ANSWER : 'No answer from the extension' };
          if (t.ok) showTrack(t);
          return t.ok ? { ok: true, text: `Tracking in ${t.libraryName}. Numbers arrive from YouTube’s official API in a moment.` } : { ok: false, text: t.error };
        },
        grid: () => {
          if (c.platform === 'tiktok') return document.querySelector('[data-e2e="user-post-item-list"]') ?? document.querySelector('[data-e2e="user-post-item"]')?.parentElement ?? null;
          // Instagram: the box around the rows of tiles
          return c.platform === 'instagram' ? document.querySelector('main a[href*="/reel/"], main a[href*="/p/"]')?.parentElement?.parentElement?.parentElement?.parentElement ?? null : null;
        },
        openCompetitors: () => { void ask({ type: 'open-web', path: '#/accounts' }, 5000); },
      });
    }
    statsBtn.addEventListener('click', () => { if (root.querySelector('.cpanel')) root.querySelector('.cpanel')!.remove(); else openStats(); });
    // The page-world script's messages: only from this window, checked again by the store
    const onFeed = (e: MessageEvent) => {
      if (e.source !== window || !feed) return;
      try { feed.accept(e.data, creatorHere()?.handle ?? null); } catch { /* not ours */ }
    };
    if (feed) { window.addEventListener('message', onFeed); window.postMessage({ source: FEED_READY }, location.origin); }
    /** "Save product" above the Save button on TikTok videos that show a TikTok Shop product. */
    function syncProdBtn() {
      const show = mode === 'save' && products.length > 0 && !orphaned && prefs.productButton !== false;
      prodBtn.hidden = !show;
      if (!show) return;
      // Under the Save (and Tag) buttons: on the player on YouTube watch pages, else above them bottom right
      const step = tagBtn.hidden ? 48 : 88;
      if (placed && 'top' in placed) Object.assign(prodBtn.style, { top: `${placed.top + step}px`, bottom: 'auto', left: 'var(--vl-left, auto)', right: 'auto' });
      else if (placed) Object.assign(prodBtn.style, { top: 'auto', bottom: `${placed.bottom + step}px`, left: 'var(--vl-left, auto)', right: 'auto' });
      else Object.assign(prodBtn.style, { top: 'auto', left: 'var(--vl-left, auto)', right: 'var(--vl-right, 20px)', bottom: tagBtn.hidden ? '144px' : '184px' });
      if (prodBtn.dataset.state !== 'busy' && prodBtn.dataset.state !== 'done') {
        prodBtn.innerHTML = `${BAG_ICON}<span></span>`;
        prodBtn.querySelector('span')!.textContent = pickList() ? productsButtonLabel(products) : productButtonLabel(products);
        prodBtn.title = pickList() ? 'Tick the products shown for this video and save them to Products' : products.length > 1 ? 'Pick a product on this video to save' : `Save ${products[0]!.name} to Products, linked to this video`;
      }
    }
    /** True on YouTube and Instagram (and TikTok videos with several products): a list to tick instead of one button. */
    const pickList = () => mode === 'save' && (!/(^|\.)tiktok\.com$/.test(location.hostname) || products.length > 1);
    /** Reads the products the page shows. Cheap: it only looks at what is already on the page; nothing is fetched. */
    function readProductsNow(): ProductRead[] {
      const url = new URL(location.href);
      if (/(^|\.)tiktok\.com$/.test(url.hostname)) return mode === 'product' || pickReader(url) ? readTikTokProducts(document, url) : [];
      return pickReader(url) ? readPageProducts(document, url) : [];
    }
    function scanProducts() {
      const before = products.map((p) => p.id).join();
      products = readProductsNow();
      if (products.map((p) => p.id).join() === before) return;
      if (mode === 'product' && (!btn.dataset.state || btn.dataset.state === 'known')) idle();
      syncProdBtn();
    }
    /** Saves one product: linked to the video on the page (saved first if needed), or on its own on a product page. */
    async function saveProduct(p: ProductRead): Promise<{ ok: boolean; text: string }> {
      const onVideo = mode === 'save';
      const read = onVideo && !inLibrary ? readHere() ?? undefined : undefined;
      const r = await ask<{ ok: boolean; data?: ProductOutcome; error?: string }>({ type: 'save-product', request: {
        product: { name: p.name, url: p.url || null, price_text: p.price?.text ?? null, price: p.price?.price ?? null, currency: p.price?.currency ?? null, shop_name: p.merchant ?? null },
        source: p.source, read, video_id: onVideo ? inLibrary?.video_id : undefined,
      } }, ANSWER_MS);
      if (r.kind === 'orphaned') { markOrphaned(); return { ok: false, text: 'The extension was updated; reload the page' }; }
      const out: ProductOutcome = r.kind === 'answer' && r.value?.ok && r.value.data ? r.value.data
        : { ok: false, error: r.kind === 'timeout' ? NO_ANSWER : r.kind === 'error' ? r.error : r.value?.error ?? 'No answer from the extension' };
      if (out.ok && read) { knownFor = ''; void checkKnown(true); } // the video was saved with it: show "Saved" on the button
      return { ok: out.ok, text: productResultText(out) };
    }
    /** Saves the ticked products (or one typed by hand), linked to the video on the page (saved first if needed). */
    async function saveProducts(list: ProductsSaveRequest['products']): Promise<ProductsOutcome> {
      const read = !inLibrary ? readHere() ?? undefined : undefined;
      const r = await ask<{ ok: boolean; data?: ProductsOutcome; error?: string }>({ type: 'save-products', request: { products: list, read, video_id: inLibrary?.video_id } }, ANSWER_MS);
      if (r.kind === 'orphaned') { markOrphaned(); return { ok: false, error: 'The extension was updated; reload the page' }; }
      const out: ProductsOutcome = r.kind === 'answer' && r.value?.ok && r.value.data ? r.value.data
        : { ok: false, error: r.kind === 'timeout' ? NO_ANSWER : r.kind === 'error' ? r.error : r.value?.error ?? 'No answer from the extension' };
      if (out.ok && read) { knownFor = ''; void checkKnown(true); }
      return out;
    }
    const openPicker = () => openPickPanel(root, products, {
      save: saveProducts,
      rescan: () => { products = readProductsNow(); syncProdBtn(); return products; },
      videoUrl: readPage(document, new URL(location.href))?.url ?? location.href,
    });
    idle();
    let resetTimer: number | undefined;
    let guardTimer: number | undefined;

    function markOrphaned() {
      if (orphaned) return;
      orphaned = true;
      clearTimeout(resetTimer); clearTimeout(guardTimer);
      tools.destroy(); btn.hidden = false;
      tagBtn.hidden = true; prodBtn.hidden = true; statsBtn.hidden = true; root.querySelector('.panel')?.remove(); root.querySelector('.cpanel')?.remove(); delete btn.dataset.mode;
      btn.dataset.state = 'updated'; setLabel(ALERT, UPDATED, 'The extension was updated. Reload this page to use it here.');
      // The extension's timers are gone with it; a plain one keeps the reload button on video pages only, until a newer copy takes over
      const watch = window.setInterval(() => {
        if (!ownsPage(docEl, token)) { clearInterval(watch); stale.disconnect(); host.remove(); return; }
        const onVideo = pickReader(new URL(location.href)) !== null;
        if (onVideo && !host.isConnected) docEl.appendChild(host);
        if (!onVideo && host.isConnected) host.remove();
      }, 1000);
    }
    // Spinner with a last guard: if no result arrives (e.g. a save started by the keyboard shortcut), it ends in an error you can retry
    const busy = () => {
      clearTimeout(resetTimer); clearTimeout(guardTimer);
      btn.dataset.state = 'busy'; btn.innerHTML = '<span class="spin" aria-hidden="true"></span><span class="label">Saving…</span>';
      tagBtn.hidden = true;
      guardTimer = window.setTimeout(() => { if (btn.dataset.state === 'busy') show({ ok: false, error: NO_ANSWER }); }, ANSWER_MS + 2000);
    };
    function show(outcome: SaveOutcome) {
      if (orphaned) return;
      clearTimeout(resetTimer); clearTimeout(guardTimer);
      if (outcome.ok && outcome.status === 'saved') {
        const title = watchedTitle();
        btn.dataset.state = 'ok';
        setLabel(CHECK, `${outcomeText(outcome, 48)} · Open`, `${title ? `“${title}”: ` : ''}${outcomeText(outcome, 200)}. Click to open it in the library.`);
        known = { videoId: outcome.videoId, libraryId: outcome.libraryId, libraryName: outcome.libraryName, savedBy: null, savedAt: new Date().toISOString(), mine: true };
        if (outcome.canEdit) inLibrary = { video_id: outcome.videoId, library_id: outcome.libraryId };
        resetTimer = window.setTimeout(idle, 3500);
      } else if (outcome.ok) {
        // Queued: kept in the extension and retried every minute
        btn.dataset.state = 'wait'; setLabel(CLOCK, navigator.onLine ? 'Saved here · still sending' : 'Saved offline · sending when back online', outcomeText(outcome, 200));
        resetTimer = window.setTimeout(idle, 6000);
      } else {
        btn.dataset.state = 'err';
        const reason = outcome.error.length > 48 ? `${outcome.error.slice(0, 47)}…` : outcome.error;
        setLabel(ALERT, `Couldn't save: ${reason} · click to retry`, outcome.error);
        resetTimer = window.setTimeout(idle, 12000);
      }
      syncTagBtn();
    }

    /** What the page button shows after tracking a creator (from a click or the keyboard shortcut). */
    function showTrack(r: TrackOutcome) {
      if (orphaned) return;
      clearTimeout(resetTimer); clearTimeout(guardTimer);
      if (r.ok) {
        profile = { url: location.href, status: { platform: r.platform, handle: r.handle, accountId: r.accountId, tracked: true, lastError: null } };
        btn.dataset.state = 'ok'; setLabel(CHECK, `Tracking in ${r.libraryName}`, r.note ?? `Tracking in ${r.libraryName}`);
        resetTimer = window.setTimeout(idle, 4000);
      } else {
        btn.dataset.state = 'err';
        setLabel(ALERT, `Couldn't track: ${r.error.length > 48 ? `${r.error.slice(0, 47)}…` : r.error}`, r.error);
        resetTimer = window.setTimeout(idle, 10000);
      }
    }

    /** Asks whether the creator on this profile page is already tracked (quietly). */
    async function checkProfile() {
      const url = location.href;
      profile = { url, status: null };
      idle();
      const look = () => ask<{ ok: boolean; data?: AccountStatus | null }>({ type: 'account-status', url }, 8000);
      let r = await look();
      // A slow first answer (the extension just woke up): ask once more, so a tracked creator isn't offered for tracking
      if (!(r.kind === 'answer' && r.value?.data) && r.kind !== 'orphaned') r = await look();
      if (profile?.url !== url || orphaned || mode !== 'track') return;
      profile.status = r.kind === 'answer' && r.value?.ok ? r.value.data ?? null : null;
      if (!btn.dataset.state || btn.dataset.state === 'known') idle();
    }

    tagBtn.addEventListener('click', () => {
      if (!inLibrary || orphaned || !ctx.isValid) return;
      const video = inLibrary;
      openQuickPanel(root, video, {
        extras: async () => {
          const r = await ask<{ ok: boolean; data?: { folders: Folder[]; tags: Tag[] } }>({ type: 'library-extras', library_id: video.library_id }, 6000);
          return r.kind === 'answer' && r.value?.ok && r.value.data ? r.value.data : null;
        },
        send: async (patch) => {
          const r = await ask<{ ok: boolean; error?: string }>({ type: 'patch-video', patch }, 15000);
          if (r.kind === 'orphaned') { markOrphaned(); return 'the extension was updated; reload the page'; }
          if (r.kind === 'timeout') return 'the library took too long to answer';
          if (r.kind === 'error') return r.error;
          return r.value?.ok ? null : r.value?.error ?? 'no answer from the extension';
        },
        open: () => { void ask({ type: 'open-video', video_id: video.video_id, url: location.href, library_id: video.library_id }, 5000); },
        done: (summary) => { clearTimeout(resetTimer); btn.dataset.state = 'ok'; setLabel(CHECK, summary); resetTimer = window.setTimeout(idle, 3000); },
      });
    });

    prodBtn.addEventListener('click', async () => {
      if (orphaned || !ctx.isValid || !products.length || prodBtn.dataset.state === 'busy') return;
      if (pickList()) { openPicker(); return; }
      if (products.length > 1) { openProductPanel(root, products, saveProduct, true); return; }
      prodBtn.dataset.state = 'busy'; prodBtn.innerHTML = '<span class="spin" aria-hidden="true" style="border-color:#ea580c;border-right-color:transparent"></span><span>Saving product…</span>';
      const r = await saveProduct(products[0]!);
      prodBtn.dataset.state = 'done';
      prodBtn.innerHTML = `${r.ok ? CHECK : ALERT}<span></span>`;
      prodBtn.querySelector('span')!.textContent = r.text.length > 60 ? `${r.text.slice(0, 59)}…` : r.text;
      prodBtn.title = r.text;
      window.setTimeout(() => { delete prodBtn.dataset.state; syncProdBtn(); }, r.ok ? 4000 : 9000);
    });

    /** Asks the extension whether this video is already saved (quietly; nothing shows if it can't tell). */
    /** keepPanel: the same video was just saved with a product, so the open product panel stays (with its result). */
    async function checkKnown(keepPanel = false) {
      const read = readPage(document, new URL(location.href));
      const key = read ? `${read.platform}:${read.platform_id}` : '';
      if (key === knownFor) return;
      knownFor = key; known = null; inLibrary = null;
      if (!keepPanel) root.querySelector('.panel')?.remove();
      if (btn.dataset.state !== 'busy' || (savingFor && savingFor !== key)) { clearTimeout(guardTimer); idle(); }
      syncTagBtn();
      if (!read) return;
      const r = await ask<{ ok: boolean; data?: KnownVideo | null }>({ type: 'lookup', platform: read.platform, platform_id: read.platform_id }, 5000);
      if (knownFor !== key || orphaned) return; // moved on to another video meanwhile
      if (r.kind === 'orphaned') { void ctx.isInvalid; return; } // reading isInvalid lets the context notice it was cut off
      known = r.kind === 'answer' && r.value?.ok && r.value.data ? r.value.data : null;
      if (known && !inLibrary) inLibrary = { video_id: known.videoId, library_id: known.libraryId };
      if (!btn.dataset.state || btn.dataset.state === 'known') idle();
      syncTagBtn();
      // Saved without a picture (before 0.9.2, or from a phone): the page is open now, so its cover can be kept
      if (known && read.platform !== 'youtube' && !covered.has(key)) {
        covered.add(key); const id = known.videoId;
        ctx.setTimeout(() => { if (knownFor === key && !orphaned) { const c = coverHere(); if (c) void ask({ type: 'save-cover', video_id: id, cover: c }, 30000); } }, 2500);
      }
    }

    // YouTube captions, read once per video, for AI breakdowns
    const transcripts = new Map<string, Promise<string | undefined>>();
    function transcript(): Promise<string | undefined> {
      const url = new URL(location.href);
      if (!/(^|\.)youtube\.com$/.test(url.hostname)) return Promise.resolve(undefined);
      const key = url.searchParams.get('v') ?? url.pathname;
      if (!transcripts.has(key)) {
        transcripts.set(key, (async () => {
          const track = youtubeCaptionTrack(document, url);
          if (!track) return undefined;
          const res = await fetch(json3Url(track), { credentials: 'include' });
          if (!res.ok) return undefined;
          const text = parseJson3(await res.json());
          return text || undefined;
        })().catch(() => undefined));
      }
      return transcripts.get(key)!;
    }

    // A plain listener (not ctx's), so the "reload page" button still works after the extension was reloaded
    btn.addEventListener('click', async () => {
      if (orphaned) { location.reload(); return; }
      if (btn.dataset.state === 'busy') return;
      if (!ctx.isValid) return; // cut off: onInvalidated shows "Extension updated"
      if (mode === 'product') {
        scanProducts();
        if (!products.length) { btn.dataset.state = 'err'; setLabel(ALERT, 'No product name on this page yet · try again in a moment'); resetTimer = window.setTimeout(idle, 6000); return; }
        if (products.length > 1) { openProductPanel(root, products, saveProduct, false); return; }
        busy(); setLabel('<span class="spin" aria-hidden="true"></span>', 'Saving product…');
        const r = await saveProduct(products[0]!);
        clearTimeout(guardTimer);
        btn.dataset.state = r.ok ? 'ok' : 'err'; setLabel(r.ok ? CHECK : ALERT, r.text.length > 60 ? `${r.text.slice(0, 59)}…` : r.text, r.text);
        resetTimer = window.setTimeout(idle, r.ok ? 4000 : 10000);
        return;
      }
      if (mode === 'track') {
        if (btn.dataset.state === 'known') { void ask({ type: 'open-web', path: '#/accounts' }, 5000); return; }
        busy(); setLabel('<span class="spin" aria-hidden="true"></span>', 'Tracking…');
        const r = await ask<{ ok: boolean; data?: TrackOutcome; error?: string }>({ type: 'track-account', url: location.href }, ANSWER_MS);
        if (r.kind === 'orphaned') return markOrphaned();
        showTrack(r.kind === 'answer' && r.value?.ok && r.value.data ? r.value.data : { ok: false, error: r.kind === 'timeout' ? NO_ANSWER : r.kind === 'error' ? r.error : r.value?.error ?? 'No answer from the extension' });
        return;
      }
      // Saved (just now or before): open it in the library it is in
      if ((btn.dataset.state === 'known' || btn.dataset.state === 'ok') && known) {
        void ask({ type: 'open-video', video_id: known.videoId, url: location.href, library_id: known.libraryId }, 5000).then((r) => { if (r.kind === 'orphaned') markOrphaned(); });
        return;
      }
      // Always the video in the address (the v= of a watch page), read now: never a hovered or listed one
      const here = new URL(location.href);
      const read = readHere();
      const wanted = youtubeId(here)?.id;
      if (read && wanted && read.platform_id !== wanted) return show({ ok: false, error: 'This page changed; try again' });
      if (!read) return show({ ok: false, error: 'No supported video on this page' });
      busy();
      // Save first with what the page shows now; captions follow once the save is in
      const cover = coverHere(read);
      const key = `${read.platform}:${read.platform_id}`;
      savingFor = key;
      const outcome = saveOutcomeFrom(await ask({ type: 'save', request: { read } }, ANSWER_MS));
      if (savingFor === key) savingFor = '';
      if (!outcome) return markOrphaned();
      if (outcome.ok && outcome.status === 'saved' && cover) { covered.add(key); void ask({ type: 'save-cover', video_id: outcome.videoId, cover }, 30000); }
      const now = readPage(document, new URL(location.href));
      // Moved on while it saved: the result belongs to the other video, so this one keeps its own state (a failure is still told)
      if (now && `${now.platform}:${now.platform_id}` !== key && outcome.ok) return;
      show(outcome);
      if (outcome.ok && outcome.status === 'saved' && read.platform === 'youtube') {
        const t = await orFallback(transcript(), 8000, undefined);
        if (t) void ask({ type: 'save-transcript', video_id: outcome.videoId, transcript: t }, 10000);
      }
    });

    const onMessage = (msg: any, _s: unknown, reply: (r: unknown) => void) => {
      if (msg?.type === 'read-page') { reply({ ok: true, data: readHere() }); return; }
      if (msg?.type === 'read-cover') { const r = readHere(); reply({ ok: true, data: r && r.platform_id === msg.platform_id ? coverHere(r) : null }); return; }
      // The popup's Creator stats card (0.9.0): what this profile page shows, read fresh
      if (msg?.type === 'read-creator') {
        const c = creatorHere(); let r: ReturnType<typeof readCreatorPage> = null;
        try { r = readCreatorPage(); } catch { /* none */ }
        reply({ ok: true, data: c ? { platform: c.platform, handle: c.handle, stats: r?.stats ?? null, loaded: r?.items.length ?? 0, feedSeen: r?.feedSeen ?? false } : null });
        return;
      }
      if (msg?.type === 'open-creator-panel') { const ok = !orphaned && mode === 'track' && creatorHere() !== null; if (ok) openStats(); reply({ ok }); return; }
      // The popup's Products section: what this page shows now (read fresh, nothing fetched)
      if (msg?.type === 'read-products') { let list: ProductRead[] = []; try { list = readProductsNow(); } catch { /* none */ } reply({ ok: true, data: list }); return; }
      // The popup's "Products" button: the same panel on the page
      if (msg?.type === 'open-products') { const ok = !orphaned && mode === 'save' && pickReader(new URL(location.href)) !== null; if (ok) { if (!host.isConnected) document.documentElement.appendChild(host); products = readProductsNow(); syncProdBtn(); openPicker(); } reply({ ok }); return; }
      if (msg?.type === 'read-transcript') {
        Promise.race([transcript(), new Promise<undefined>((r) => setTimeout(() => r(undefined), 4000))]).then((t) => reply({ ok: true, data: t ?? null }));
        return true;
      }
      // Answered, so the background knows the page showed it (else it shows a notification)
      if (msg?.type === 'show-busy') { busy(); reply({ ok: !orphaned && host.isConnected }); return; }
      if (msg?.type === 'show-result') { show(msg.outcome as SaveOutcome); reply({ ok: !orphaned && host.isConnected }); return; }
      if (msg?.type === 'show-track-result') { const ok = !orphaned && host.isConnected && mode === 'track'; if (ok) showTrack(msg.outcome as TrackOutcome); reply({ ok }); return; }
    };
    chrome.runtime.onMessage.addListener(onMessage);

    // TikTok profiles: send visible posts and views to libraries that track this creator (the background limits this to once an hour)
    let snapTimer: number | undefined;
    // 0.9.0: Instagram profiles too, with totals and every loaded video's counts (the library skips creators nobody tracks)
    function maybeSnapshot() {
      clearTimeout(snapTimer);
      if (jobRuns) return; // a refresh sends its own
      const c = creatorHere();
      if (!c || c.platform === 'youtube') return;
      snapTimer = ctx.setTimeout(() => { if (creatorHere()?.handle === c.handle) void sendSnapshot(false); }, 4000);
    }
    /** Sends what the open profile shows; answers how many videos the library stored (null: nothing to read here). */
    async function sendSnapshot(force: boolean): Promise<number | null> {
        const c = creatorHere();
        if (!c || c.platform === 'youtube') return null;
        const now = c;
        const r = readCreatorPage();
        if (!r || r.items.length === 0) return null;
        const s = r.stats;
        const a = await ask<{ ok: boolean; data?: number; error?: string }>({ type: 'profile-snapshot', snapshot: { ...(force ? { force } : {}), platform: c.platform, handle: c.handle, profile: creatorProfile({ platform: now.platform as 'tiktok' | 'instagram', handle: now.handle }), ...(s?.followers != null ? { followers: s.followers } : {}),
          stats: s ? { followers: s.followers, following: s.following, total_likes: s.total_likes, video_count: s.video_count } : null,
          items: r.items.slice(0, 300).map((i) => ({ platform_id: i.platform_id, url: i.url, views: i.views, likes: i.likes, comments: i.comments, shares: i.shares, saves: i.saves,
            ...(i.caption ? { caption: i.caption } : {}), ...(i.published_at ? { published_at: i.published_at } : {}), ...(i.thumbnail_url ? { thumbnail_url: i.thumbnail_url } : {}) })) } }, 20000);
        if (a.kind !== 'answer' || !a.value?.ok) throw new Error(a.kind === 'answer' ? a.value?.error ?? NO_ANSWER : a.kind === 'error' ? a.error : NO_ANSWER);
        return a.value.data ?? 0;
    }

    // 0.11.0: this tab was opened for a Download or Refresh you pressed in the web app
    let jobRuns = false;
    async function runJob() {
      if (!feed) return;
      const r = await ask<{ ok: boolean; data?: PageJob | null }>({ type: 'job-here' }, 8000);
      const job = r.kind === 'answer' && r.value?.ok ? r.value.data : null;
      if (!job) return;
      jobRuns = true; clearTimeout(snapTimer);
      let ok = false, text = '', said = 'Reading the page…';
      const tell = () => void ask({ type: 'job-progress', at: job.at, text: said }, 5000);
      tell();
      const beat = window.setInterval(tell, 1500);
      const until = async (ready: () => boolean, ms: number) => { const end = Date.now() + ms; while (!ready() && Date.now() < end) await new Promise((x) => setTimeout(x, 300)); return ready(); };
      try {
        if (job.kind === 'video') {
          if (!(await until(() => !!itemHere()?.files?.length, 20000))) throw new Error('The page did not show its video file. It may be private, removed, or need you to sign in.');
          text = await tools.one(job.quality, (t) => { said = t; }, job.folder); ok = true;
        } else if (!(await until(() => (job.kind === 'creator' ? !!creatorHere() && feed.forHandle(creatorHere()!.handle).some((i) => i.files?.length) : !!readCreatorPage()?.items.length), 25000))) {
          throw new Error('No videos showed on this profile. It may be private, or need you to sign in.');
        } else if (job.kind === 'creator') {
          const s = await tools.creatorVideos({ quality: job.quality, limit: job.limit, skip: job.skip, folder: job.folder, resume: job.resume, onText: (t) => { said = t; } });
          ok = !s.failed && s.found > 0; text = s.text;
        } else {
          said = 'Sending the numbers…'; await new Promise((x) => setTimeout(x, 2500)); // the counts arrive just after the tiles
          const n = await sendSnapshot(true);
          ok = !!n; text = n ? `${n} videos updated` : 'Nothing was stored: is this creator tracked in a library you can edit?';
        }
      } catch (e) { text = e instanceof Error ? e.message : String(e); }
      clearInterval(beat); jobRuns = false;
      void ask({ type: 'job-done', at: job.at, ok, text }, 10000);
    }

    // These sites change pages without reloading, so show the button only on video pages.
    let last = '';
    const sync = () => {
      if (orphaned) return;
      if (location.href === last) return;
      last = location.href;
      const here = new URL(location.href);
      const onVideo = pickReader(here) !== null;
      const onProduct = !onVideo && prefs.productButton !== false && tiktokProductId(here) !== null && /(^|\.)tiktok\.com$/.test(here.hostname);
      const onProfile = !onVideo && !onProduct && prefs.trackButton && profilePage(location.href) !== null;
      const onFeed = !onVideo && !onProduct && !onProfile && isFeed();
      const was = mode;
      mode = onProfile ? 'track' : onProduct ? 'product' : onFeed ? 'feed' : 'save';
      if (mode === 'save' || mode === 'feed') delete btn.dataset.mode;
      if (was !== mode) { clearTimeout(resetTimer); delete btn.dataset.state; }
      root.querySelector('.panel')?.remove(); root.querySelector('.cpanel')?.remove();
      navAt = Date.now(); products = []; delete prodBtn.dataset.state; syncProdBtn(); syncStatsBtn();
      if ((onVideo || onProfile || onProduct || onFeed) && !host.isConnected) document.documentElement.appendChild(host);
      if (!onVideo && !onProfile && !onProduct && !onFeed && host.isConnected) host.remove();
      if (onProduct) idle();
      tools.moved(); syncTools(); place();
      if (onVideo) void checkKnown();
      else { inLibrary = null; knownFor = ''; syncTagBtn(); }
      if (onProfile) void checkProfile();
      scanProducts();
      maybeSnapshot();
    };
    /** Each second: follow page changes, and look again for products while a TikTok page is still filling in. */
    const tick = () => {
      sync();
      if (orphaned || !host.isConnected) return;
      syncTools(); place();
      // YouTube fills the new video's heading a moment after moving: name it on the button once it's there
      if (mode === 'save' && (!btn.dataset.state || btn.dataset.state === 'known') && (watchedTitle() ?? '') !== labelFor) idle();
      const age = Date.now() - navAt;
      // YouTube and Instagram show their product list only when it's opened, maybe minutes in: keep looking every 5 s there
      const later = age < 120000 || !/(^|\.)tiktok\.com$/.test(location.hostname);
      if (age < 20000 || (later && Math.floor(age / 1000) % 5 === 0)) scanProducts();
    };
    // Settings for the page button (tag panel, Track button); the defaults hold until they arrive
    void ask<{ ok: boolean; data?: Prefs | null }>({ type: 'get-prefs' }, 4000).then((r) => {
      if (r.kind === 'answer' && r.value?.ok && r.value.data) { prefs = { ...prefs, ...r.value.data }; last = ''; sync(); }
    });
    // Settings changed in the popup or options page, or another default library picked: apply them in this open tab
    // too (they used to wait for a page reload)
    const onStorage = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== 'local' || orphaned) return;
      if (changes['vl-prefs']?.newValue) {
        try { prefs = { ...prefs, ...JSON.parse(String(changes['vl-prefs'].newValue)) as Partial<Prefs> }; } catch { /* keep the old ones */ }
      }
      if (changes['vl-prefs'] || changes['vl-config']) { knownFor = ''; last = ''; sync(); }
      // Signed out, or another account signed in: "Saved" and the tag panel belonged to the last account
      if (changes[ACCOUNT_KEY] && accountId(changes[ACCOUNT_KEY].oldValue) !== accountId(changes[ACCOUNT_KEY].newValue)) forgetAccount();
    };
    /** Drops what the page button knew from the previous account and asks again for the one signed in now (if any). */
    function forgetAccount() {
      clearTimeout(resetTimer);
      known = null; inLibrary = null; knownFor = ''; profile = null;
      root.querySelector('.panel')?.remove();
      if (btn.dataset.state !== 'busy') delete btn.dataset.state;
      delete prodBtn.dataset.state;
      idle(); syncTagBtn();
      last = ''; sync();
    }
    try { chrome.storage.onChanged.addListener(onStorage); } catch { /* no storage access: settings apply on reload */ }
    sync();
    void runJob();
    ctx.addEventListener(document, 'yt-navigate-finish', sync);
    ctx.addEventListener(window, 'scroll', placeSoon);
    ctx.addEventListener(window, 'resize', placeSoon);
    // ctx.setInterval checks every second that the extension is still there; once it isn't, onInvalidated runs
    ctx.setInterval(tick, 1000);

    // Cut off (the extension was reloaded, updated or removed) or replaced by a newer copy of this script
    ctx.onInvalidated(() => {
      try { chrome.runtime.onMessage.removeListener(onMessage); chrome.storage.onChanged.removeListener(onStorage); } catch { /* already cut off */ }
      window.removeEventListener('message', onFeed);
      clearTimeout(snapTimer);
      // Wait a moment: a newer copy claims the page right after it starts
      window.setTimeout(() => {
        if (!ownsPage(docEl, token)) { stale.disconnect(); host.remove(); return; }
        markOrphaned(); // still the owner, so no newer copy is coming: offer a page reload
      }, 100);
    });
  },
});
