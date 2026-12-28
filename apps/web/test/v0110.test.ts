// 0.11.0: posts a day, old numbers, and links for the extension. Made-up data only.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { accountInsights, type PostPoint } from '../src/lib/insights';
import { oldNumbers } from '../src/lib/creators';
import { downloadable, extensionVersion, linkName, profileLinks, startJob } from '../src/lib/extension';

const now = Date.parse('2026-12-28T00:00:00Z'), day = 86400_000;
const post = (ago: number): PostPoint => ({ published_at: new Date(now - ago * day).toISOString(), views: 1, format: 'short', tags: [] }) as unknown as PostPoint;
const rate = (agos: number[]) => { const i = accountInsights(agos.map(post), { timeZone: 'UTC', now }); return [i.perDay, i.perWeek]; };

describe('posts a day', () => {
  it('counts all 90 days when older posts are known (8 posts whose oldest is 60 days old are not "0.9 a week")', () => {
    expect(rate([2, 10, 20, 30, 40, 45, 50, 60, 100, 110, 120, 130])).toEqual([0.1, 0.6]);
  });
  it('counts from the oldest loaded post when only the newest are known, without old pinned ones', () => {
    // Two a day for 10 days, and three pinned from two months ago
    expect(rate([...Array.from({ length: 20 }, (_, i) => (i + 1) / 2), 60, 65, 70])).toEqual([2, 14]);
  });
});
it('says when TikTok and Instagram numbers are old', () => {
  const a = (platform: string, days: number) => oldNumbers({ platform, stats_checked_at: new Date(now - days * day).toISOString() }, now);
  expect([a('tiktok', 4), a('instagram', 1), a('youtube', 4), oldNumbers({ platform: 'tiktok' }, now)]).toEqual([true, false, false, false]);
});
describe('the extension', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('reads pasted profile links', () => {
    expect(profileLinks('tiktok.com/@made.up, https://www.instagram.com/made_up/?hl=en\nhttps://youtube.com/@x nonsense https://www.tiktok.com/@made.up')).toEqual(['https://www.tiktok.com/@made.up', 'https://www.instagram.com/made_up/']);
    expect(linkName('https://www.tiktok.com/@made.up')).toBe('@made.up'); expect(linkName('https://www.instagram.com/reel/MadeUp1/')).toBe('Reel MadeUp1');
    expect([downloadable({ platform: 'tiktok', url: 'https://www.tiktok.com/@a/video/1' }), downloadable({ platform: 'youtube', url: 'https://youtu.be/a' })]).toEqual([true, false]);
  });
  it('is not there without Chrome’s answer, and passes on why a start failed', async () => {
    expect(await extensionVersion()).toBeNull();
    vi.stubGlobal('chrome', { runtime: { sendMessage: (_id: string, m: { type: string }, cb: (r: unknown) => void) => cb(m.type === 'vl-ping' ? { ok: true, data: '0.11.0' } : { ok: false, error: 'Another download or refresh is still running' }) } });
    expect(await extensionVersion()).toBe('0.11.0');
    await expect(startJob({ kind: 'video', links: [] })).rejects.toThrow(/still running/);
  });
});
