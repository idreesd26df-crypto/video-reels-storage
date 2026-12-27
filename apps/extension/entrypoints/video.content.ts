import { readPage, pickReader, youtubeCaptionTrack, json3Url, parseJson3, readTikTokProfile, tiktokProfileHandle, orFallback } from '@vl/core';
import type { KnownVideo, SaveOutcome } from '../lib/messages';
import { knownLabel, outcomeText } from '../lib/menus';
import { askExtension, claimPage, contextAlive, HOST_ID, NO_ANSWER, OWNER_ATTR, ownsPage, removeStaleButtons, saveOutcomeFrom, UPDATED } from '../lib/runtime';

const ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 21l-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>';
const CHECK = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
const CLOCK = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
/** Longest the button waits for the extension's answer (the background has its own limits; this is the last guard). */
const ANSWER_MS = 30000;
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
        button { all: initial; box-sizing: border-box; position: fixed; right: 20px; bottom: 96px; z-index: 2147483647;
          display: inline-flex; align-items: center; gap: 8px; height: 40px; padding: 0 16px 0 12px; max-width: 320px;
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
        .spin { width: 14px; height: 14px; border: 2px solid rgba(255,255,255,.9); border-right-color: transparent; border-radius: 50%; animation: s .7s linear infinite; }
        @keyframes s { to { transform: rotate(360deg); } }
        @media (prefers-reduced-motion: reduce) { button { transition: none; } .spin { animation: none; } }
      </style>
      <button type="button" aria-label="Save this video to your library" title="Save to your library (Alt+Shift+S)"></button>`;
    const btn = root.querySelector('button')!;
    /** Set once the extension was reloaded or updated: the button then only offers to reload the page. */
    let orphaned = false;
    /** The video on this page if it's already in the library (looked up on each new video). */
    let known: KnownVideo | null = null;
    let knownFor = '';
    const setLabel = (icon: string, text: string, title?: string) => {
      btn.innerHTML = `${icon}<span class="label"></span>`;
      btn.querySelector('.label')!.textContent = text;
      btn.title = title ?? text;
    };
    const idle = () => {
      if (orphaned) return;
      if (known) { btn.dataset.state = 'known'; setLabel(CHECK, knownLabel(known), `${knownLabel(known)} in ${known.libraryName} · click to open it`); return; }
      delete btn.dataset.state; btn.innerHTML = `${ICON}<span class="label">Save</span><kbd>Alt⇧S</kbd>`; btn.title = 'Save to your library (Alt+Shift+S)';
    };
    idle();
    let resetTimer: number | undefined;
    let guardTimer: number | undefined;

    function markOrphaned() {
      if (orphaned) return;
      orphaned = true;
      clearTimeout(resetTimer); clearTimeout(guardTimer);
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
      guardTimer = window.setTimeout(() => { if (btn.dataset.state === 'busy') show({ ok: false, error: NO_ANSWER }); }, ANSWER_MS + 2000);
    };
    function show(outcome: SaveOutcome) {
      if (orphaned) return;
      clearTimeout(resetTimer); clearTimeout(guardTimer);
      if (outcome.ok && outcome.status === 'saved') {
        btn.dataset.state = 'ok'; setLabel(CHECK, outcomeText(outcome, 60));
        known = { videoId: outcome.videoId, libraryId: outcome.libraryId, libraryName: outcome.libraryName, savedBy: null, savedAt: new Date().toISOString(), mine: true };
        resetTimer = window.setTimeout(idle, 3500);
      } else if (outcome.ok) {
        // Queued: kept in the extension and retried every minute
        btn.dataset.state = 'wait'; setLabel(CLOCK, 'Saved offline · sending when back online', outcomeText(outcome, 200));
        resetTimer = window.setTimeout(idle, 6000);
      } else {
        btn.dataset.state = 'err';
        const reason = outcome.error.length > 48 ? `${outcome.error.slice(0, 47)}…` : outcome.error;
        setLabel(ALERT, `Couldn't save: ${reason} · click to retry`, outcome.error);
        resetTimer = window.setTimeout(idle, 12000);
      }
    }

    /** Asks the extension whether this video is already saved (quietly; nothing shows if it can't tell). */
    async function checkKnown() {
      const read = readPage(document, new URL(location.href));
      const key = read ? `${read.platform}:${read.platform_id}` : '';
      if (key === knownFor) return;
      knownFor = key; known = null;
      if (btn.dataset.state !== 'busy') idle();
      if (!read) return;
      const r = await ask<{ ok: boolean; data?: KnownVideo | null }>({ type: 'lookup', platform: read.platform, platform_id: read.platform_id }, 5000);
      if (knownFor !== key || orphaned) return; // moved on to another video meanwhile
      if (r.kind === 'orphaned') { void ctx.isInvalid; return; } // reading isInvalid lets the context notice it was cut off
      known = r.kind === 'answer' && r.value?.ok && r.value.data ? r.value.data : null;
      if (!btn.dataset.state || btn.dataset.state === 'known') idle();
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
      if (btn.dataset.state === 'known' && known) {
        void ask({ type: 'open-video', video_id: known.videoId, url: location.href }, 5000).then((r) => { if (r.kind === 'orphaned') markOrphaned(); });
        return;
      }
      const read = readPage(document, new URL(location.href));
      if (!read) return show({ ok: false, error: 'No supported video on this page' });
      busy();
      // Save first with what the page shows now; captions follow once the save is in
      const outcome = saveOutcomeFrom(await ask({ type: 'save', request: { read } }, ANSWER_MS));
      if (!outcome) return markOrphaned();
      show(outcome);
      if (outcome.ok && outcome.status === 'saved' && read.platform === 'youtube') {
        const t = await orFallback(transcript(), 8000, undefined);
        if (t) void ask({ type: 'save-transcript', video_id: outcome.videoId, transcript: t }, 10000);
      }
    });

    const onMessage = (msg: any, _s: unknown, reply: (r: unknown) => void) => {
      if (msg?.type === 'read-page') { reply({ ok: true, data: readPage(document, new URL(location.href)) }); return; }
      if (msg?.type === 'read-transcript') {
        Promise.race([transcript(), new Promise<undefined>((r) => setTimeout(() => r(undefined), 4000))]).then((t) => reply({ ok: true, data: t ?? null }));
        return true;
      }
      // Answered, so the background knows the page showed it (else it shows a notification)
      if (msg?.type === 'show-busy') { busy(); reply({ ok: !orphaned && host.isConnected }); return; }
      if (msg?.type === 'show-result') { show(msg.outcome as SaveOutcome); reply({ ok: !orphaned && host.isConnected }); return; }
    };
    chrome.runtime.onMessage.addListener(onMessage);

    // TikTok profiles: send visible posts and views to libraries that track this creator (the background limits this to every 6 hours)
    let snapTimer: number | undefined;
    function maybeSnapshot() {
      clearTimeout(snapTimer);
      const url = new URL(location.href);
      if (!tiktokProfileHandle(url)) return;
      snapTimer = ctx.setTimeout(() => {
        const snap = readTikTokProfile(document, new URL(location.href));
        if (snap && snap.items.length > 0) void ask({ type: 'profile-snapshot', snapshot: snap }, 15000);
      }, 4000);
    }

    // These sites change pages without reloading, so show the button only on video pages.
    let last = '';
    const sync = () => {
      if (orphaned) return;
      if (location.href === last) return;
      last = location.href;
      const onVideo = pickReader(new URL(location.href)) !== null;
      if (onVideo && !host.isConnected) document.documentElement.appendChild(host);
      if (!onVideo && host.isConnected) host.remove();
      if (onVideo) void checkKnown();
      maybeSnapshot();
    };
    sync();
    ctx.addEventListener(document, 'yt-navigate-finish', sync);
    // ctx.setInterval checks every second that the extension is still there; once it isn't, onInvalidated runs
    ctx.setInterval(sync, 1000);

    // Cut off (the extension was reloaded, updated or removed) or replaced by a newer copy of this script
    ctx.onInvalidated(() => {
      try { chrome.runtime.onMessage.removeListener(onMessage); } catch { /* already cut off */ }
      clearTimeout(snapTimer);
      // Wait a moment: a newer copy claims the page right after it starts
      window.setTimeout(() => {
        if (!ownsPage(docEl, token)) { stale.disconnect(); host.remove(); return; }
        markOrphaned(); // still the owner, so no newer copy is coming: offer a page reload
      }, 100);
    });
  },
});
