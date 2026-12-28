import { Service } from '../lib/service';
import { QueueDB } from '../lib/queue';
import { chromeKV, chromeSessionKV } from '../lib/storage';
import { makeClient } from '../lib/supabase';
import { SOURCE } from '../lib/built-in';
import type { Msg, SaveOutcome } from '../lib/messages';
import { orFallback, type ReadResult } from '@vl/core';
import { VIDEO_LINK_PATTERNS, VIDEO_SITES, outcomeText } from '../lib/menus';
import { readTabOf } from '../lib/detect';
import { chromeTabs, injectIntoOpenTabs } from '../lib/inject';
import { badgeFor } from '../lib/badge';
import { ensureAlarms } from '../lib/alarms';
import { videoPageLink } from '../lib/placement';

export default defineBackground(() => {
  const service = new Service(chromeKV, new QueueDB(), makeClient, undefined, {
    redirectUrl: () => chrome.identity.getRedirectURL(),
    open: async (url) => {
      const done = await chrome.identity.launchWebAuthFlow({ url, interactive: true });
      if (!done) throw new Error('cancelled');
      return done;
    },
  }, undefined, SOURCE, chromeSessionKV());

  chrome.runtime.onMessage.addListener((msg: Msg, _sender, reply) => {
    if (msg.type === 'open-video') { void openVideo(msg.video_id, msg.url, msg.library_id).then(() => reply({ ok: true, data: null })); return true; }
    if (msg.type === 'open-web') { void openWeb(msg.path).then(() => reply({ ok: true, data: null })); return true; }
    service.handle(msg)
      .then((data) => {
        reply({ ok: true, data });
        if (msg.type === 'alerts' && Array.isArray(data)) void refreshBadge(false, data.length);
        // Anything that changes what the count shows refreshes it
        if (['mark-alerts-read', 'sign-in', 'sign-in-google', 'profile-snapshot', 'save', 'save-urls', 'save-url', 'save-product', 'set-default-library', 'set-prefs'].includes(msg.type)) void refreshBadge(false);
        if (msg.type === 'sign-out') void chrome.action.setBadgeText({ text: '' });
      })
      .catch((e: unknown) => reply({ ok: false, error: e instanceof Error ? e.message : String(e) }));
    return true; // answer asynchronously
  });

  /**
   * The toolbar icon's count: unread outlier alerts in red, else videos waiting in the Inbox in purple (Settings picks
   * which), and a notification for alerts not shown before. `knownAlerts` skips reading the alerts again.
   */
  let badgeTimer: ReturnType<typeof setTimeout> | undefined;
  async function refreshBadge(notify: boolean, knownAlerts?: number) {
    // Several changes in a row (a paste of 20 links) refresh once
    if (!notify) { clearTimeout(badgeTimer); badgeTimer = setTimeout(() => void paintBadge(false, knownAlerts), 400); return; }
    await paintBadge(true, knownAlerts);
  }
  async function paintBadge(notify: boolean, knownAlerts?: number) {
    const [list, inbox, prefs] = await Promise.all([
      knownAlerts == null || notify ? service.alerts().catch(() => null) : Promise.resolve(null),
      service.inboxCount(), service.getPrefs(),
    ]);
    const alerts = list ? list.length : knownAlerts ?? null;
    const b = badgeFor({ alerts, inbox, mode: prefs.badge });
    await chrome.action.setBadgeBackgroundColor({ color: b.color });
    await chrome.action.setBadgeText({ text: b.text });
    await chrome.action.setTitle({ title: b.title });
    if (!notify || !list) return;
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
  const checkAlerts = refreshBadge;

  /** Opens a page of the web app (#/inbox, #/accounts…) in a new tab. */
  async function openWeb(path: string) {
    const state = await service.state().catch(() => null);
    const base = (state?.webAppUrl ?? SOURCE.webAppUrl)?.replace(/\/$/, '');
    const clean = /^#\/[a-z0-9/_-]*$/i.test(path) ? path : '#/library';
    if (base && /^https?:\/\//.test(base)) await chrome.tabs.create({ url: `${base}/${clean}` });
  }

  /** Track the creator whose profile is open (keyboard shortcut): the page shows the result, else a notification. */
  async function trackFromTab(tabId: number, url: string | undefined) {
    const r = await service.trackAccount(url ?? '');
    const shown = await tell(tabId, { type: 'show-track-result', outcome: r });
    if (!shown) chrome.notifications.create(`vl-track-${Date.now()}`, {
      type: 'basic', iconUrl: chrome.runtime.getURL('icon/128.png'),
      title: r.ok ? 'Tracking this creator' : "Couldn't track", message: r.ok ? `${r.platform === 'youtube' && !r.handle.startsWith('@') ? 'Channel' : `@${r.handle.replace(/^@/, '')}`} is in Competitors of ${r.libraryName}` : r.error,
    });
  }

  chrome.notifications.onClicked.addListener(async (id) => {
    if (!id.startsWith('vl-alert-')) return;
    const alertId = id.slice('vl-alert-'.length);
    const state = await service.state().catch(() => null);
    const list = await service.alerts().catch(() => []);
    const a = list.find((x) => x.id === alertId);
    const url = (a?.video ? videoPageLink(state?.webAppUrl ?? SOURCE.webAppUrl, a.video.id, a.library_id) : null) ?? a?.video?.url;
    if (url && /^https?:\/\//.test(url)) await chrome.tabs.create({ url });
    chrome.notifications.clear(id);
  });

  /** Opens a saved video in the web app (or the original page when no web app address is set). */
  async function openVideo(videoId: string, original?: string, libraryId?: string) {
    const state = await service.state().catch(() => null);
    // The link names the video's library, so the web app opens that library (it showed "gone" from another one)
    const url = videoPageLink(state?.webAppUrl ?? SOURCE.webAppUrl, videoId, libraryId) ?? original;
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
    void refreshBadge(false);
    void ensureAlarms(chrome.alarms).catch(() => undefined);
  });
  chrome.runtime.onStartup.addListener(() => { void checkAlerts(false); service.flush().catch(() => undefined); void ensureAlarms(chrome.alarms).catch(() => undefined); });
  // Each time the worker starts (Chrome may have dropped the timers on a restart)
  void ensureAlarms(chrome.alarms).catch(() => undefined);

  chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId === 'vl-save-link' && info.linkUrl) void saveLinkFromMenu(info.linkUrl);
    else if (info.menuItemId === 'vl-save' && tab?.id) void quickSave(tab.id, tab.url);
  });

  chrome.commands.onCommand.addListener(async (command) => {
    if (command === 'open-library') { void openWeb('#/library'); return; }
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) return;
    if (command === 'quick-save') void quickSave(tab.id, tab.url);
    if (command === 'track-account') void trackFromTab(tab.id, tab.url);
  });

  // Retry saves made while offline.
  chrome.alarms.onAlarm.addListener((a) => {
    // Also details requests the worker didn't finish (Chrome may stop it right after a save)
    if (a.name === 'vl-flush') void service.flush().catch(() => undefined).then(() => service.retryEnrich()).catch(() => undefined);
    if (a.name === 'vl-alerts') void checkAlerts(true);
  });
});
