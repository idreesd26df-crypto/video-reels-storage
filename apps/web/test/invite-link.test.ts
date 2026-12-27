// @vitest-environment node
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { decodeConnection, encodeConnection, inviteHash, takeInviteConnection, validConnection } from '../src/lib/invite-link';

// Made-up values only
const URL_OK = 'https://abcdefghijklmnop.supabase.co';
const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.fake-signature';
const PUB = 'sb_publishable_madeUpKey_123-abc';
const CFG = { supabaseUrl: URL_OK, anonKey: JWT };
const b64url = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');

// A tiny stand-in for the address bar
const loc = { pathname: '/app/', search: '', hash: '' };
const replaceState = vi.fn((_s: unknown, _t: string, url: string) => { const i = url.indexOf('#'); loc.hash = i < 0 ? '' : url.slice(i); });
vi.stubGlobal('location', loc);
vi.stubGlobal('history', { state: null, replaceState });
beforeEach(() => { replaceState.mockClear(); loc.hash = ''; });

describe('encoding the connection', () => {
  it('round-trips a JWT anon key and a publishable key', () => {
    expect(decodeConnection(encodeConnection(CFG))).toEqual(CFG);
    expect(decodeConnection(encodeConnection({ supabaseUrl: URL_OK, anonKey: PUB }))).toEqual({ supabaseUrl: URL_OK, anonKey: PUB });
  });
  it('is base64url of {u, k}', () => {
    const s = encodeConnection(CFG);
    expect(s).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(JSON.parse(Buffer.from(s, 'base64url').toString())).toEqual({ u: URL_OK, k: JWT });
  });
  it('adds the connection to the hash, and leaves the old link when there is none', () => {
    expect(inviteHash('abc123', CFG)).toBe(`#/invite/abc123?c=${encodeConnection(CFG)}`);
    expect(inviteHash('abc123', null)).toBe('#/invite/abc123');
    expect(inviteHash('abc123', { supabaseUrl: 'http://127.0.0.1:54321', anonKey: JWT })).toBe('#/invite/abc123');
  });
  it('ignores junk', () => {
    for (const s of ['', 'not base64!', '%%%', b64url('just text'), b64url([1, 2]), b64url({ u: URL_OK }), 'eyJ1Ijo'])
      expect(decodeConnection(s)).toBeNull();
  });
});

describe('what a link may carry', () => {
  const ok = (u: string, k: string) => validConnection({ supabaseUrl: u, anonKey: k });
  it('accepts a hosted Supabase project and a public key', () => {
    expect(ok(URL_OK, JWT)).toBe(true);
    expect(ok('https://my-project-01.supabase.co', PUB)).toBe(true);
  });
  it('rejects http, other hosts, extra paths and odd spellings', () => {
    for (const u of [
      'http://abcdefghijklmnop.supabase.co', 'https://abcdefghijklmnop.supabase.co/', 'https://abcdefghijklmnop.supabase.co/rest/v1',
      'https://abcdefghijklmnop.supabase.co.evil.example', 'https://evil.example/abcdefghijklmnop.supabase.co', 'https://a.b.supabase.co',
      'https://ABCDEFGH.supabase.co', 'https://abcdefghijklmnop.supabase.co:8443', 'https://user@abcdefghijklmnop.supabase.co',
      'https://abcdefghijklmnop.supabase.com', 'http://127.0.0.1:54321', 'javascript:alert(1)', '',
    ]) expect(ok(u, JWT), u).toBe(false);
  });
  it('rejects keys that are not a JWT or a publishable key', () => {
    for (const k of ['', 'hello', 'a.b', 'a.b.c.d', 'eyJ.e30.sig with space', 'sb_secret_madeUp123', 'sb_publishable_', '<script>.x.y'])
      expect(ok(URL_OK, k), k).toBe(false);
    expect(validConnection({ supabaseUrl: URL_OK, anonKey: 42 })).toBe(false);
  });
  it('drops a link whose values fail the check', () => {
    expect(decodeConnection(b64url({ u: 'https://evil.example', k: JWT }))).toBeNull();
    expect(decodeConnection(b64url({ u: URL_OK, k: 'junk' }))).toBeNull();
  });
});

describe('reading the invite link at start-up', () => {
  const linkHash = (c: unknown) => `#/invite/abc123?c=${typeof c === 'string' ? c : b64url(c)}`;
  it('offers to join when this browser has no library, and cleans the hash', () => {
    loc.hash = linkHash({ u: URL_OK, k: JWT });
    expect(takeInviteConnection(null)).toEqual({ code: 'abc123', config: CFG, host: 'abcdefghijklmnop.supabase.co', kind: 'join' });
    expect(replaceState).toHaveBeenCalledOnce();
    expect(loc.hash).toBe('#/invite/abc123');
  });
  it('offers to switch for another library, without keeping the invite route', () => {
    loc.hash = linkHash({ u: URL_OK, k: JWT });
    const j = takeInviteConnection({ supabaseUrl: 'https://otherprojectref.supabase.co', anonKey: JWT });
    expect(j?.kind).toBe('switch');
    expect(j?.code).toBe('abc123');
    expect(loc.hash).toBe('#/');
  });
  it('asks nothing when it is the same library, and cleans the hash', () => {
    loc.hash = linkHash({ u: URL_OK, k: JWT });
    expect(takeInviteConnection(CFG)).toBeNull();
    expect(loc.hash).toBe('#/invite/abc123');
  });
  it('counts the same project with another key as the same library', () => {
    loc.hash = linkHash({ u: URL_OK, k: PUB });
    expect(takeInviteConnection(CFG)).toBeNull();
    expect(loc.hash).toBe('#/invite/abc123');
  });
  it('ignores a bad parameter but still cleans it out', () => {
    loc.hash = linkHash({ u: 'http://abcdefghijklmnop.supabase.co', k: JWT });
    expect(takeInviteConnection(null)).toBeNull();
    expect(loc.hash).toBe('#/invite/abc123');
    loc.hash = linkHash('!!junk!!');
    expect(takeInviteConnection(null)).toBeNull();
    expect(loc.hash).toBe('#/invite/abc123');
  });
  it('leaves other addresses alone', () => {
    for (const h of ['', '#/library', '#/invite/abc123', '#/video/xyz?c=abc']) {
      loc.hash = h;
      expect(takeInviteConnection(null)).toBeNull();
      expect(loc.hash).toBe(h);
    }
    expect(replaceState).not.toHaveBeenCalled();
  });
});
