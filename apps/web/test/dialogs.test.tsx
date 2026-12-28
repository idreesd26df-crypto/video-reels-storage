// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { DialogProvider, Drawer, thumbSources, useDialog } from '../src/ui/kit';
import { videoTitle } from '../src/lib/model';
import { postTitle } from '../src/lib/creators';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
let host: HTMLDivElement;
let dialog: ReturnType<typeof useDialog>;
function Grab() { dialog = useDialog(); return null; }
async function mount(el: React.ReactNode) {
  host = document.createElement('div'); document.body.appendChild(host);
  await act(async () => { root = createRoot(host); root.render(el); });
}
const button = (t: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === t)!;
const escape = () => act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
afterEach(async () => { await act(async () => root?.unmount()); host?.remove(); });

describe('questions in the app, not in browser pop-ups', () => {
  it('confirm answers true on the button and false on Cancel or Escape', async () => {
    await mount(<DialogProvider><Grab /></DialogProvider>);
    for (const [close, want] of [[() => act(async () => button('Delete').click()), true], [() => act(async () => button('Cancel').click()), false], [escape, false]] as const) {
      let answer!: Promise<boolean>;
      await act(async () => { answer = dialog.confirm({ title: 'Delete this video?', ok: 'Delete', danger: true }); });
      expect(document.activeElement).toBe(button('Cancel')); // Enter must not delete by accident
      await close();
      expect(await answer).toBe(want);
      expect(host.querySelector('[role=dialog]')).toBeNull();
    }
  });
  it('a typed name must match before a library can be deleted', async () => {
    await mount(<DialogProvider><Grab /></DialogProvider>);
    let answer!: Promise<string | null>;
    await act(async () => { answer = dialog.ask({ title: 'Delete?', label: 'Name', match: 'My library', ok: 'Delete library', danger: true }); });
    const type = (v: string) => act(async () => {
      const i = host.querySelector('input')!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(i, v);
      i.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await type('my lib');
    expect(button('Delete library').disabled).toBe(true);
    await type('My library');
    await act(async () => button('Delete library').click());
    expect(await answer).toBe('My library');
  });
  it('Escape closes only the question, not the panel under it', async () => {
    const closePanel = vi.fn();
    await mount(<DialogProvider><Grab /><Drawer title="Video" onClose={closePanel}><input /></Drawer></DialogProvider>);
    await act(async () => { void dialog.confirm({ title: 'Delete?', ok: 'Delete' }); });
    await escape();
    expect(closePanel).not.toHaveBeenCalled();
    await escape();
    expect(closePanel).toHaveBeenCalledTimes(1);
  });
});

describe('a video without a title', () => {
  it('is never called by its raw id', () => {
    const v = { platform: 'tiktok' as const, title: null, caption: null, accounts: null };
    expect(videoTitle(v)).toBe('TikTok video (no title yet)');
    expect(videoTitle({ ...v, accounts: { handle: 'shop_demo', display_name: null } })).toBe('TikTok video by @shop_demo');
    expect(videoTitle({ ...v, caption: 'Best gadget' })).toBe('Best gadget');
    const reel = { platform: 'instagram' as const, title: null, caption: null, published_at: '2026-01-15T12:00:00Z' };
    expect(postTitle(reel)).toMatch(/^Reel from .*2026/);
    expect(postTitle({ ...reel, published_at: null })).toBe('Reel (no title yet)');
    expect(postTitle({ ...reel, caption: ' Best gadget ' })).toBe('Best gadget');
  });
});

describe('large thumbnails', () => {
  it('try a YouTube picture without black bars first, then the stored one', () => {
    const hq = 'https://i.ytimg.com/vi/abcDEF12345/hqdefault.jpg';
    expect(thumbSources(hq, 'short')).toEqual(['https://i.ytimg.com/vi/abcDEF12345/oardefault.jpg', hq]);
    expect(thumbSources(hq, 'long')).toEqual(['https://i.ytimg.com/vi/abcDEF12345/hq720.jpg', hq]);
    expect(thumbSources(hq)).toEqual([hq]);
    expect(thumbSources('https://cdn.example.com/a.jpg', 'short')).toEqual(['https://cdn.example.com/a.jpg']);
    expect(thumbSources(null, 'short')).toEqual([]);
  });
});
