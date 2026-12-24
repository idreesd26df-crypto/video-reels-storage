import { Service } from '../lib/service';
import { QueueDB } from '../lib/queue';
import { chromeKV } from '../lib/storage';
import { makeClient } from '../lib/supabase';
import type { Msg, SaveOutcome } from '../lib/messages';
import type { ReadResult } from '@vl/core';

export default defineBackground(() => {
  const service = new Service(chromeKV, new QueueDB(), makeClient);

  chrome.runtime.onMessage.addListener((msg: Msg, _sender, reply) => {
    service.handle(msg)
      .then((data) => reply({ ok: true, data }))
      .catch((e: unknown) => reply({ ok: false, error: e instanceof Error ? e.message : String(e) }));
    return true; // answer asynchronously
  });

  async function quickSave(tabId: number) {
    const res = (await chrome.tabs.sendMessage(tabId, { type: 'read-page' }).catch(() => null)) as
      | { ok: true; data: ReadResult | null } | null;
    const read = res?.ok ? res.data : null;
    const outcome: SaveOutcome = read ? await service.save({ read }) : { ok: false, error: 'No supported video on this page' };
    chrome.tabs.sendMessage(tabId, { type: 'show-result', outcome }).catch(() => undefined);
  }

  chrome.runtime.onInstalled.addListener(() => {
    chrome.contextMenus.create({
      id: 'vl-save', title: 'Save video to library', contexts: ['page', 'video', 'link'],
      documentUrlPatterns: ['https://www.youtube.com/*', 'https://m.youtube.com/*', 'https://www.tiktok.com/*', 'https://www.instagram.com/*'],
    });
    chrome.alarms.create('vl-flush', { periodInMinutes: 1 });
  });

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
  });
});
