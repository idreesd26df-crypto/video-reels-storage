import { orFallback } from '@vl/core';
import { friendlyError } from '../../lib/errors';
import type { Msg, Reply } from '../../lib/messages';
import type { CoverSource } from '../../lib/cover';
import { readTab, type TabRead } from '../../lib/detect';
import { chromeTabs } from '../../lib/inject';

/** Asks the background. Errors arrive in plain words (a worker that is restarting, a raw library message). */
export async function ask<T>(msg: Msg): Promise<T> {
  let res: Reply<T> | undefined;
  try { res = (await chrome.runtime.sendMessage(msg)) as Reply<T>; } catch (e) { throw new Error(friendlyError(e)); }
  if (!res?.ok) throw new Error(res?.ok === false ? friendlyError(res.error) : 'No answer from the extension. Close this popup and open it again.');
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

/** The cover of the open TikTok or Instagram video: its picture link, and a still of the video when the page allows one. */
export async function readCover(tabId: number | undefined, platform_id: string): Promise<CoverSource | undefined> {
  if (tabId == null) return undefined;
  const res = await orFallback(chrome.tabs.sendMessage(tabId, { type: 'read-cover', platform_id }), 3000, null) as { ok?: boolean; data?: CoverSource | null } | null;
  return res?.ok ? res.data ?? undefined : undefined;
}
