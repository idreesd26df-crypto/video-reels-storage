import { Service } from '../lib/service';
import { QueueDB } from '../lib/queue';
import { chromeKV } from '../lib/storage';
import { makeClient } from '../lib/supabase';
import { SOURCE } from '../lib/built-in';
import type { Msg, SaveOutcome } from '../lib/messages';
import { orFallback, type ReadResult } from '@vl/core';
import { VIDEO_LINK_PATTERNS, VIDEO_SITES, outcomeText } from '../lib/menus';
import { readTabOf } from '../lib/detect';
import { chromeTabs, injectIntoOpenTabs } from '../lib/inject';

export default defineBackground(() => {
  const service = new Service(chromeKV, new QueueDB(), makeClient, undefined, {
    redirectUrl: () => chrome.identity.getRedirectURL(),
    open: async (url) => {
      const done = await chrome.identity.launchWebAuthFlow({ url, interactive: true });
      if (!done) throw new Error('cancelled');
      return done;
    },
  }, undefined, SOURCE);

  chrome.runtime.onMessage.addListener((msg: Msg, _sender, reply) => {
    if (msg.type === 'open-video') { void openVideo(msg.video_id, msg.url).then(() => reply({ ok: true, data: null })); return true; }
    service.handle(msg)
      .then((data) => {
        reply({ ok: true, data });
        if (msg.type === 'alerts' && Array.isArray(data)) void chrome.action.setBadgeText({ text: data.length ? String(Math.min(data.length, 99)) : '' });
        if (msg.type === 'mark-alerts-read' || msg.type === 'sign-in' || msg.type === 'sign-in-google' || msg.type === 'profile-snapshot') void checkAlerts(false);
        if (msg.type === 'sign-out') void chrome.action.setBadgeText({ text: '' });
      })
      .catch((e: unknown) => reply({ ok: false, error: e instanceof Error ? e.message : String(e) }));
    return true; // answer asynchronously
  });

  /** Shows the unread alert count on the toolbar icon, and a notification for alerts not shown before. */
  async function checkAlerts(notify: boolean) {
    const list = await service.alerts().catch(() => null);
    if (!list) return;
    await chrome.action.setBadgeBackgroundColor({ color: '#e5484d' });
    await chrome.action.setBadgeText({ text: list.length ? String(Math.min(list.length, 99)) : '' });
    if (!notify) return;
    const shown: string[] = JSON.parse((await chromeKV.get('vl-notified')) ?? '[]');
    const fresh = list.filter((a) => !shown.includes(a.id));
    for (const a of fresh.slice(0, 3)) {
      const who = a.video?.handle ? `@${a.video.handle}` : 'A tracked creator';
      chrome.notifications.create(`vl-alert-${a.id}`, {
        type: 'basic', iconUrl: chrome.runtime.getURL('icon/128.png'), title: `${a.ratio}x usual views`,
        message: `${who}: ${(a.video?.title ?? a.video?.caption ?? 'new post').slice(0, 90)}`, contextMessage: a.libraryName,
      });
    }
    await chromeKV.set('vl-notified', JSON.stringify([...fresh.map((a) => a.id), ...shown].slice(0, 300)));
  }

  chrome.notifications.onClicked.addListener(async (id) => {
    if (!id.startsWith('vl-alert-')) return;
    const alertId = id.slice('vl-alert-'.length);
    const state = await service.state().catch(() => null);
    const list = await service.alerts().catch(() => []);
    const a = list.find((x) => x.id === alertId);
    const url = state?.webAppUrl && a?.video ? `${state.webAppUrl.replace(/\/$/, '')}/#/video/${a.video.id}` : a?.video?.url;
    if (url && /^https?:\/\//.test(url)) await chrome.tabs.create({ url });
    chrome.notifications.clear(id);
  });

  /** Opens a saved video in the web app (or the original page when no web app address is set). */
  async function openVideo(videoId: string, original?: string) {
    const state = await service.state().catch(() => null);
    const url = state?.webAppUrl ? `${state.webAppUrl.replace(/\/$/, '')}/#/video/${encodeURIComponent(videoId)}` : original;
    if (url && /^https?:\/\//.test(url)) await chrome.tabs.create({ url });
  }

  /** True when the tab's page script got the message. */
  const tell = (tabId: number, msg: unknown) => orFallback(chrome.tabs.sendMessage(tabId, msg).then((r) => (r as { ok?: boolean } | undefined)?.ok === true), 3000, false);

  /**
   * Keyboard shortcut and right-click on a video page: save first with what the page shows, captions afterwards.
   * A tab whose page script is missing (opened before the extension was reloaded) gets it put in again; if the page
   * still can't show the result, a notification does.
   */
  async function quickSave(tabId: number, pageUrl?: string) {
    let outcome: SaveOutcome;
    let read: ReadResult | null = null;
    void tell(tabId, { type: 'show-busy' });
    try {
      const found = await readTabOf(chromeTabs, { id: tabId, url: pageUrl });
      read = found.read;
      outcome = read ? await service.save({ read }) : { ok: false, error: 'No supported video on this page' };
    } catch (e) {
      outcome = { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
    const shown = await tell(tabId, { type: 'show-result', outcome });
    if (!shown) notifyOutcome(outcome);
    if (outcome.ok && outcome.status === 'saved' && read?.platform === 'youtube') {
      const t = (await orFallback(chrome.tabs.sendMessage(tabId, { type: 'read-transcript' }), 6000, null)) as { ok: true; data: string | null } | null;
      if (t?.ok && t.data) void service.saveTranscript(outcome.videoId, t.data);
    }
    return outcome;
  }

  /** Right-click on a link: saves it without opening the video, and says how it went in a notification. */
  async function saveLinkFromMenu(url: string) {
    notifyOutcome(await service.saveUrl(url));
  }

  function notifyOutcome(outcome: SaveOutcome) {
    chrome.notifications.create(`vl-saved-${Date.now()}`, {
      type: 'basic', iconUrl: chrome.runtime.getURL('icon/128.png'),
      title: outcome.ok ? (outcome.status === 'queued' ? 'Saved offline' : 'Saved to Video Library') : "Couldn't save",
      message: outcomeText(outcome),
    });
  }

  function makeMenus() {
    chrome.contextMenus.removeAll(() => {
      chrome.contextMenus.create({ id: 'vl-save', title: 'Save this video to Video Library', contexts: ['page', 'video'], documentUrlPatterns: VIDEO_SITES });
      chrome.contextMenus.create({ id: 'vl-save-link', title: 'Save link to Video Library', contexts: ['link'], targetUrlPatterns: VIDEO_LINK_PATTERNS });
    });
  }

  chrome.runtime.onInstalled.addListener((details) => {
    makeMenus();
    // Tabs open before this install or update have no page script (or one cut off from the old version): put the new one in
    if (details.reason === 'install' || details.reason === 'update') void injectIntoOpenTabs().catch(() => 0);
    chrome.alarms.create('vl-flush', { periodInMinutes: 1 });
    chrome.alarms.create('vl-alerts', { periodInMinutes: 30, delayInMinutes: 1 });
  });
  chrome.runtime.onStartup.addListener(() => { void checkAlerts(false); service.flush().catch(() => undefined); });

  chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId === 'vl-save-link' && info.linkUrl) void saveLinkFromMenu(info.linkUrl);
    else if (info.menuItemId === 'vl-save' && tab?.id) void quickSave(tab.id, tab.url);
  });

  chrome.commands.onCommand.addListener(async (command) => {
    if (command !== 'quick-save') return;
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id) void quickSave(tab.id, tab.url);
  });

  // Retry saves made while offline.
  chrome.alarms.onAlarm.addListener((a) => {
    if (a.name === 'vl-flush') service.flush().catch(() => undefined);
    if (a.name === 'vl-alerts') void checkAlerts(true);
  });
});
