import { Service } from '../lib/service';
import { QueueDB } from '../lib/queue';
import { chromeKV } from '../lib/storage';
import { makeClient } from '../lib/supabase';
import { BUILT_IN } from '../lib/built-in';
import type { Msg, SaveOutcome } from '../lib/messages';
import type { ReadResult } from '@vl/core';

export default defineBackground(() => {
  const service = new Service(chromeKV, new QueueDB(), makeClient, undefined, {
    redirectUrl: () => chrome.identity.getRedirectURL(),
    open: async (url) => {
      const done = await chrome.identity.launchWebAuthFlow({ url, interactive: true });
      if (!done) throw new Error('cancelled');
      return done;
    },
  }, undefined, BUILT_IN);

  chrome.runtime.onMessage.addListener((msg: Msg, _sender, reply) => {
    service.handle(msg)
      .then((data) => {
        reply({ ok: true, data });
        if (msg.type === 'alerts' && Array.isArray(data)) void chrome.action.setBadgeText({ text: data.length ? String(Math.min(data.length, 99)) : '' });
        if (msg.type === 'mark-alerts-read' || msg.type === 'sign-in' || msg.type === 'sign-in-google' || msg.type === 'profile-snapshot') void checkAlerts(false);
        if (msg.type === 'sign-out' || msg.type === 'disconnect' || msg.type === 'use-other-library') void chrome.action.setBadgeText({ text: '' });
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

  async function quickSave(tabId: number) {
    const res = (await chrome.tabs.sendMessage(tabId, { type: 'read-page' }).catch(() => null)) as
      | { ok: true; data: ReadResult | null } | null;
    const read = res?.ok ? res.data : null;
    const t = read?.platform === 'youtube'
      ? ((await chrome.tabs.sendMessage(tabId, { type: 'read-transcript' }).catch(() => null)) as { ok: true; data: string | null } | null)?.data ?? undefined
      : undefined;
    const outcome: SaveOutcome = read ? await service.save({ read, transcript: t }) : { ok: false, error: 'No supported video on this page' };
    chrome.tabs.sendMessage(tabId, { type: 'show-result', outcome }).catch(() => undefined);
  }

  chrome.runtime.onInstalled.addListener(() => {
    chrome.contextMenus.create({
      id: 'vl-save', title: 'Save video to library', contexts: ['page', 'video', 'link'],
      documentUrlPatterns: ['https://www.youtube.com/*', 'https://m.youtube.com/*', 'https://www.tiktok.com/*', 'https://www.instagram.com/*'],
    });
    chrome.alarms.create('vl-flush', { periodInMinutes: 1 });
    chrome.alarms.create('vl-alerts', { periodInMinutes: 30, delayInMinutes: 1 });
  });
  chrome.runtime.onStartup.addListener(() => { void checkAlerts(false); });

  chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (info.menuItemId === 'vl-save' && tab?.id) void quickSave(tab.id);
  });

  chrome.commands.onCommand.addListener(async (command) => {
    if (command !== 'quick-save') return;
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id) void quickSave(tab.id);
  });

  // Retry saves made while offline.
  chrome.alarms.onAlarm.addListener((a) => {
    if (a.name === 'vl-flush') service.flush().catch(() => undefined);
    if (a.name === 'vl-alerts') void checkAlerts(true);
  });
});
