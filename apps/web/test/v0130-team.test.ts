import { describe, expect, it } from 'vitest';
import { accessOf, areasText, canAdd, canManage, canSee, isLate, levelOf, myWork, onTime, rightsFor, stageAfter, teamResults, withLevel, type Task } from '../src/lib/team';
import { searchWords } from '../src/lib/similar';
import { channelsInSearch, similarChannels } from '../../../supabase/functions/_shared/similar';

const task = (o: Partial<Task>): Task => ({ id: Math.random().toString(36), library_id: 'l', item_id: null, step: null, title: 'Made up', details: null, assignee_id: 'ali', created_by: 'me', due: null, status: 'todo', link: null, note: null, feedback: null, sent_back: 0, first_submitted_at: null, submitted_at: null, approved_at: null, created_at: '2027-01-01T10:00:00', ...o });

describe('access', () => {
  it('goes to the database and back', () => {
    for (const a of ['manager', 'editor', 'viewer', 'team'] as const) expect(accessOf(rightsFor(a, ['products']))).toBe(a);
    expect(rightsFor('editor', ['products']).areas).toBeNull();
    expect(accessOf({ role: 'owner', areas: null })).toBe('owner');
  });
  it('sets one part without touching the others', () => {
    const l = withLevel(withLevel(['ch:1'], 'library', 'add'), 'products', 'see');
    expect([levelOf(l, 'library'), levelOf(l, 'products'), levelOf(l, 'pipeline')]).toEqual(['add', 'see', 'off']);
    expect(levelOf(withLevel(l, 'library', 'see'), 'library')).toBe('see');
    expect(areasText(l)).toBe('Library (can add), Products, 1 channel'); expect(areasText([])).toBe('Only their own tasks');
  });
  it('opens only what is switched on, and nobody limited runs the work', () => {
    const team = { role: 'editor' as const, manager: true, areas: ['library', 'library+', 'ch:1'] };
    expect([canSee(team, 'library'), canAdd(team, 'library'), canSee(team, 'products'), canSee(team, 'pipeline'), canAdd(team, 'pipeline'), canManage(team)]).toEqual([true, true, false, true, false, false]);
    expect([canSee({ role: 'viewer' }, 'products'), canAdd({ role: 'viewer' }, 'products'), canAdd({ role: 'editor' }, 'products'), canManage({ role: 'editor' }), canManage({ role: 'editor', manager: true }), canManage({ role: 'owner' }), canSee(null, 'library')]).toEqual([true, false, true, false, true, true, false]);
  });
});

describe('tasks', () => {
  it('puts sent back work first, then late, today and later', () => {
    const t = [task({ due: '2027-01-09' }), task({ due: '2027-01-05' }), task({ due: '2027-01-01' }), task({ status: 'changes', due: '2027-01-01' }), task({ status: 'submitted' }), task({ status: 'done' }), task({}), task({ assignee_id: 'sam' })];
    expect(myWork(t, 'ali', '2027-01-05').map((g) => [g.id, g.tasks.length])).toEqual([['changes', 1], ['late', 1], ['today', 1], ['next', 1], ['any', 1], ['waiting', 1], ['done', 1]]);
  });
  it('is late only while someone still has to hand it in', () => {
    expect([isLate(task({ due: '2027-01-04' }), '2027-01-05'), isLate(task({ due: '2027-01-05' }), '2027-01-05'), isLate(task({ due: '2027-01-04', status: 'submitted' }), '2027-01-05')]).toEqual([true, false, false]);
    expect([onTime(task({ due: '2027-01-04', first_submitted_at: '2027-01-04T23:30:00' })), onTime(task({ due: '2027-01-04', first_submitted_at: '2027-01-05T00:30:00' })), onTime(task({}))]).toEqual([true, false, true]);
  });
  it('counts each person, and a video once however many steps they did on it', () => {
    const d = { status: 'done' as const, approved_at: '2027-01-04T12:00:00', item_id: 'v' };
    const r = teamResults([task({ ...d, step: 'edit', due: '2027-01-03', first_submitted_at: '2027-01-03T10:00:00' }), task({ ...d, step: 'voice', due: '2027-01-03', first_submitted_at: '2027-01-04T10:00:00', sent_back: 2 }), task({ due: '2027-01-01' }), task({ assignee_id: 'sam', status: 'submitted' }), task({ ...d, approved_at: '2026-01-01T12:00:00', item_id: null })],
      [{ id: 'v', work: { result: { views: 500, sales: 40 } } }], '2027-01-01', '2027-01-05');
    expect(r[0]).toEqual({ id: 'ali', open: 1, late: 1, waiting: 0, done: 2, onTime: 0.5, sentBack: 2, views: 500, sales: 40 });
    expect(r[1]).toMatchObject({ id: 'sam', waiting: 1, done: 0, onTime: null });
  });
  it('moves the idea on when approved work finishes a stage, never back', () => {
    expect(stageAfter({ kind: 'content', stage: 'saved', work: { done: ['script'] } }, 'script')).toBe('scripted');
    expect(stageAfter({ kind: 'content', stage: 'scripted', work: { done: ['script', 'film', 'edit', 'cover'] } }, 'cover')).toBe('made');
    expect(stageAfter({ kind: 'content', stage: 'scripted', work: { done: ['edit'] } }, 'edit')).toBeNull();
    expect(stageAfter({ kind: 'content', stage: 'saved', work: { done: ['edit'] } }, 'edit')).toBeNull();
    expect(stageAfter({ kind: 'content', stage: 'posted', work: {} }, null)).toBeNull(); expect(stageAfter({ kind: 'content', stage: 'saved', work: {} }, null)).toBe('made');
  });
});

describe('similar channels', () => {
  it('searches for the words a creator really uses', () => {
    expect(searchWords(['3 kitchen gadgets under $20', 'Best kitchen gadgets 2027 #fyp', 'My blender is broken'], 'Honest kitchen reviews | link in bio')).toBe('kitchen gadgets honest reviews');
    expect(searchWords([], null)).toBe(''); expect(searchWords(['a a a'], null, 'Home')).toBe('home');
  });
  it('reads YouTube’s answers: channels once, best match first, unknown stays unknown', () => {
    const a = 'UC' + 'a'.repeat(22), b = 'UC' + 'b'.repeat(22);
    const found = channelsInSearch({ items: [{ snippet: { channelId: a, title: 'One' } }, { snippet: { channelId: b, title: 'Two &amp; Tom&#39;s &amp;lt;' } }, { snippet: { channelId: b, title: 'Three' } }, { snippet: { channelId: 'nonsense' } }, null] });
    expect(found.map((c) => [c.id, c.matches])).toEqual([[b, 2], [a, 1]]);
    const list = similarChannels(found, { items: [{ id: a, snippet: { title: 'Made-up A', customUrl: '@madeup', thumbnails: { default: { url: 'javascript:x' } } }, statistics: { subscriberCount: '1200', videoCount: '30', viewCount: '99000' } }, { id: b, snippet: { title: 'Made-up B' }, statistics: { hiddenSubscriberCount: true, subscriberCount: '0' } }] });
    expect(list.map((c) => [c.title, c.subscribers, c.videos, c.thumb, c.example])).toEqual([['Made-up B', null, null, null, "Two & Tom's &lt;"], ['Made-up A', 1200, 30, null, 'One']]);
    expect(channelsInSearch('broken')).toEqual([]); expect(similarChannels(found, null)).toEqual([]);
  });
});
