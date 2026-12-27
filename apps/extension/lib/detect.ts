// Finds the video in the open tab. Kept free of chrome.* so it can be tested with fakes.
import { orFallback, pickReader, type ReadResult } from '@vl/core';
import { parseVideoLink } from '../../../supabase/functions/_shared/links';
export { extractVideoLinks } from '../../../supabase/functions/_shared/links';

/** What the page itself shows can't be read from the address alone; the server fills these in after the save. */
const UNREAD = ['title', 'caption', 'stats'];

/** The video a page address points to (watch, Shorts, youtu.be, m.youtube, TikTok /video/, Instagram /reel/ and /p/), or null. */
export function readFromUrl(url: string | null | undefined): ReadResult | null {
  const v = parseVideoLink(url);
  if (!v) return null;
  return {
    platform: v.platform, platform_id: v.platform_id, format: v.format, url: v.url,
    // YouTube's thumbnail address is known from the id; TikTok and Instagram ones aren't
    thumbnail_url: v.platform === 'youtube' ? `https://i.ytimg.com/vi/${v.platform_id}/hqdefault.jpg` : undefined,
    unread_fields: UNREAD,
  };
}

/** True when the address is a page the content script reads (or one the address parser knows). */
export function isVideoAddress(url: string | null | undefined): boolean {
  if (!url) return false;
  if (readFromUrl(url)) return true;
  try { return pickReader(new URL(url)) !== null; } catch { return false; }
}

export interface TabAccess {
  /** The active tab of the current window. */
  activeTab(): Promise<{ id?: number; url?: string } | undefined>;
  /** chrome.tabs.sendMessage to the tab's content script. */
  send(tabId: number, msg: unknown): Promise<unknown>;
  /** Puts the content script into the tab again (chrome.scripting.executeScript). */
  inject(tabId: number): Promise<unknown>;
}

export interface TabRead {
  read: ReadResult | null;
  /** page: the content script read it; url: from the address alone; none: not a video page. */
  via: 'page' | 'url' | 'none';
  tabId?: number;
  url?: string;
}

/** How long the popup waits for the content script, before and after putting it in again. */
export const READ_TIMEOUTS = { answer: 800, inject: 2000 };

type PageAnswer = { ok: true; data: ReadResult | null } | null;

/**
 * Reads the open tab without ever relying on the content script alone:
 * 1. the address says whether it's a video page (and which one);
 * 2. the content script's richer details are used if it answers in time;
 * 3. no answer (e.g. the extension was reloaded and the tab wasn't): put the script in again and ask once more;
 * 4. still nothing: the address alone, so Save always works on a video page.
 */
export async function readTab(tabs: TabAccess, t = READ_TIMEOUTS): Promise<TabRead> {
  const tab = await tabs.activeTab().catch(() => undefined);
  return readTabOf(tabs, tab, t);
}

/** Like readTab, for a tab already known (the keyboard shortcut and the right-click menu name theirs). */
export async function readTabOf(tabs: TabAccess, tab: { id?: number; url?: string } | undefined, t = READ_TIMEOUTS): Promise<TabRead> {
  if (tab?.id == null) return { read: null, via: 'none' };
  const { id, url } = tab;
  const fromUrl = readFromUrl(url);
  if (!isVideoAddress(url)) return { read: null, via: 'none', tabId: id, url };

  const ask = () => orFallback(Promise.resolve().then(() => tabs.send(id, { type: 'read-page' })), t.answer, null) as Promise<PageAnswer>;
  let answer = await ask();
  if (!answer?.ok) {
    const injected = await orFallback(Promise.resolve().then(() => tabs.inject(id)).then(() => true), t.inject, false);
    if (injected) answer = await ask();
  }
  const page = answer?.ok ? answer.data : null;
  // The page's own details, unless it still shows the previous video (sites that swap pages without reloading)
  if (page && (!fromUrl || (page.platform === fromUrl.platform && page.platform_id === fromUrl.platform_id))) return { read: page, via: 'page', tabId: id, url };
  if (fromUrl) return { read: fromUrl, via: 'url', tabId: id, url };
  return { read: null, via: 'none', tabId: id, url };
}
