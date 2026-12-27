// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { PageBoundary } from '../src/ui/kit';
import { isShareToken } from '../src/lib/share-token';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function render(node: React.ReactNode) {
  const el = document.createElement('div'); document.body.appendChild(el);
  const root = createRoot(el);
  act(() => root.render(node));
  return { el, root };
}

describe('pages load on demand', () => {
  it('says the app was updated when a page file is gone, and offers Reload', () => {
    const Broken = () => { throw new TypeError('Failed to fetch dynamically imported module: https://example.com/assets/Hooks-old.js'); };
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { el } = render(<PageBoundary><Broken /></PageBoundary>);
    expect(el.textContent).toContain('Reload');
    spy.mockRestore();
  });
  it('shows any other page error with Try again instead of a blank screen', () => {
    const Broken = () => { throw new Error('made-up failure'); };
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { el } = render(<PageBoundary><Broken /></PageBoundary>);
    expect(el.textContent).toContain('made-up failure');
    expect(el.textContent).toContain('Try again');
    spy.mockRestore();
  });
  it('keeps recognising share links after the move out of the Share page', () => {
    expect(isShareToken(`vls_${'a'.repeat(48)}`)).toBe(true);
    expect(isShareToken('vls_short')).toBe(false);
  });
});
