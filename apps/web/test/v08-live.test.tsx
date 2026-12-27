// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';

vi.mock('../src/lib/client', () => ({ sb: () => ({ channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel: () => undefined }) }));
import { useLive } from '../src/lib/data';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

describe('bug: moving to the next video quickly could show the previous one', () => {
  it('keeps the answer for the video now open, even when an older, slower answer arrives last', async () => {
    const waits: Record<string, (v: string) => void> = {};
    const load = (id: string) => new Promise<string>((r) => { waits[id] = r; });
    let setId: (id: string) => void = () => {};
    let shown: string | null = null;
    function Panel() {
      const [id, set] = useState('a'); setId = set;
      const live = useLive(() => load(id), [], null, [id]);
      shown = live.data;
      return null;
    }
    const host = document.createElement('div');
    await act(async () => { createRoot(host).render(<Panel />); });
    await act(async () => { setId('b'); });
    await act(async () => { waits.b!('video b'); });
    expect(shown).toBe('video b');
    await act(async () => { waits.a!('video a'); }); // the first request was slow
    expect(shown).toBe('video b');
  });
});
