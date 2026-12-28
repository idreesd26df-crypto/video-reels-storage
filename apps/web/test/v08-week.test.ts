import { describe, expect, it } from 'vitest';
import { mondayOf, weekDays, weekPlan, NOBODY } from '../src/lib/week';
import type { PipelineItem, Person } from '../src/lib/pipeline';

// Made-up people and ideas only
const people: Person[] = [
  { user_id: 'u1', display_name: 'Alex Demo', role: 'owner' },
  { user_id: 'u2', display_name: 'Sam Demo', role: 'editor' },
  { user_id: 'u3', display_name: 'Viewer Demo', role: 'viewer' },
];
const it_ = (id: string, due: string | null, assignee: string | null, stage: PipelineItem['stage'] = 'saved'): PipelineItem => ({
  id, stage, title: `Idea ${id}`, due_date: due, assignee_id: assignee, version: 1, video_id: null, hook: null, notes: null, script: null,
  product_id: null, platforms: [], repurpose: {}, videos: null, kind: 'content', series: null, work: {},
});

describe('week plan', () => {
  it('weeks start on Monday, whatever day it is', () => {
    expect(mondayOf('2026-12-28')).toBe('2026-12-28'); // a Monday
    expect(mondayOf('2027-01-03')).toBe('2026-12-28'); // Sunday
    expect(mondayOf('2026-12-30')).toBe('2026-12-28');
    expect(weekDays('2026-12-28')).toEqual(['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']);
  });
  it('puts each idea under its person and day, members who make things first, then ideas with nobody', () => {
    const items = [it_('a', '2026-12-29', 'u2'), it_('b', '2026-12-29', 'u1', 'scripted'), it_('c', '2027-01-03', null), it_('d', '2027-01-05', 'u1'), it_('e', null, 'u1'), it_('f', '2026-12-28', 'gone-user')];
    const plan = weekPlan(items, people, '2026-12-28');
    expect(plan.rows.map((r) => r.name)).toEqual(['Alex Demo', 'Sam Demo', NOBODY]);
    expect(plan.rows[0]!.days['2026-12-29']!.map((i) => i.id)).toEqual(['b']);
    expect(plan.rows[1]!.days['2026-12-29']!.map((i) => i.id)).toEqual(['a']);
    // someone who left the library: their idea still shows, under Nobody
    expect(plan.rows[2]!.days['2027-01-03']!.map((i) => i.id)).toEqual(['c']);
    expect(plan.rows[2]!.days['2026-12-28']!.map((i) => i.id)).toEqual(['f']);
    expect(plan.unscheduled.map((i) => i.id)).toEqual(['e']);
    expect(plan.count).toBe(4);
  });
  it('counts what each person has planned and posted this week', () => {
    const plan = weekPlan([it_('a', '2026-12-29', 'u2', 'posted'), it_('b', '2026-12-30', 'u2')], people, '2026-12-28');
    const sam = plan.rows.find((r) => r.name === 'Sam Demo')!;
    expect(sam.total).toBe(2);
    expect(sam.posted).toBe(1);
  });
  it('leaves posted ideas out of the unscheduled list', () => {
    const plan = weekPlan([it_('a', null, null, 'posted'), it_('b', null, null)], people, '2026-12-28');
    expect(plan.unscheduled.map((i) => i.id)).toEqual(['b']);
  });
});
