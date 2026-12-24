import { readPage, pickReader, youtubeCaptionTrack, json3Url, parseJson3, readTikTokProfile, tiktokProfileHandle } from '@vl/core';
import type { SaveOutcome } from '../lib/messages';

const ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 21l-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>';
const CHECK = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
const ALERT = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16.5v.5"/></svg>';

export default defineContentScript({
  matches: ['https://www.youtube.com/*', 'https://m.youtube.com/*', 'https://www.tiktok.com/*', 'https://www.instagram.com/*'],
  runAt: 'document_idle',
  main() {
    const host = document.createElement('div');
    host.id = 'vl-save-host';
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
        .label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        kbd { font: 500 11px/1 ui-monospace, monospace; padding: 3px 5px; border-radius: 5px; background: rgba(255,255,255,.18); }
        .spin { width: 14px; height: 14px; border: 2px solid rgba(255,255,255,.9); border-right-color: transparent; border-radius: 50%; animation: s .7s linear infinite; }
        @keyframes s { to { transform: rotate(360deg); } }
        @media (prefers-reduced-motion: reduce) { button { transition: none; } .spin { animation: none; } }
      </style>
      <button type="button" aria-label="Save this video to your library" title="Save to your library (Alt+Shift+S)"></button>`;
    const btn = root.querySelector('button')!;
    const idle = () => { delete btn.dataset.state; btn.innerHTML = `${ICON}<span class="label">Save</span><kbd>Alt⇧S</kbd>`; };
    idle();
    let resetTimer: number | undefined;

    function show(outcome: SaveOutcome) {
      btn.dataset.state = outcome.ok ? 'ok' : 'err';
      const text = outcome.ok ? (outcome.status === 'saved' ? `Saved to ${outcome.libraryName}` : 'Saved offline, sending later')
        : outcome.error.length > 60 ? `${outcome.error.slice(0, 57)}…` : outcome.error;
      btn.innerHTML = `${outcome.ok ? CHECK : ALERT}<span class="label"></span>`;
      btn.querySelector('.label')!.textContent = text;
      clearTimeout(resetTimer);
      resetTimer = window.setTimeout(idle, 3500);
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

    btn.addEventListener('click', async () => {
      if (btn.dataset.state === 'busy') return;
      const read = readPage(document, new URL(location.href));
      if (!read) return show({ ok: false, error: 'No supported video on this page' });
      btn.dataset.state = 'busy';
      btn.innerHTML = '<span class="spin" aria-hidden="true"></span><span class="label">Saving…</span>';
      const t = await Promise.race([transcript(), new Promise<undefined>((r) => setTimeout(() => r(undefined), 2500))]);
      const res = await chrome.runtime.sendMessage({ type: 'save', request: { read, transcript: t } }).catch((e: Error) => ({ ok: false, error: e.message }));
      show(res.ok ? (res.data as SaveOutcome) : { ok: false, error: res.error });
    });

    chrome.runtime.onMessage.addListener((msg, _s, reply) => {
      if (msg?.type === 'read-page') { reply({ ok: true, data: readPage(document, new URL(location.href)) }); return; }
      if (msg?.type === 'read-transcript') {
        Promise.race([transcript(), new Promise<undefined>((r) => setTimeout(() => r(undefined), 4000))]).then((t) => reply({ ok: true, data: t ?? null }));
        return true;
      }
      if (msg?.type === 'show-result') show(msg.outcome as SaveOutcome);
    });

    // TikTok profiles: send visible posts and views to libraries that track this creator (the background limits this to every 6 hours)
    let snapTimer: number | undefined;
    function maybeSnapshot() {
      clearTimeout(snapTimer);
      const url = new URL(location.href);
      if (!tiktokProfileHandle(url)) return;
      snapTimer = window.setTimeout(() => {
        const snap = readTikTokProfile(document, new URL(location.href));
        if (snap && snap.items.length > 0) chrome.runtime.sendMessage({ type: 'profile-snapshot', snapshot: snap }).catch(() => undefined);
      }, 4000);
    }

    // These sites change pages without reloading, so show the button only on video pages.
    let last = '';
    const sync = () => {
      if (location.href === last) return;
      last = location.href;
      const onVideo = pickReader(new URL(location.href)) !== null;
      if (onVideo && !host.isConnected) document.documentElement.appendChild(host);
      if (!onVideo && host.isConnected) host.remove();
      maybeSnapshot();
    };
    sync();
    document.addEventListener('yt-navigate-finish', sync);
    window.setInterval(sync, 1000);
  },
});
