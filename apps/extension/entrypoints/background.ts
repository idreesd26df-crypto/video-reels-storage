import { NOTIFIED_KEY, Service } from '../lib/service';
import { ACCOUNT_KEY, allowedSender } from '../lib/account';
import { accountIdOf } from '../lib/page-account';
import { friendlyError } from '../lib/errors';
import { QueueDB } from '../lib/queue';
import { chromeKV, chromeSessionKV } from '../lib/storage';
import { makeClient } from '../lib/supabase';
import { SOURCE } from '../lib/built-in';
import type { Msg, SaveOutcome } from '../lib/messages';
import type { CoverSource } from '../lib/cover';
import { orFallback, type ReadResult } from '@vl/core';
import { VIDEO_LINK_PATTERNS, VIDEO_SITES, outcomeText } from '../lib/menus';
import { readTabOf } from '../lib/detect';
import { chromeTabs, injectIntoOpenTabs } from '../lib/inject';
import { badgeFor } from '../lib/badge';
import { ensureAlarms } from '../lib/alarms';
import { createJobs, ownBlob, savePath, type Job } from '../lib/jobs';
import { fileAddress } from '../lib/any-video';
import { cleanFolder } from '../lib/download';
import { createHelper, HELPER } from '../lib/helper';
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

  chrome.runtime.onMessage.addListener((msg: Msg, sender, reply) => {
    // Every message gets an answer. Page scripts inside YouTube, TikTok and Instagram may only save, look up and track;
    // signing in or out, settings and AI keys answer only the extension's own popup and options page.
    if (!msg || typeof msg !== 'object' || typeof (msg as { type?: unknown }).type !== 'string') { reply({ ok: false, error: 'Unknown message' }); return false; }
    if (!allowedSender(msg.type, sender, chrome.runtime.id)) { reply({ ok: false, error: 'Not allowed from this page' }); return false; }
    const failed = (e: unknown) => reply({ ok: false, error: friendlyError(e) });
    if (msg.type === 'open-video') { void openVideo(msg.video_id, msg.url, msg.library_id).then(() => reply({ ok: true, data: null }), failed); return true; }
    // Downloading Instagram's 1080p: the part that joins its picture and sound goes into that tab only now
    if (msg.type === 'load-joiner') {
      if (sender.tab?.id == null) { failed(new Error('No tab')); return false; }
      void chrome.scripting.executeScript({ target: { tabId: sender.tab.id }, files: ['joiner.js'] }).then(() => reply({ ok: true, data: null }), failed);
      return true;
    }
    // Page scripts working on something the web app asked for (0.11.0)
    if (msg.type === 'job-here') { void jobs.here(sender.tab?.id).then((data) => reply({ ok: true, data }), failed); return true; }
    if (msg.type === 'job-progress') { void jobs.progress(sender.tab?.id, msg.at, msg.text).then((data) => reply({ ok: true, data }), failed); return true; }
    if (msg.type === 'job-done') { void jobs.done(sender.tab?.id, msg.at, msg.ok, msg.text).then(() => reply({ ok: true, data: null }), failed); return true; }
    if (msg.type === 'save-file') { void saveFile(msg.url, msg.name, sender.tab?.url ?? sender.url).then((data) => reply({ ok: true, data }), failed); return true; }
    // yt-dlp on this computer: only our own popup may ask (none of these is in PAGE_MESSAGES)
    if (msg.type === 'helper-ping') { void helper.ping().then((data) => reply({ ok: true, data }), failed); return true; }
    if (msg.type === 'helper-list') { reply({ ok: true, data: helper.list() }); return false; }
    if (msg.type === 'helper-stop') { helper.stop(msg.id); reply({ ok: true, data: null }); return false; }
    if (msg.type === 'helper-get') { try { reply({ ok: true, data: helper.get(msg.url, msg.quality, cleanFolder(msg.folder) ?? 'Video Library', msg.title) }); } catch (e) { failed(e); } return false; }
    if (msg.type === 'save-link') { void saveLink(msg.url, msg.name).then((data) => reply({ ok: true, data }), failed); return true; }
    if (msg.type === 'open-web') { void openWeb(msg.path).then(() => reply({ ok: true, data: null }), failed); return true; }
    service.handle(msg)
      .then((data) => {
        reply({ ok: true, data });
        if (msg.type === 'alerts' && Array.isArray(data)) void refreshBadge(false, data.length);
        // Anything that changes what the count shows refreshes it
        if (['mark-alerts-read', 'sign-in', 'sign-in-google', 'profile-snapshot', 'save', 'save-urls', 'save-url', 'save-product', 'save-products', 'creator-send', 'set-default-library', 'set-prefs'].includes(msg.type)) void refreshBadge(false);
        if (msg.type === 'sign-out') void clearBadge();
      })
      .catch(failed);
    return true; // answer asynchronously
  });

  // ---- 0.17.0: yt-dlp on this computer ----
  const helper = createHelper({
    connect: () => chrome.runtime.connectNative(HELPER),
    finished: (j) => { chrome.notifications.create(`vl-helper-${j.id}-${Date.now()}`, { type: 'basic', iconUrl: chrome.runtime.getURL('icon/128.png'), title: j.status === 'done' ? 'Video downloaded' : 'Download failed', message: `${j.title.slice(0, 80)}\n${j.text}` }); },
  });

  // ---- 0.11.0: downloads and refreshes the web app asks for ----
  const JOB = 'vl-job';
  const jobs = createJobs({
    // Kept on disk, so a job survives closing Chrome
    load: async () => ((await chrome.storage.local.get(JOB))[JOB] as Job | undefined) ?? null,
    store: (j) => chrome.storage.local.set({ [JOB]: j }),
    online: () => navigator.onLine,
    open: async (url) => {
      const w = await chrome.windows.create({ url, focused: true, width: 1200, height: 860 });
      const id = w?.tabs?.[0]?.id; if (id == null) throw new Error('Could not open a window');
      return id;
    },
    go: async (tabId, url) => { await chrome.tabs.update(tabId, { url }); },
    close: (tabId) => chrome.tabs.remove(tabId),
  });
  chrome.tabs.onRemoved.addListener((id) => { void jobs.closed(id); });
  const webOrigin = (() => { try { return new URL(SOURCE.webAppUrl ?? '').origin; } catch { return null; } })();
  chrome.runtime.onMessageExternal.addListener((msg: { type?: unknown; job?: unknown } | null, sender, reply) => {
    // Only our own web app, and only these five
    if (!webOrigin || sender.origin !== webOrigin || !msg || typeof msg !== 'object') { reply({ ok: false, error: 'Not allowed' }); return false; }
    const work = msg.type === 'vl-ping' ? Promise.resolve(chrome.runtime.getManifest().version) : msg.type === 'vl-job-start' ? jobs.start(msg.job)
      : msg.type === 'vl-job-status' ? jobs.status() : msg.type === 'vl-job-stop' ? jobs.stop() : msg.type === 'vl-job-resume' ? jobs.resume() : Promise.reject(new Error('Unknown message'));
    void (work as Promise<unknown>).then((data) => reply({ ok: true, data: data ?? null }), (e) => reply({ ok: false, error: friendlyError(e) }));
    return true;
  });
  /** Saves a file a page script made to Downloads; answers once Chrome has written it. */
  async function saveFile(url: unknown, name: unknown, page: unknown): Promise<number> {
    const filename = savePath(name);
    if (!filename || !ownBlob(url, page)) throw new Error('Not allowed from this page');
    const id = await chrome.downloads.download({ url, filename, conflictAction: 'uniquify', saveAs: false });
    for (let i = 0; i < 600; i++) {
      const [d] = await chrome.downloads.search({ id });
      if (!d || d.state === 'complete') return id;
      if (d.state === 'interrupted') throw new Error(d.error === 'USER_CANCELED' ? 'Canceled' : 'Chrome could not save the file');
      await new Promise((r) => setTimeout(r, 200));
    }
    return id;
  }

  /** A video file of any site, by Chrome's own downloads (0.16.0). Answers once it is really arriving, or that the site refused. */
  async function saveLink(raw: unknown, name: unknown): Promise<number> {
    const filename = savePath(name), url = fileAddress(raw);
    if (!filename || !url) throw new Error('Not allowed from this page');
    const id = await chrome.downloads.download({ url, filename, conflictAction: 'uniquify', saveAs: false });
    const drop = async (why: string) => { await chrome.downloads.cancel(id).catch(() => undefined); await chrome.downloads.removeFile(id).catch(() => undefined); await chrome.downloads.erase({ id }).catch(() => []); throw new Error(why); };
    for (let i = 0; i < 150; i++) {
      const [d] = await chrome.downloads.search({ id });
      if (!d) throw new Error('Canceled');
      if (d.state === 'interrupted') return drop(d.error === 'USER_CANCELED' ? 'Canceled' : 'Refused');
      if (d.bytesReceived > 0 && d.mime) return /^(video\/|application\/(octet-stream|mp4)|binary\/)/.test(d.mime) ? id : drop('Refused');
      if (d.state === 'complete') return d.fileSize ? id : drop('Refused');
      await new Promise((r) => setTimeout(r, 200));
    }
    return drop('Refused');
  }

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
  /** Signed out: no count, the plain title, and no alert notifications left over from that account. */
  async function clearBadge() {
    clearTimeout(badgeTimer);
    await chrome.action.setBadgeText({ text: '' });
    await chrome.action.setTitle({ title: 'Video Library' });
    const ids = Object.keys(await chrome.notifications.getAll().catch(() => ({}))).filter((id) => id.startsWith('vl-alert-'));
    for (const id of ids) chrome.notifications.clear(id);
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
    let shown: string[] = [];
    try { const v: unknown = JSON.parse((await chromeKV.get(NOTIFIED_KEY)) ?? '[]'); if (Array.isArray(v)) shown = v.filter((x): x is string => typeof x === 'string'); } catch { /* start again */ }
    const fresh = list.filter((a) => !shown.includes(a.id));
    for (const a of fresh.slice(0, 3)) {
      const who = a.video?.handle ? `@${a.video.handle}` : 'A tracked creator';
      chrome.notifications.create(`vl-alert-${a.id}`, {
        type: 'basic', iconUrl: chrome.runtime.getURL('icon/128.png'), title: `${a.ratio}x usual views`,
        message: `${who}: ${(a.video?.title ?? a.video?.caption ?? 'new post').slice(0, 90)}`, contextMessage: a.libraryName,
      });
    }
    await chromeKV.set(NOTIFIED_KEY, JSON.stringify([...fresh.map((a) => a.id), ...shown].slice(0, 300)));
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
    if (id === 'vl-job-continue') { chrome.notifications.clear(id); await jobs.resume().catch(() => undefined); return; }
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
    if (outcome.ok && outcome.status === 'saved' && read && read.platform !== 'youtube') {
      const c = (await orFallback(chrome.tabs.sendMessage(tabId, { type: 'read-cover', platform_id: read.platform_id }), 3000, null)) as { ok: true; data: CoverSource | null } | null;
      void service.saveCover(outcome.videoId, c?.data ?? { url: read.thumbnail_url });
    }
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
      title: outcome.ok ? (outcome.status === 'queued' ? (navigator.onLine ? 'Saved here, still sending' : 'Saved offline') : 'Saved to Video Library') : "Couldn't save",
      message: outcomeText(outcome),
    });
  }

  function makeMenus() {
    chrome.contextMenus.removeAll(() => {
      chrome.contextMenus.create({ id: 'vl-save', title: 'Save this video to Video Library', contexts: ['page', 'video'], documentUrlPatterns: VIDEO_SITES });
      chrome.contextMenus.create({ id: 'vl-save-link', title: 'Save link to Video Library', contexts: ['link'], targetUrlPatterns: VIDEO_LINK_PATTERNS });
    });
  }

  // Another account signed in, or the login ran out (the service noticed): the count follows the account now signed in
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes[ACCOUNT_KEY]) return;
    if (accountIdOf(changes[ACCOUNT_KEY].oldValue) === accountIdOf(changes[ACCOUNT_KEY].newValue)) return; // only the name changed
    if (changes[ACCOUNT_KEY].newValue == null) void clearBadge(); else void refreshBadge(false);
  });

  chrome.runtime.onInstalled.addListener((details) => {
    makeMenus();
    // Tabs open before this install or update have no page script (or one cut off from the old version): put the new one in
    if (details.reason === 'install' || details.reason === 'update') void injectIntoOpenTabs().catch(() => 0);
    void refreshBadge(false);
    void ensureAlarms(chrome.alarms).catch(() => undefined);
  });
  chrome.runtime.onStartup.addListener(() => {
    // A download cut off by closing Chrome is offered again; it goes on only when you press
    void jobs.startup().then((left) => {
      if (left) chrome.notifications.create('vl-job-continue', { type: 'basic', iconUrl: chrome.runtime.getURL('icon/128.png'), title: 'Continue your downloads?', message: `${left} ${left === 1 ? 'page is' : 'pages are'} left. Press here to go on where it stopped.` });
    }).catch(() => undefined);
    void checkAlerts(false); service.flush().catch(() => undefined); void ensureAlarms(chrome.alarms).catch(() => undefined); });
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
    if (a.name === 'vl-jobs') void jobs.watch();
  });
});
