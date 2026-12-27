// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { askExtension, claimPage, contextAlive, HOST_ID, isInvalidated, NO_ANSWER, OWNER_ATTR, ownsPage, removeStaleButtons, saveOutcomeFrom } from '../lib/runtime';

const never = () => new Promise<never>(() => {});

describe('a page script cut off from its extension is noticed', () => {
  it('contextAlive: false once chrome.runtime.id is gone or reading it throws', () => {
    expect(contextAlive(() => ({ id: 'madeupextensionid' }))).toBe(true);
    expect(contextAlive(() => ({ id: undefined }))).toBe(false);
    expect(contextAlive(() => undefined)).toBe(false);
    expect(contextAlive(() => { throw new Error('Extension context invalidated.'); })).toBe(false);
  });
  it('isInvalidated matches Chrome\'s message only', () => {
    expect(isInvalidated(new Error('Extension context invalidated.'))).toBe(true);
    expect(isInvalidated('Error: Extension context invalidated.')).toBe(true);
    expect(isInvalidated(new Error('Could not establish connection. Receiving end does not exist.'))).toBe(false);
    expect(isInvalidated(new Error('Failed to fetch'))).toBe(false);
  });
});

describe('askExtension always settles', () => {
  it('answer', async () => {
    expect(await askExtension(async () => ({ ok: true, data: 1 }), { type: 'x' }, 50)).toEqual({ kind: 'answer', value: { ok: true, data: 1 } });
  });
  it('sendMessage throwing synchronously (the bug that left the button on "Saving…")', async () => {
    expect(await askExtension(() => { throw new Error('Extension context invalidated.'); }, {}, 50)).toEqual({ kind: 'orphaned' });
  });
  it('promise rejecting with the invalidated message', async () => {
    expect(await askExtension(() => Promise.reject(new Error('Extension context invalidated.')), {}, 50)).toEqual({ kind: 'orphaned' });
  });
  it('no promise back (orphaned runtimes may return undefined)', async () => {
    expect(await askExtension(() => undefined, {}, 50)).toEqual({ kind: 'orphaned' });
  });
  it('never answers: timeout', async () => {
    const t0 = Date.now();
    expect(await askExtension(() => never(), {}, 40)).toEqual({ kind: 'timeout' });
    expect(Date.now() - t0).toBeLessThan(400);
  });
  it('any failure once the extension is gone is "orphaned" (e.g. chrome.runtime itself undefined)', async () => {
    const gone = () => false;
    expect(await askExtension(() => { throw new TypeError("Cannot read properties of undefined (reading 'sendMessage')"); }, {}, 50, gone)).toEqual({ kind: 'orphaned' });
    expect(await askExtension(() => never(), {}, 30, gone)).toEqual({ kind: 'orphaned' });
    expect(await askExtension(() => Promise.reject(new Error('x')), {}, 30, () => true)).toEqual({ kind: 'error', error: 'x' });
  });
  it('other errors are errors (retry), not "orphaned"', async () => {
    expect(await askExtension(() => Promise.reject(new Error('The message port closed before a response was received.')), {}, 50))
      .toEqual({ kind: 'error', error: 'The message port closed before a response was received.' });
  });
});

describe('what the page button shows after asking', () => {
  it('maps every result to a state that ends', () => {
    const saved = { ok: true as const, status: 'saved' as const, libraryName: 'Made Up', videoId: 'v1', libraryId: 'l1', canEdit: true };
    expect(saveOutcomeFrom({ kind: 'answer', value: { ok: true, data: saved } })).toEqual(saved);
    expect(saveOutcomeFrom({ kind: 'answer', value: { ok: false, error: 'Sign in first' } })).toEqual({ ok: false, error: 'Sign in first' });
    expect(saveOutcomeFrom({ kind: 'answer', value: undefined })).toEqual({ ok: false, error: 'No answer from the extension' });
    expect(saveOutcomeFrom({ kind: 'timeout' })).toEqual({ ok: false, error: NO_ANSWER });
    expect(saveOutcomeFrom({ kind: 'error', error: 'boom' })).toEqual({ ok: false, error: 'boom' });
    expect(saveOutcomeFrom({ kind: 'orphaned' })).toBeNull();
  });
});

describe('only one page button, even after the script is put in again', () => {
  afterEach(() => { document.documentElement.removeAttribute(OWNER_ATTR); document.querySelectorAll(`[id="${HOST_ID}"]`).forEach((e) => e.remove()); });
  const addHost = (owner?: string) => { const h = document.createElement('div'); h.id = HOST_ID; if (owner) h.setAttribute(OWNER_ATTR, owner); document.documentElement.appendChild(h); return h; };

  it('the newest copy removes buttons from older copies (old versions have no owner mark)', () => {
    addHost(); addHost('old-token');
    claimPage(document.documentElement, 'new-token');
    const mine = addHost('new-token');
    expect(removeStaleButtons(document.documentElement, 'new-token')).toBe(2);
    expect(Array.from(document.querySelectorAll(`[id="${HOST_ID}"]`))).toEqual([mine]);
  });
  it('a superseded copy removes nothing (so two copies never fight)', () => {
    claimPage(document.documentElement, 'new-token');
    addHost('new-token');
    expect(ownsPage(document.documentElement, 'old-token')).toBe(false);
    expect(removeStaleButtons(document.documentElement, 'old-token')).toBe(0);
    expect(document.querySelectorAll(`[id="${HOST_ID}"]`)).toHaveLength(1);
  });
  it('a missing owner mark (a site rewrote <html> attributes) is claimed back, not read as "taken over"', () => {
    claimPage(document.documentElement, 'mine');
    document.documentElement.removeAttribute(OWNER_ATTR);
    expect(ownsPage(document.documentElement, 'mine')).toBe(true);
    expect(document.documentElement.getAttribute(OWNER_ATTR)).toBe('mine');
  });
  it('an old version re-adding its button on navigation is removed again by the owner', async () => {
    claimPage(document.documentElement, 'new-token');
    addHost('new-token');
    const obs = new MutationObserver(() => removeStaleButtons(document.documentElement, 'new-token'));
    obs.observe(document.documentElement, { childList: true });
    addHost(); // what 0.5.0 does after a page change
    await new Promise((r) => setTimeout(r, 0));
    obs.disconnect();
    expect(document.querySelectorAll(`[id="${HOST_ID}"]`)).toHaveLength(1);
    expect(document.querySelector(`[id="${HOST_ID}"]`)?.getAttribute(OWNER_ATTR)).toBe('new-token');
  });
});

describe('putting the page script into open tabs', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  it('on install/update: every open video tab except unloaded ones; failures are skipped', async () => {
    const executeScript = vi.fn(async ({ target }: { target: { tabId: number } }) => { if (target.tabId === 3) throw new Error('Cannot access'); return []; });
    const query = vi.fn(async () => [{ id: 1 }, { id: 2, discarded: true }, { id: 3 }, { id: 4, status: 'unloaded' }, { id: 5 }, {}]);
    vi.stubGlobal('chrome', {
      runtime: { getManifest: () => ({ content_scripts: [{ matches: ['https://www.youtube.com/*'], js: ['content-scripts/video.js'] }] }) },
      tabs: { query }, scripting: { executeScript },
    });
    const { injectIntoOpenTabs, injectInto } = await import('../lib/inject');
    expect(await injectIntoOpenTabs()).toBe(2);
    expect(query).toHaveBeenCalledWith({ url: ['https://www.youtube.com/*'] });
    expect(executeScript.mock.calls.map((c) => c[0].target.tabId)).toEqual([1, 3, 5]);
    expect(executeScript).toHaveBeenCalledWith({ target: { tabId: 1 }, files: ['content-scripts/video.js'] });
    await injectInto(9);
    expect(executeScript).toHaveBeenLastCalledWith({ target: { tabId: 9 }, files: ['content-scripts/video.js'] });
  });
  it('a build with no page script injects nothing', async () => {
    vi.stubGlobal('chrome', { runtime: { getManifest: () => ({}) }, tabs: { query: vi.fn() }, scripting: { executeScript: vi.fn() } });
    const { injectIntoOpenTabs, injectInto } = await import('../lib/inject');
    expect(await injectIntoOpenTabs()).toBe(0);
    await expect(injectInto(1)).rejects.toThrow();
  });
});
