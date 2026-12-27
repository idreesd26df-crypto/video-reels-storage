// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { cleanInviteHash, inviteHash } from '../src/lib/invite-link';

// A tiny stand-in for the address bar
const loc = { pathname: '/app/', search: '', hash: '' };
const replaceState = vi.fn((_s: unknown, _t: string, url: string) => { const i = url.indexOf('#'); loc.hash = i < 0 ? '' : url.slice(i); });
vi.stubGlobal('location', loc);
vi.stubGlobal('history', { state: null, replaceState });
beforeEach(() => { replaceState.mockClear(); loc.hash = ''; });

describe('invite links', () => {
  it('carry only the invite code', () => {
    expect(inviteHash('abc123')).toBe('#/invite/abc123');
  });
  it('drop the connection that older links carried, keeping the code', () => {
    loc.hash = '#/invite/abc123?c=eyJ1IjoiaHR0cHM6Ly9leGFtcGxlIn0';
    expect(cleanInviteHash()).toBe(true);
    expect(replaceState).toHaveBeenCalledOnce();
    expect(replaceState.mock.calls[0]![2]).toBe('/app/#/invite/abc123');
    expect(loc.hash).toBe('#/invite/abc123');
  });
  it('leave other addresses alone', () => {
    for (const h of ['', '#/library', '#/invite/abc123', '#/video/xyz?c=abc']) {
      loc.hash = h;
      expect(cleanInviteHash()).toBe(false);
      expect(loc.hash).toBe(h);
    }
    expect(replaceState).not.toHaveBeenCalled();
  });
});
