// 0.18.0: phone browsers that run Chrome extensions (Vivaldi on Android, Orion on iPhone) lack some of Chrome's functions.
// Without these stand-ins the background part stops at the first missing one, and nothing answers.

/** What saveFile answers there; the page then saves the file itself. */
export const NO_DOWNLOADS = 'No downloads here';

type Api = Record<string, any>;
const never = { addListener: () => undefined };

/** Fills in only what is missing. In Chrome on a computer nothing is, so nothing changes. */
export function fillMissing(c: Api): string[] {
  const added: string[] = [];
  const add = (on: Api | undefined, name: string, value: unknown) => { if (on && !on[name]) { try { on[name] = value; added.push(name); } catch { /* read only */ } } };
  add(c, 'contextMenus', { removeAll: () => undefined, create: () => undefined, onClicked: never });
  add(c, 'commands', { onCommand: never });
  add(c, 'notifications', { create: () => undefined, clear: () => undefined, getAll: async () => ({}), onClicked: never });
  add(c, 'alarms', { get: async () => undefined, create: () => undefined, onAlarm: never });
  add(c, 'downloads', { download: async () => { throw new Error(NO_DOWNLOADS); } });
  add(c, 'windows', { create: async ({ url }: { url: string }) => ({ tabs: [await c.tabs.create({ url })] }) });
  for (const f of ['setBadgeText', 'setBadgeBackgroundColor', 'setTitle']) add(c.action, f, async () => undefined);
  for (const e of ['onMessageExternal', 'onStartup']) add(c.runtime, e, never);
  return added;
}

/** Google sign-in without chrome.identity: an ordinary tab, until it comes back to the extension's own address. */
export function signInTab(c: Api, url: string, back: string): Promise<string> {
  return new Promise((done, fail) => {
    let id: number | undefined;
    // The browser stops an idle background part after 30 seconds; typing a password takes longer
    const awake = setInterval(() => { void c.storage.local.get('vl-awake'); }, 20_000);
    const end = () => { clearInterval(awake); c.tabs.onUpdated.removeListener(moved); c.tabs.onRemoved.removeListener(gone); };
    const moved = (tab: number, info: { url?: string }) => { if (tab === id && info.url?.startsWith(back)) { end(); void Promise.resolve(c.tabs.remove(tab)).catch(() => undefined); done(info.url); } };
    const gone = (tab: number) => { if (tab === id) { end(); fail(new Error('cancelled')); } };
    c.tabs.onUpdated.addListener(moved); c.tabs.onRemoved.addListener(gone);
    Promise.resolve(c.tabs.create({ url })).then((t: { id?: number }) => { id = t.id; }, (e: unknown) => { end(); fail(e as Error); });
  });
}
