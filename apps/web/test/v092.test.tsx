// @vitest-environment jsdom
// 0.9.2: typed notes survive closing the panel, a double press posts one comment, a mistyped link says so.
// Made-up ids and names only.
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

const LIB = '11111111-1111-4111-8111-111111111111';
const VID = '22222222-2222-4222-8222-222222222222';
const video = { id: VID, library_id: LIB, platform: 'youtube', format: 'long', url: 'https://www.youtube.com/watch?v=madeUpVid01', title: 'Made-up video', notes: null,
  created_at: '2026-01-01T00:00:00Z', video_tags: [], video_stats: [], video_products: [], alerts: [] };
const writes: { table: string; kind: string; values: any }[] = []; const reads: string[] = [];
function chain(table: string): any {
  const q: any = {}; let write = false;
  for (const m of ['select', 'eq', 'order', 'in', 'is', 'limit', 'not']) q[m] = () => q;
  for (const m of ['update', 'insert']) q[m] = (values: unknown) => { write = true; writes.push({ table, kind: m, values }); return q; };
  const answer = async () => { if (!write) reads.push(table); return { data: table === 'videos' ? video : [], error: null }; };
  q.maybeSingle = async () => (table === 'videos' ? answer() : { data: null, error: null });
  q.then = (ok: any, bad: any) => answer().then(ok, bad);
  return q;
}
vi.mock('../src/lib/client', () => ({ sb: () => ({ from: chain, channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel: () => undefined }) }));
vi.mock('../src/lib/session', () => {
  const library = { id: '11111111-1111-4111-8111-111111111111', name: 'Made Up', role: 'owner', outlier_threshold: 3 };
  return { useSession: () => ({ userId: 'user-1', library, libraries: [library], setLibraryId: () => undefined }), canEdit: () => true };
});
import { VideoDrawer } from '../src/pages/VideoDrawer';
import { goBack } from '../src/lib/router';
import { DialogProvider, ToastProvider } from '../src/ui/kit';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
beforeEach(() => { writes.length = 0; reads.length = 0; document.body.innerHTML = ''; });
async function open(id: string) {
  const el = document.createElement('div'); document.body.appendChild(el); const root = createRoot(el);
  await act(async () => { root.render(<ToastProvider><DialogProvider><VideoDrawer videoId={id} onClose={() => undefined} onChanged={() => undefined} /></DialogProvider></ToastProvider>); });
  return { el, root };
}
function type(field: HTMLInputElement | HTMLTextAreaElement, value: string) {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!.call(field, value);
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('video panel', () => {
  it('saves typed notes when the panel goes away without leaving the field, and only once', async () => {
    const { el, root } = await open(VID);
    const notes = el.querySelector<HTMLTextAreaElement>('[aria-label="Notes"]')!;
    await act(async () => { type(notes, 'Copy the hook'); });
    await act(async () => { root.unmount(); });
    expect(writes).toEqual([{ table: 'videos', kind: 'update', values: { notes: 'Copy the hook' } }]);
  });
  it('writes nothing when notes were not touched', async () => {
    const { root } = await open(VID); await act(async () => { root.unmount(); });
    expect(writes).toEqual([]);
  });
  it('a double press on Post sends one comment', async () => {
    const { el } = await open(VID);
    const box = el.querySelector<HTMLInputElement>('[aria-label="Comment"]')!;
    await act(async () => { type(box, 'Nice hook'); });
    const send = () => box.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await act(async () => { send(); send(); });
    expect(writes.filter((w) => w.table === 'comments')).toHaveLength(1);
  });
  it('a mistyped link says the video was not found, without asking the library', async () => {
    const { el } = await open('bad-id');
    expect(el.textContent).toContain('Video not found'); expect(el.textContent).not.toMatch(/uuid/i); expect(reads).not.toContain('videos');
  });
});

describe('closing a video', () => {
  it('goes back when it was opened in the app, else to the library', () => {
    const back = vi.spyOn(history, 'back').mockImplementation(() => undefined);
    history.replaceState(null, '', '#/video/x'); goBack('library');
    expect(back).not.toHaveBeenCalled(); expect(location.hash).toBe('#/library');
    history.replaceState({ inApp: true }, ''); goBack('library'); expect(back).toHaveBeenCalledOnce();
  });
});
