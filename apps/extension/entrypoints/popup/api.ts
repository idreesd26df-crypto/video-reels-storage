import { orFallback } from '@vl/core';
import type { Msg, Reply } from '../../lib/messages';
import { readTab, type TabRead } from '../../lib/detect';
import { chromeTabs } from '../../lib/inject';

export async function ask<T>(msg: Msg): Promise<T> {
  const res = (await chrome.runtime.sendMessage(msg)) as Reply<T>;
  if (!res?.ok) throw new Error(res?.ok === false ? res.error : 'No answer from the extension');
  return res.data;
}

/**
 * The video in the active tab: from the page script if it answers quickly, else after putting the script in again,
 * else from the tab's address alone (so a video page never shows "No video" because the script is missing).
 */
export function readActiveTab(): Promise<TabRead> {
  return readTab(chromeTabs).catch(() => ({ read: null, via: 'none' as const }));
}

/** YouTube captions from the page, if the video has them. */
export async function readTranscript(tabId: number | undefined): Promise<string | undefined> {
  if (tabId == null) return undefined;
  const res = await orFallback(chrome.tabs.sendMessage(tabId, { type: 'read-transcript' }), 6000, null);
  return res?.ok && typeof res.data === 'string' ? res.data : undefined;
}
