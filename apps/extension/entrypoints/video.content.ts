import { readPage, pickReader } from '@vl/core';
import type { SaveOutcome } from '../lib/messages';

export default defineContentScript({
  matches: ['https://www.youtube.com/*', 'https://m.youtube.com/*', 'https://www.tiktok.com/*', 'https://www.instagram.com/*'],
  runAt: 'document_idle',
  main() {
    const host = document.createElement('div');
    host.id = 'vl-save-host';
    const root = host.attachShadow({ mode: 'closed' });
    root.innerHTML = `
      <style>
        button { all: initial; position: fixed; right: 20px; bottom: 90px; z-index: 2147483647;
          font: 600 13px/1 system-ui, sans-serif; background: #111; color: #fff; padding: 10px 14px;
          border-radius: 999px; cursor: pointer; box-shadow: 0 2px 8px rgba(0,0,0,.3); }
        button:focus-visible { outline: 3px solid #4c9ffe; outline-offset: 2px; }
        button[data-state="ok"] { background: #146c2e; }
        button[data-state="err"] { background: #a1260d; }
      </style>
      <button type="button" aria-label="Save this video to your library">Save</button>`;
    const btn = root.querySelector('button')!;
    let resetTimer: number | undefined;

    function show(outcome: SaveOutcome) {
      if (outcome.ok) {
        btn.dataset.state = 'ok';
        btn.textContent = outcome.status === 'saved' ? `Saved to ${outcome.libraryName}` : 'Saved offline, sending later';
      } else {
        btn.dataset.state = 'err';
        btn.textContent = outcome.error.length > 60 ? `${outcome.error.slice(0, 57)}...` : outcome.error;
      }
      clearTimeout(resetTimer);
      resetTimer = window.setTimeout(() => { delete btn.dataset.state; btn.textContent = 'Save'; }, 3500);
    }

    btn.addEventListener('click', async () => {
      const read = readPage(document, new URL(location.href));
      if (!read) return show({ ok: false, error: 'No supported video on this page' });
      btn.textContent = 'Saving...';
      const res = await chrome.runtime.sendMessage({ type: 'save', request: { read } }).catch((e: Error) => ({ ok: false, error: e.message }));
      show(res.ok ? (res.data as SaveOutcome) : { ok: false, error: res.error });
    });

    chrome.runtime.onMessage.addListener((msg, _s, reply) => {
      if (msg?.type === 'read-page') { reply({ ok: true, data: readPage(document, new URL(location.href)) }); return; }
      if (msg?.type === 'show-result') show(msg.outcome as SaveOutcome);
    });

    // These sites change pages without reloading, so show the button only on video pages.
    let last = '';
    const sync = () => {
      if (location.href === last) return;
      last = location.href;
      const onVideo = pickReader(new URL(location.href)) !== null;
      if (onVideo && !host.isConnected) document.documentElement.appendChild(host);
      if (!onVideo && host.isConnected) host.remove();
    };
    sync();
    document.addEventListener('yt-navigate-finish', sync);
    window.setInterval(sync, 1000);
  },
});
