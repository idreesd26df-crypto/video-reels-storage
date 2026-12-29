import { describe, expect, it, vi } from 'vitest';
import { JSDOM } from 'jsdom';
import { createAutoScroll, SCROLL_DEFAULTS } from '../lib/auto-scroll';
import { fillMissing, NO_DOWNLOADS, signInTab } from '../lib/phone';

const events = () => { const f: ((...a: any[]) => void)[] = []; return { f, addListener: (x: any) => { f.push(x); }, removeListener: (x: any) => { f.splice(f.indexOf(x), 1); } }; };

describe('phone browsers', () => {
  it('fills in what is missing and leaves the rest alone', async () => {
    const mine = { download: vi.fn() };
    const c: any = { downloads: mine, action: { setTitle: 1 }, runtime: {}, tabs: { create: async () => ({ id: 7 }) } };
    fillMissing(c);
    expect(c.downloads).toBe(mine); expect(c.action.setTitle).toBe(1);
    c.contextMenus.onClicked.addListener(() => undefined); c.runtime.onStartup.addListener(() => undefined);
    expect(await c.notifications.getAll()).toEqual({}); expect(await c.windows.create({ url: 'https://a.example/' })).toEqual({ tabs: [{ id: 7 }] });
    expect(fillMissing(c)).toEqual([]);
    const bare: any = {}; fillMissing(bare); await expect(bare.downloads.download()).rejects.toThrow(NO_DOWNLOADS);
  });
  it('goes to the next Short on YouTube for phones with its own Down key', async () => {
    const { window } = new JSDOM('<body></body>', { url: 'https://m.youtube.com/shorts/mAdEuPvid01', pretendToBeVisual: true }); let t = 0; const keys: string[] = [], said: string[] = [];
    Object.defineProperty(window.performance, 'now', { value: () => (t += 1000) }); vi.stubGlobal('KeyboardEvent', window.KeyboardEvent);
    window.document.addEventListener('keydown', (e) => { keys.push(e.key); window.history.pushState({}, '', '/shorts/mAdEuPvid02'); });
    const s = createAutoScroll({ doc: window.document, prefs: () => SCROLL_DEFAULTS, kind: () => 'feed', onState: (x) => { said.push(x.text); } });
    s.start(); await vi.waitFor(() => expect(keys).toEqual(['ArrowDown']), 3000); await new Promise((r) => setTimeout(r, 1800)); s.stop(); vi.unstubAllGlobals();
    expect(said.some((x) => /Waiting/.test(x))).toBe(false);
  });
  it('signs in with Google in a tab: takes only the way back in that tab, and notices it being closed', async () => {
    const BACK = 'https://made-up.chromiumapp.org/';
    const make = () => { const c = { storage: { local: { get: vi.fn() } }, tabs: { create: async () => ({ id: 3 }), remove: vi.fn(async () => undefined), onUpdated: events(), onRemoved: events() } }; return c; };
    const a = make(), p = signInTab(a, 'https://sign.example/', BACK); await Promise.resolve(); await Promise.resolve();
    a.tabs.onUpdated.f[0]!(9, { url: `${BACK}?code=other` }); a.tabs.onUpdated.f[0]!(3, { url: 'https://sign.example/2' }); a.tabs.onUpdated.f[0]!(3, { url: `${BACK}?code=made-up` });
    expect(await p).toBe(`${BACK}?code=made-up`); expect(a.tabs.remove).toHaveBeenCalledWith(3); expect(a.tabs.onUpdated.f).toHaveLength(0);
    const b = make(), q = signInTab(b, 'https://sign.example/', BACK); await Promise.resolve(); await Promise.resolve(); b.tabs.onRemoved.f[0]!(3); await expect(q).rejects.toThrow('cancelled');
  });
});
