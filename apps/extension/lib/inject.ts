// Putting the page script into tabs that were open before the extension was installed, reloaded or updated.
// Chrome doesn't do this by itself, so without it those tabs have no Save button and the popup can't read them.
import type { TabAccess } from './detect';

/** The content script's files and pages, from the built manifest (WXT names the files). */
export function contentScript(): { files: string[]; matches: string[] } | null {
  const cs = chrome.runtime.getManifest().content_scripts?.[0];
  return cs?.js?.length ? { files: cs.js, matches: cs.matches ?? [] } : null;
}

export async function injectInto(tabId: number): Promise<void> {
  const cs = contentScript();
  if (!cs) throw new Error('No page script in this build');
  await chrome.scripting.executeScript({ target: { tabId }, files: cs.files });
}

/** Every open video-site tab gets the current page script; tabs Chrome has unloaded are skipped (they load it when opened). */
export async function injectIntoOpenTabs(): Promise<number> {
  const cs = contentScript();
  if (!cs || !cs.matches.length) return 0;
  const tabs = await chrome.tabs.query({ url: cs.matches });
  const results = await Promise.all(tabs.map((t) => (t.id != null && !t.discarded && t.status !== 'unloaded'
    ? chrome.scripting.executeScript({ target: { tabId: t.id }, files: cs.files }).then(() => 1, () => 0)
    : Promise.resolve(0))));
  return results.reduce<number>((a, b) => a + b, 0);
}

/** The real tabs API for readTab. */
export const chromeTabs: TabAccess = {
  activeTab: async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0],
  send: (tabId, msg) => chrome.tabs.sendMessage(tabId, msg),
  inject: injectInto,
};
