// The quick-save function run in Node with a fake Deno: the answer must come back before the slow background work
// (details, push), a stuck short link or a stuck database must not hold it, and errors say what to do.
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';

type Handler = (req: Request) => Promise<Response>;
let handler!: Handler;
const background: Promise<unknown>[] = [];
const env: Record<string, string> = { SUPABASE_URL: 'https://madeupproject01.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'made-up-service-key', SUPABASE_ANON_KEY: 'made-up-anon-key' };
let routes: (url: string, init?: RequestInit) => Promise<Response>;

beforeAll(async () => {
  vi.stubGlobal('Deno', { serve: (h: Handler) => { handler = h; }, env: { get: (k: string) => env[k] } });
  vi.stubGlobal('EdgeRuntime', { waitUntil: (p: Promise<unknown>) => { background.push(p); } });
  vi.stubGlobal('fetch', (u: string | URL | Request, init?: RequestInit) => routes(String(u), init));
  // A path built at run time: the Deno-only function (and its .ts imports) stays out of the Node typecheck
  const fn = '../quick-save/index.ts';
  await import(/* @vite-ignore */ fn);
});
beforeEach(() => { background.length = 0; });

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const post = (body: unknown) => handler(new Request('https://madeupproject01.supabase.co/functions/v1/quick-save', {
  method: 'POST', headers: { Authorization: 'Bearer made-up-user-token', 'Content-Type': 'application/json' }, body: JSON.stringify(body),
}));
const never = () => new Promise<Response>(() => {});
const saved = { status: 'saved', video_id: '00000000-0000-4000-8000-000000000001', library_id: '00000000-0000-4000-8000-0000000000aa', library_name: 'Made Up Library', saved_by_name: null };

describe('quick-save answers fast', () => {
  it('answers as soon as the row is saved; details and push run afterwards', async () => {
    let detailsAsked = false;
    routes = async (u) => {
      if (u.endsWith('/rest/v1/rpc/save_link')) return json(saved);
      if (u.includes('/rest/v1/videos')) { detailsAsked = true; return never(); } // slow background work never finishes
      return never();
    };
    const res = await post({ text: 'https://youtu.be/abcdefghijk', client_id: '00000000-0000-4000-8000-0000000000c1' });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: 'saved', message: 'Saved to the Inbox in Made Up Library', platform: 'youtube' });
    expect(background).toHaveLength(1);
    await new Promise((r) => setTimeout(r, 0));
    expect(detailsAsked).toBe(true); // started, but the answer didn't wait for it
  });
  it('a TikTok share link that never opens gets a clear answer within the 5 s budget, not a hang', async () => {
    routes = async (u) => (u.startsWith('https://vm.tiktok.com/') ? never() : json(saved));
    const t0 = Date.now();
    const res = await post({ text: 'https://vm.tiktok.com/ZMmadeup1/' });
    expect(Date.now() - t0).toBeLessThan(6500);
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ reason: 'short_unresolved', retry: true, error: expect.stringMatching(/didn't open this share link in time/) });
  }, 10000);
  it('a database that doesn\'t answer gives "try again", not an endless wait', async () => {
    routes = async (_u, init) => new Promise<Response>((_, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('timed out', 'TimeoutError'))));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const p = post({ text: 'https://youtu.be/abcdefghijk' });
      await vi.advanceTimersByTimeAsync(10_500);
      const res = await p;
      expect(res.status).toBe(503);
      expect(await res.json()).toMatchObject({ retry: true });
    } finally { vi.useRealTimers(); }
  });
  it('refusals keep their reason', async () => {
    routes = async (u) => (u.endsWith('/rpc/save_link') ? json({ code: 'VL403', message: 'You can only view this library' }, 400) : never());
    const res = await post({ text: 'https://youtu.be/abcdefghijk' });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: 'You can only view this library' });
    const none = await post({ text: 'hello' });
    expect(none.status).toBe(400);
  });
  it('sends save_link exactly the payload the web app sends it directly (0.8.3), and lets browsers keep the preflight', async () => {
    const { buildSavePayload } = await import('./save-payload');
    const { parseVideoLink } = await import('./links');
    let sent: any = null;
    routes = async (u, init) => { if (u.endsWith('/rpc/save_link')) { sent = JSON.parse(String(init?.body)); return json(saved); } return never(); };
    const body = { text: 'https://youtu.be/abcdefghijk', client_id: '00000000-0000-4000-8000-0000000000c1', library_id: '00000000-0000-4000-8000-0000000000aa',
      folder_id: 'nope', notes: 'made-up note', saved_via: 'web', tags: [{ kind: 'hook', name: 'POV' }, { name: 5 }] };
    const res = await post(body);
    expect(res.status).toBe(200);
    expect(sent.p).toEqual(buildSavePayload(parseVideoLink(body.text)!, body, 'app'));
    expect(sent.p).toMatchObject({ folder_id: null, saved_via: 'web', tags: [{ kind: 'hook', name: 'POV' }] });
    const pre = await handler(new Request('https://madeupproject01.supabase.co/functions/v1/quick-save', { method: 'OPTIONS' }));
    expect(pre.headers.get('Access-Control-Max-Age')).toBe('7200');
  });
  it('accepts saves sent by the extension', async () => {
    let sent: any = null;
    routes = async (u, init) => { if (u.endsWith('/rpc/save_link')) { sent = JSON.parse(String(init?.body)); return json(saved); } return never(); };
    await post({ url: 'https://www.youtube.com/shorts/abcdefghijk', saved_via: 'extension' });
    expect(sent.p).toMatchObject({ saved_via: 'extension', format: 'short' });
  });
});

describe('0.8.2: who a save key belongs to (the Android app shows "Connected as …")', () => {
  const ask = (body: unknown, key = 'vlk_' + 'a'.repeat(48)) => handler(new Request('https://madeupproject01.supabase.co/functions/v1/quick-save?format=text', {
    method: 'POST', headers: { 'x-save-key': key, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }));
  it('names the account, part of its email and the library saves go to', async () => {
    routes = async (u) => {
      if (u.endsWith('/rest/v1/rpc/use_save_key')) return json('00000000-0000-4000-8000-0000000000a1');
      if (u.includes('/rest/v1/profiles')) return json([{ display_name: 'Alex Demo', default_library_id: '00000000-0000-4000-8000-0000000000aa' }]);
      if (u.includes('/rest/v1/libraries')) return json([{ name: 'Made Up Library' }]);
      if (u.includes('/auth/v1/admin/users/00000000-0000-4000-8000-0000000000a1')) return json({ email: 'alex.demo@example.com' });
      return never();
    };
    const res = await ask({ whoami: true });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('Connected as Alex Demo (a•••@example.com) · saves go to Made Up Library');
  });
  it('a key that is not valid says so (the phone then offers to paste a new one)', async () => {
    routes = async (u) => (u.endsWith('/rest/v1/rpc/use_save_key') ? json({ message: 'save key not valid', code: 'VL401' }, 400) : never());
    const res = await ask({ whoami: true });
    expect(res.status).toBe(401);
    expect(await res.text()).toMatch(/not valid/);
  });
  it('without a save key it asks for one', async () => {
    const res = await post({ whoami: true });
    expect(res.status).toBe(400);
  });
});

describe('0.19.0: add the creator to Competitors with a save key', () => {
  const add = (body: unknown, headers: Record<string, string> = { 'x-save-key': 'vlk_' + 'a'.repeat(48) }) => handler(new Request('https://madeupproject01.supabase.co/functions/v1/quick-save?format=text', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ competitor: true, ...(body as object) }),
  }));
  let sent: any = null, answer: () => Response;
  beforeEach(() => {
    sent = null; answer = () => json({ status: 'added', handle: 'made.up', library_name: 'Made Up Library' });
    routes = async (u, init) => {
      if (u.endsWith('/rpc/use_save_key')) return json('00000000-0000-4000-8000-0000000000a1');
      if (u.endsWith('/rpc/track_account_core')) { sent = JSON.parse(String(init?.body)); return answer(); }
      throw new Error(`not expected: ${u}`);
    };
  });
  it('from a video, as the key\'s own person; nothing is saved to the library', async () => {
    const res = await add({ text: 'https://www.tiktok.com/@made.up/video/7400000000000000001' });
    expect(await res.text()).toBe('@made.up is now in Competitors in Made Up Library');
    expect(sent).toMatchObject({ uid: '00000000-0000-4000-8000-0000000000a1', p: { platform: 'tiktok', handle: 'made.up', url: 'https://www.tiktok.com/@made.up' } });
  });
  it('a creator named by the phone must be a real profile address', async () => {
    expect((await add({ text: 'https://www.instagram.com/reel/Cmadeup123/', creator_url: 'https://www.instagram.com/made.up/', creator_name: 'Made Up' })).status).toBe(200);
    expect(sent.p).toMatchObject({ platform: 'instagram', handle: 'made.up', display_name: 'Made Up' });
    sent = null;
    const res = await add({ text: 'https://www.instagram.com/reel/Cmadeup123/', creator_url: 'https://example.com/made.up' });
    expect(res.status).toBe(422);
    expect(await res.text()).toMatch(/Open the creator's profile/);
    expect(sent).toBeNull();
  });
  it('needs a save key, and keeps the database\'s refusal', async () => {
    expect((await add({ text: 'https://x.com/made_up' }, { Authorization: 'Bearer made-up' })).status).toBe(400);
    answer = () => json({ code: 'VL403', message: "You can't add competitors in your libraries" }, 400);
    const res = await add({ text: 'https://x.com/made_up' });
    expect(res.status).toBe(403);
    expect(await res.text()).toMatch(/can't add competitors/);
  });
});
