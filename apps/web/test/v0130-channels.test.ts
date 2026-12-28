import { describe, expect, it } from 'vitest';
import type { PipelineItem } from '../src/lib/pipeline';
import { channelPlans, onChannels, planDays, postedOn, readChannels, shareOut, type Channel } from '../src/lib/channels';
import { another } from '../src/lib/work';

const ch = (id: string, platform: Channel['platform'], per_week = 7): Channel => ({ id, name: `Made-up ${id}`, platform, url: null, niche: null, per_week });
const item = (o: Partial<PipelineItem> = {}): PipelineItem => ({ id: 'x', stage: 'saved', title: 'Made up', due_date: null, assignee_id: null, version: 1, video_id: null, hook: null, notes: null, script: null, product_id: null, platforms: [], repurpose: {}, videos: null, kind: 'content', series: null, work: {}, ...o });
const all = [ch('a', 'tiktok'), ch('b', 'tiktok'), ch('y', 'shorts')];

it('reads channels from links, names and lines', () => {
  expect(readChannels('https://www.tiktok.com/@made.up.one?lang=en\ninstagram.com/made.up.two/\nKitchen facts | https://www.youtube.com/@madeupfacts | 14\n1. Just a name\n@made.up.one | https://www.tiktok.com/@made.up.one', 'tiktok', 7).map((c) => [c.name, c.platform, c.url, c.per_week])).toEqual([
    ['@made.up.one', 'tiktok', 'https://www.tiktok.com/@made.up.one?lang=en', 7], ['made.up.two', 'reels', 'https://instagram.com/made.up.two/', 7],
    ['Kitchen facts', 'shorts', 'https://www.youtube.com/@madeupfacts', 14], ['Just a name', 'tiktok', null, 7]]);
  expect(readChannels('https://www.youtube.com/channel/UCmadeup', 'youtube', 2)[0]).toMatchObject({ name: 'UCmadeup', platform: 'youtube' });
});

describe('an idea on several channels', () => {
  it('ticks the platforms of its channels, and drops them with the last one', () => {
    const on = onChannels(item({ platforms: ['reels'], repurpose: { reels: true } }), ['a', 'b', 'y'], all);
    expect(on.platforms).toEqual(['tiktok', 'reels', 'shorts']); expect(on.repurpose).toEqual({ reels: true });
    expect(onChannels(on, ['a'], all).platforms).toEqual(['tiktok', 'reels']);
    expect(onChannels(on, [], all).platforms).toEqual(['reels']);
  });
  it('is posted on a platform once every channel there has it, and keeps the day', () => {
    let on = onChannels(item(), ['a', 'b'], all);
    on = postedOn(on, 'a', true, all, '2027-01-02'); expect(on.repurpose).toEqual({});
    on = postedOn(on, 'b', true, all, '2027-01-03'); expect(on.repurpose).toEqual({ tiktok: true }); expect(on.work.channels).toEqual({ a: '2027-01-02', b: '2027-01-03' });
    expect(postedOn(on, 'a', false, all).repurpose).toEqual({});
    expect(another(item({ work: on.work })).work.channels).toEqual({ a: null, b: null });
  });
});

it('shares ideas out, each channel with its own days', () => {
  const plan = { start: '2027-01-01', perDay: 1, weekdays: false };
  const sets = shareOut(5, ['a', 'b'], true); expect(sets).toEqual([['a'], ['b'], ['a'], ['b'], ['a']]);
  expect(planDays(sets, plan)).toEqual(['2027-01-01', '2027-01-01', '2027-01-02', '2027-01-02', '2027-01-03']);
  expect(planDays(shareOut(2, ['a', 'b'], false), plan)).toEqual(['2027-01-01', '2027-01-02']);
});

it('puts the channel that needs videos most first', () => {
  const on = (id: string, due: string | null, o: Partial<PipelineItem> = {}) => item({ due_date: due, work: { channels: { [id]: null } }, ...o });
  const r = channelPlans([ch('a', 'tiktok', 2), ch('b', 'tiktok', 7)], [on('a', '2027-01-05'), on('a', '2027-01-06', { stage: 'made' }), on('a', '2026-12-30'), on('b', '2027-01-20'), on('b', null), item({ stage: 'posted', work: { channels: { b: '2026-12-31' } } })], '2027-01-04');
  expect(r.map((x) => [x.channel.id, x.waiting, x.ready, x.late, x.week, x.short, x.until, x.last])).toEqual([['b', 2, 0, 0, 0, 7, '2027-01-20', '2026-12-31'], ['a', 3, 1, 1, 2, 0, '2027-01-06', null]]);
});
