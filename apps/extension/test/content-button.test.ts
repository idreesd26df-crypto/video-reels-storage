// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://www.youtube.com/watch?v=NMmadeup0Ab"}
// The page button itself, with chrome.* faked: it must never stay on "Saving…".
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { HOST_ID, NO_ANSWER, OWNER_ATTR, UPDATED } from '../lib/runtime';

type Listener = (msg: any, sender: unknown, reply: (r: unknown) => void) => unknown;

function fakeCtx(runtime: { id?: string }) {
  const onInv: (() => void)[] = [];
  let aborted = false;
  const invalidate = () => { if (!aborted) { aborted = true; onInv.forEach((f) => f()); } };
  const ctx = {
    get isInvalid() { if (!runtime.id) invalidate(); return aborted; },
    get isValid() { return !ctx.isInvalid; },
    onInvalidated: (cb: () => void) => { onInv.push(cb); return () => undefined; },
    setInterval: (h: () => void, ms: number) => { const id = window.setInterval(() => { if (ctx.isValid) h(); }, ms); onInv.push(() => window.clearInterval(id)); return id; },
    setTimeout: (h: () => void, ms: number) => { const id = setTimeout(() => { if (ctx.isValid) h(); }, ms); onInv.push(() => clearTimeout(id)); return id; },
    addEventListener: (t: EventTarget, type: string, h: EventListener) => t.addEventListener(type, h),
    invalidate,
  };
  return ctx;
}

async function start(sendMessage: (m: any) => unknown) {
  const listeners: Listener[] = [];
  const runtime: any = {
    id: 'madeupextensionid',
    getManifest: () => ({ version: '0.5.1' }),
    sendMessage: vi.fn(sendMessage),
    onMessage: { addListener: (l: Listener) => listeners.push(l), removeListener: vi.fn() },
  };
  vi.stubGlobal('chrome', { runtime });
  vi.stubGlobal('defineContentScript', (def: unknown) => def);
  vi.resetModules();
  const def = (await import('../entrypoints/video.content')).default as unknown as { main(ctx: unknown): void };
  const ctx = fakeCtx(runtime);
  def.main(ctx);
  const hosts = () => Array.from(document.querySelectorAll(`[id="${HOST_ID}"]`));
  const host = hosts().find((h) => h.getAttribute(OWNER_ATTR) === document.documentElement.getAttribute(OWNER_ATTR))!;
  const btn = host.shadowRoot!.querySelector('button')!;
  return { runtime, ctx, btn, hosts, listeners, label: () => btn.querySelector('.label')?.textContent ?? '' };
}
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

// Each test starts copies of the script; their timers must not run on into the next test
const realSetInterval = window.setInterval.bind(window);
let started: number[] = [];
beforeEach(() => {
  document.documentElement.removeAttribute(OWNER_ATTR); document.querySelectorAll(`[id="${HOST_ID}"]`).forEach((e) => e.remove());
  history.replaceState({}, '', '/watch?v=NMmadeup0Ab');
  window.setInterval = ((h: TimerHandler, ms?: number) => { const id = realSetInterval(h, ms); started.push(id); return id; }) as typeof window.setInterval;
});
afterEach(() => { vi.useRealTimers(); started.forEach((id) => window.clearInterval(id)); started = []; window.setInterval = realSetInterval as typeof window.setInterval; vi.unstubAllGlobals(); });

describe('page button after the extension was reloaded', () => {
  it('sendMessage throwing "Extension context invalidated" synchronously: offers a page reload, no spinner', async () => {
    const t = await start((m) => { if (m.type === 'save') throw new Error('Extension context invalidated.'); return Promise.resolve({ ok: true, data: null }); });
    t.btn.click();
    await tick(5);
    expect(t.btn.dataset.state).toBe('updated');
    expect(t.label()).toBe(UPDATED);
  });

  it('once chrome.runtime.id is gone, the next click is caught before sending, and the 1-second check shows "updated" by itself', async () => {
    const t = await start(() => Promise.resolve({ ok: true, data: null }));
    t.runtime.id = undefined;
    await tick(1250); // the ctx interval notices; onInvalidated waits 100 ms for a newer copy
    expect(t.btn.dataset.state).toBe('updated');
    expect(t.runtime.onMessage.removeListener).toHaveBeenCalled();
  });

  it('the orphaned reload button hides on pages with no video and comes back on video pages', async () => {
    const t = await start(() => Promise.resolve({ ok: true, data: null }));
    t.runtime.id = undefined;
    await tick(1250);
    expect(t.btn.dataset.state).toBe('updated');
    const host = t.btn.getRootNode() as ShadowRoot;
    history.pushState({}, '', '/feed/subscriptions');
    await tick(1100);
    expect(host.host.isConnected).toBe(false);
    history.pushState({}, '', '/watch?v=NMmadeup0Ab');
    await tick(1100);
    expect(host.host.isConnected).toBe(true);
  });

  it('a newer copy of the script takes over: the old button goes away and only one stays', async () => {
    const old = await start(() => Promise.resolve({ ok: true, data: null }));
    const oldHost = old.hosts()[0]!;
    old.ctx.invalidate(); // WXT tells older copies when a newer one starts
    const fresh = await start(() => Promise.resolve({ ok: true, data: null }));
    await tick(150);
    expect(oldHost.isConnected).toBe(false);
    expect(fresh.hosts()).toHaveLength(1);
    expect(fresh.btn.dataset.state).not.toBe('updated');
  });

  it('a button left by an old version (no owner mark) is removed when it reappears', async () => {
    const t = await start(() => Promise.resolve({ ok: true, data: null }));
    const old = document.createElement('div'); old.id = HOST_ID; document.documentElement.appendChild(old);
    await tick(0);
    expect(old.isConnected).toBe(false);
    expect(t.hosts()).toHaveLength(1);
  });
});

describe('every wait ends', () => {
  it('no answer to a save: error with "click to retry" after the guard time', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    const t = await start((m) => m.type === 'save' ? new Promise(() => {}) : Promise.resolve({ ok: true, data: null }));
    t.btn.click();
    await vi.advanceTimersByTimeAsync(10);
    expect(t.btn.dataset.state).toBe('busy');
    await vi.advanceTimersByTimeAsync(30_000);
    expect(t.btn.dataset.state).toBe('err');
    expect(t.label()).toContain(NO_ANSWER);
    expect(t.label()).toContain('click to retry');
  });

  it('"Saving…" started by the shortcut with no result afterwards also ends in an error', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    const t = await start(() => Promise.resolve({ ok: true, data: null }));
    const reply = vi.fn();
    t.listeners.forEach((l) => l({ type: 'show-busy' }, {}, reply));
    expect(t.btn.dataset.state).toBe('busy');
    expect(reply).toHaveBeenCalledWith({ ok: true });
    await vi.advanceTimersByTimeAsync(33_000);
    expect(t.btn.dataset.state).toBe('err');
  });

  it('a save that answers shows Saved and replies to the background', async () => {
    const t = await start((m) => Promise.resolve(m.type === 'save'
      ? { ok: true, data: { ok: true, status: 'saved', libraryName: 'Made Up Library', videoId: 'v1', libraryId: 'l1', canEdit: true } }
      : { ok: true, data: null }));
    t.btn.click();
    await tick(5);
    expect(t.btn.dataset.state).toBe('ok');
    expect(t.label()).toBe('Saved to Made Up Library · Open');
    const sent = t.runtime.sendMessage.mock.calls.find((c: any[]) => c[0].type === 'save')![0];
    expect(sent.request.read).toMatchObject({ platform: 'youtube', platform_id: 'NMmadeup0Ab' });
  });

  it('read-page answers the popup', async () => {
    const t = await start(() => Promise.resolve({ ok: true, data: null }));
    const reply = vi.fn();
    t.listeners.forEach((l) => l({ type: 'read-page' }, {}, reply));
    expect(reply.mock.calls[0]![0]).toMatchObject({ ok: true, data: { platform: 'youtube', platform_id: 'NMmadeup0Ab' } });
  });
});
