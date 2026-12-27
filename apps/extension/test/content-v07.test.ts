// @vitest-environment jsdom
// @vitest-environment-options {"url": "https://www.youtube.com/watch?v=NMmadeup0Ab"}
// v0.7 page button extras: the quick tag panel after a save, and Track on creator profiles. chrome.* faked; made-up data.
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
    getManifest: () => ({ version: '0.7.0' }),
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


const SAVED = { ok: true, data: { ok: true, status: 'saved', libraryName: 'Made Up Library', videoId: '22222222-2222-4222-8222-222222222222', libraryId: '11111111-1111-4111-8111-111111111111', canEdit: true } };
const EXTRAS = { ok: true, data: { folders: [{ id: 'f1', name: 'Kitchen', parent_id: null }], tags: [{ id: 't1', kind: 'hook', name: 'pov' }, { id: 't2', kind: 'format', name: 'demo' }] } };

describe('quick tag and note after the instant save', () => {
  it('saves first, then offers "+ Tag & note"; Done sends only the picked changes', async () => {
    const t = await start((m) => Promise.resolve(m.type === 'save' ? SAVED : m.type === 'library-extras' ? EXTRAS : m.type === 'patch-video' ? { ok: true, data: { tags: 1, notes: true, folder: false } } : { ok: true, data: null }));
    const root = t.btn.getRootNode() as ShadowRoot;
    const tagBtn = root.querySelector<HTMLButtonElement>('.tagbtn')!;
    expect(tagBtn.hidden).toBe(true);
    t.btn.click();
    await tick(5);
    expect(t.btn.dataset.state).toBe('ok');
    expect(tagBtn.hidden).toBe(false);
    tagBtn.click();
    await tick(5);
    const panel = root.querySelector<HTMLElement>('.panel')!;
    expect(panel.getAttribute('role')).toBe('dialog');
    const chips = [...panel.querySelectorAll<HTMLButtonElement>('.chip')];
    expect(chips.map((c) => c.textContent)).toEqual(['pov', 'demo']);
    chips[0]!.click();
    panel.querySelector('textarea')!.value = 'Try it with the made-up blender';
    panel.querySelector<HTMLButtonElement>('.done')!.click();
    await tick(5);
    const sent = t.runtime.sendMessage.mock.calls.find((c: any[]) => c[0].type === 'patch-video')![0];
    expect(sent.patch).toEqual({ video_id: '22222222-2222-4222-8222-222222222222', library_id: '11111111-1111-4111-8111-111111111111', tags: [{ kind: 'hook', name: 'pov' }], notes: 'Try it with the made-up blender' });
    expect(root.querySelector('.panel')).toBeNull();
    expect(t.label()).toBe('Added 1 tag, note');
    // The save itself went first, untouched by the panel
    const order = t.runtime.sendMessage.mock.calls.map((c: any[]) => c[0].type).filter((x: string) => ['save', 'patch-video'].includes(x));
    expect(order).toEqual(['save', 'patch-video']);
  });

  it('keeps the panel open with the reason when adding fails, and Esc closes it', async () => {
    const t = await start((m) => Promise.resolve(m.type === 'save' ? SAVED : m.type === 'library-extras' ? EXTRAS : m.type === 'patch-video' ? { ok: false, error: 'made-up refusal' } : { ok: true, data: null }));
    const root = t.btn.getRootNode() as ShadowRoot;
    t.btn.click(); await tick(5);
    root.querySelector<HTMLButtonElement>('.tagbtn')!.click(); await tick(5);
    const panel = root.querySelector<HTMLElement>('.panel')!;
    panel.querySelector<HTMLButtonElement>('.chip')!.click();
    panel.querySelector<HTMLButtonElement>('.done')!.click(); await tick(5);
    expect(panel.querySelector('.msg')!.textContent).toContain('made-up refusal');
    expect(root.querySelector('.panel')).not.toBeNull();
    const seen: string[] = [];
    const onDoc = (e: KeyboardEvent) => seen.push(e.key);
    document.addEventListener('keydown', onDoc);
    panel.querySelector('textarea')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', bubbles: true, composed: true }));
    expect(seen).toEqual([]); // typing in the panel never reaches the site's own shortcuts
    panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    document.removeEventListener('keydown', onDoc);
    expect(root.querySelector('.panel')).toBeNull();
  });

  it('offers the panel for a video that was already in the library', async () => {
    const t = await start((m) => Promise.resolve(m.type === 'lookup'
      ? { ok: true, data: { videoId: '22222222-2222-4222-8222-222222222222', libraryId: '11111111-1111-4111-8111-111111111111', libraryName: 'Made Up Library', savedBy: 'Friend', savedAt: '2026-12-01T00:00:00Z', mine: false } }
      : { ok: true, data: null }));
    await tick(5);
    expect(t.btn.dataset.state).toBe('known');
    expect((t.btn.getRootNode() as ShadowRoot).querySelector<HTMLButtonElement>('.tagbtn')!.hidden).toBe(false);
  });
});

describe('Track on creator profiles', () => {
  it('shows "Track @name" on a channel page and tracks it on click', async () => {
    history.replaceState({}, '', '/@MadeUpChef/videos');
    const t = await start((m) => Promise.resolve(m.type === 'track-account'
      ? { ok: true, data: { ok: true, accountId: 'a1', platform: 'youtube', handle: '@madeupchef', libraryName: 'Made Up Library' } }
      : m.type === 'account-status' ? { ok: true, data: { platform: 'youtube', handle: '@madeupchef', accountId: null, tracked: false, lastError: null } } : { ok: true, data: null }));
    await tick(5);
    expect(t.btn.dataset.mode).toBe('track');
    expect(t.label()).toBe('Track @madeupchef');
    t.btn.click(); await tick(5);
    const sent = t.runtime.sendMessage.mock.calls.find((c: any[]) => c[0].type === 'track-account')![0];
    expect(sent.url).toContain('/@MadeUpChef/videos');
    expect(t.label()).toBe('Tracking in Made Up Library');
    expect(t.runtime.sendMessage.mock.calls.some((c: any[]) => c[0].type === 'save')).toBe(false);
  });

  it('says when the creator is already tracked, and opens Competitors on click', async () => {
    history.replaceState({}, '', '/@madeupchef');
    const t = await start((m) => Promise.resolve(m.type === 'account-status' ? { ok: true, data: { platform: 'youtube', handle: '@madeupchef', accountId: 'a1', tracked: true, lastError: null } } : { ok: true, data: null }));
    await tick(5);
    expect(t.label()).toBe('Tracked in Competitors');
    t.btn.click(); await tick(5);
    expect(t.runtime.sendMessage.mock.calls.find((c: any[]) => c[0].type === 'open-web')![0]).toEqual({ type: 'open-web', path: '#/accounts' });
  });

  it('hides the Track button when it is turned off in Settings', async () => {
    history.replaceState({}, '', '/@madeupchef');
    const t = await start((m) => Promise.resolve(m.type === 'get-prefs' ? { ok: true, data: { badge: 'both', quickPanel: true, trackButton: false } } : { ok: true, data: null }));
    await tick(5);
    expect((t.btn.getRootNode() as ShadowRoot).host.isConnected).toBe(false);
  });
});
