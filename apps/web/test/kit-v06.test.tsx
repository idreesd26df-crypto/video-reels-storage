// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Drawer, Modal, OfflineBanner, ToastProvider, useToast } from '../src/ui/kit';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
let host: HTMLDivElement;
async function mount(el: React.ReactNode) {
  host = document.createElement('div'); document.body.appendChild(host);
  await act(async () => { root = createRoot(host); root.render(el); });
}
afterEach(async () => { await act(async () => root?.unmount()); host?.remove(); vi.useRealTimers(); });

describe('bug: a live update pulled focus out of the video panel', () => {
  it('keeps focus in a field while the page behind re-renders with a new onClose', async () => {
    let bump: () => void = () => {};
    function Page() {
      const [n, setN] = useState(0);
      bump = () => setN((x) => x + 1);
      return <Drawer title={`Video ${n}`} onClose={() => {}}><input aria-label="Comment" /></Drawer>;
    }
    await mount(<Page />);
    const input = host.querySelector('input')!;
    input.focus();
    await act(async () => bump());
    await act(async () => bump());
    expect(document.activeElement).toBe(input);
  });
  it('Escape closes a dialog opened from the panel, not the panel too', async () => {
    const closeDrawer = vi.fn(), closeModal = vi.fn();
    await mount(<Drawer title="Video" onClose={closeDrawer}><Modal title="Make my version" onClose={closeModal}><input /></Modal></Drawer>);
    await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
    expect(closeModal).toHaveBeenCalledTimes(1);
    expect(closeDrawer).not.toHaveBeenCalled();
  });
});

describe('toasts with Undo', () => {
  it('shows the action and runs it once', async () => {
    const undo = vi.fn();
    let push: ReturnType<typeof useToast> = () => {};
    function Grab() { push = useToast(); return null; }
    await mount(<ToastProvider><Grab /></ToastProvider>);
    await act(async () => push('3 videos archived', 'info', { label: 'Undo', run: undo }));
    const btn = [...host.querySelectorAll('button')].find((b) => b.textContent === 'Undo')!;
    expect(host.textContent).toContain('3 videos archived');
    await act(async () => btn.click());
    expect(undo).toHaveBeenCalledTimes(1);
    expect(host.textContent).not.toContain('3 videos archived');
  });
});

describe('offline banner', () => {
  it('appears when the device goes offline and goes away when it is back', async () => {
    await mount(<OfflineBanner />);
    expect(host.textContent).toBe('');
    await act(async () => { window.dispatchEvent(new Event('offline')); });
    expect(host.textContent).toMatch(/You're offline/);
    await act(async () => { window.dispatchEvent(new Event('online')); });
    expect(host.textContent).toBe('');
  });
});
