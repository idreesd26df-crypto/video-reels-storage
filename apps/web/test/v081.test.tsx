// @vitest-environment jsdom
// v0.8.1: a video link from the extension opened while the app showed another library said "This video is gone".
// Made-up ids and names only.
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

const VIRAL = '11111111-1111-4111-8111-111111111111';
const YT = '33333333-3333-4333-8333-333333333333';
const VID = '22222222-2222-4222-8222-222222222222';

// One controllable answer per query, plus a live-update channel that does nothing
const answers: { resolve: (v: { data: unknown; error: null }) => void; table: string }[] = [];
function chain(table: string): any {
  const q: any = {};
  for (const m of ['select', 'eq', 'order', 'in', 'is', 'limit', 'not']) q[m] = () => q;
  q.maybeSingle = () => new Promise((resolve) => answers.push({ resolve, table }));
  q.then = (ok: (v: unknown) => unknown, bad?: (e: unknown) => unknown) => new Promise((resolve) => answers.push({ resolve, table })).then(ok, bad);
  return q;
}
vi.mock('../src/lib/client', () => ({ sb: () => ({ from: chain, channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel: () => undefined }) }));
const setLibraryId = vi.fn();
const libraries = [{ id: VIRAL, name: 'viral', role: 'owner', outlier_threshold: 3 }, { id: YT, name: 'yt viral', role: 'owner', outlier_threshold: 3 }];
vi.mock('../src/lib/session', () => ({
  useSession: () => ({ userId: 'user-1', library: libraries[0], libraries, setLibraryId }),
  canEdit: () => true,
}));

import { parseHash } from '../src/lib/router';
import { libraryForVideo, startLibrary } from '../src/lib/current-library';
import { useLive } from '../src/lib/data';
import { VideoDrawer } from '../src/pages/VideoDrawer';
import { ToastProvider } from '../src/ui/kit';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
beforeEach(() => { answers.length = 0; setLibraryId.mockClear(); });

describe('links into the app name the library', () => {
  it('reads #/video/<id>?lib=<library> as the video page with its library', () => {
    expect(parseHash(`#/video/${VID}?lib=${YT}`)).toEqual({ parts: ['video', VID], query: { lib: YT } });
    expect(parseHash('#/library')).toEqual({ parts: ['library'], query: {} });
    expect(parseHash('')).toEqual({ parts: [], query: {} });
  });

  it('switches to the library a video is in, only when the member is in it', () => {
    expect(libraryForVideo({ named: YT, libraries, current: VIRAL })).toBe(YT);
    expect(libraryForVideo({ found: YT, libraries, current: VIRAL })).toBe(YT);
    expect(libraryForVideo({ found: VIRAL, libraries, current: VIRAL })).toBeNull();
    expect(libraryForVideo({ named: '99999999-9999-4999-8999-999999999999', libraries, current: VIRAL })).toBeNull();
    expect(libraryForVideo({ libraries, current: VIRAL })).toBeNull();
  });

  it('opens the account library (shared with the extension and phone) before the one this browser remembers', () => {
    expect(startLibrary({ account: YT, stored: VIRAL, libraries })).toBe(YT);
    expect(startLibrary({ account: null, stored: VIRAL, libraries })).toBe(VIRAL);
    expect(startLibrary({ account: 'gone', stored: 'gone', libraries })).toBe(VIRAL);
    expect(startLibrary({ account: null, stored: null, libraries: [] })).toBe('');
  });
});

function mount(node: React.ReactNode) {
  const el = document.createElement('div'); document.body.appendChild(el);
  act(() => { createRoot(el).render(<ToastProvider>{node}</ToastProvider>); });
  return el;
}

describe('video panel', () => {
  it('shows loading, not "gone", while the video is still on its way', async () => {
    const el = mount(<VideoDrawer videoId={VID} onClose={() => undefined} onChanged={() => undefined} />);
    expect(el.textContent).not.toMatch(/gone|not found/i);
  });

  it('a video in another library of the member offers to switch to it instead of saying it is gone', async () => {
    const el = mount(<VideoDrawer videoId={VID} onClose={() => undefined} onChanged={() => undefined} />);
    const video = answers.find((a) => a.table === 'videos')!;
    await act(async () => { video.resolve({ data: { id: VID, library_id: YT, platform: 'youtube', format: 'long', url: 'https://www.youtube.com/watch?v=nowVIDEO222', title: 'Made-up Part 3', video_tags: [], video_stats: [], video_products: [], alerts: [] }, error: null }); });
    expect(el.textContent).not.toMatch(/gone/i);
    expect(el.textContent).toContain('yt viral');
    const btn = Array.from(el.querySelectorAll('button')).find((b) => /switch/i.test(b.textContent ?? ''))!;
    act(() => btn.click());
    expect(setLibraryId).toHaveBeenCalledWith(YT);
  });

  it('says not found only once the library answered that there is no such video', async () => {
    const el = mount(<VideoDrawer videoId={VID} onClose={() => undefined} onChanged={() => undefined} />);
    await act(async () => { answers.find((a) => a.table === 'videos')!.resolve({ data: null, error: null }); });
    expect(el.textContent).toMatch(/not found/i);
  });
});

describe('lists refresh when the app comes back to the front', () => {
  it('loads again on focus (live updates can stop while the tab is in the background), at most every few seconds', async () => {
    const load = vi.fn(async () => 'rows');
    let seen: { loaded: boolean } | null = null;
    function List() { const live = useLive(load, ['videos'], VIRAL); seen = live; return null; }
    const el = document.createElement('div');
    await act(async () => { createRoot(el).render(<List />); });
    expect(load).toHaveBeenCalledTimes(1);
    expect(seen!.loaded).toBe(true);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() + 60_000);
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    expect(load).toHaveBeenCalledTimes(2);
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    expect(load).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });
});
