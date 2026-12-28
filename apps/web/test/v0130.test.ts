import { describe, expect, it } from 'vitest';
import type { PipelineItem } from '../src/lib/pipeline';
import { another, byNext, clipPrompt, episodes, lines, nextOf, picturePrompt, ranked, readIdeas, readShots, roas, shotsFromScript, shotsPrompt, spreadDates, stepsOf, toggleStep, variations } from '../src/lib/work';

const item = (o: Partial<PipelineItem> = {}): PipelineItem => ({ id: 'x', stage: 'saved', title: 'Made up', due_date: null, assignee_id: null, version: 1, video_id: null, hook: null, notes: null, script: null, product_id: null, platforms: [], repurpose: {}, videos: null, kind: 'content', series: null, work: {}, ...o });

describe('steps', () => {
  it('counts what an idea’s stage is already past, so older ideas need no ticking', () => {
    expect(stepsOf(item({ stage: 'scripted' })).map((s) => s.done)).toEqual([true, false, false, false]);
    expect(nextOf(item({ stage: 'scripted' }))).toBe('film');
    expect(nextOf(item({ stage: 'made' }))).toBe('post');
    expect(nextOf(item({ stage: 'posted' }))).toBeNull();
    expect(nextOf(item({ stage: 'posted', kind: 'ad' }))).toBe('result');
  });
  it('moves the idea on when a stage’s steps are done, and back when one is unticked', () => {
    let it = item({ kind: 'film' });
    for (const id of ['script', 'cast'] as const) { const r = toggleStep(it, id); it = { ...it, stage: r.stage, work: { done: r.done } }; }
    expect(it.stage).toBe('saved');
    const r = toggleStep(it, 'shots'); expect(r).toEqual({ done: ['script', 'cast', 'shots'], stage: 'scripted' });
    expect(toggleStep(item({ stage: 'made' }), 'cover')).toEqual({ done: ['script', 'film', 'edit'], stage: 'scripted' });
    expect(toggleStep(item({ stage: 'scripted' }), 'script')).toEqual({ done: [], stage: 'saved' });
    expect(toggleStep(item({ stage: 'posted' }), 'cover').stage).toBe('posted');
  });
  it('groups ideas by the next job, in working order', () => {
    const g = byNext([item({ stage: 'made' }), item({ stage: 'scripted' }), item(), item({ kind: 'shop' }), item({ stage: 'posted' })]);
    expect(g.map((x) => [x.id, x.items.length])).toEqual([['brief', 1], ['script', 1], ['film', 1], ['post', 1]]);
  });
});

describe('shot lists', () => {
  it('reads plain lines, numbered lines and a table from an AI', () => {
    const a = readShots('Here you go:\nLOOK: Mia, 25, red coat, rainy street\n1. Mia at a door | she knocks, camera pushes in | "Open up!" | 4s\nEmpty hall | slow pan | - | 3');
    expect(a.look).toBe('Mia, 25, red coat, rainy street');
    expect(a.shots).toEqual([{ picture: 'Mia at a door', motion: 'she knocks, camera pushes in', line: 'Open up!', seconds: 4 }, { picture: 'Empty hall', motion: 'slow pan', line: '', seconds: 3 }]);
    const t = readShots('**LOOK:** warm light\n| # | Picture | Movement | Spoken line | Seconds |\n|---|---|---|---|---|\n| 1 | A cup | steam rises | none | 5 |\n| 2 | A hand | lifts it | Hot. | 2.5 |');
    expect(t.look).toBe('warm light');
    expect(t.shots.map((s) => [s.picture, s.motion, s.line, s.seconds])).toEqual([['A cup', 'steam rises', '', 5], ['A hand', 'lifts it', 'Hot.', 2.5]]);
    expect(readShots('| Picture | Movement | Spoken line | Seconds |\n|:--|:--|:--|--:|\n| A cup | steam |  | 5 |').shots).toHaveLength(1);
    expect(readShots('no shots here').shots).toEqual([]);
  });
  it('puts the same look into every prompt', () => {
    const s = { picture: 'Mia at a door.', motion: 'she knocks', line: 'Open up!', seconds: 4 };
    expect(picturePrompt(s, 'red coat')).toBe('Mia at a door. red coat');
    expect(clipPrompt(s, 'red coat')).toBe('she knocks. They say: "Open up!". red coat');
  });
  it('starts from the script', () => {
    expect(shotsFromScript(item({ script: { kind: 'script', hooks: [], beats: [{ say: 'Look.', show: 'knife' }] } }))).toEqual([{ picture: 'knife', motion: '', line: 'Look.', seconds: null }]);
    expect(shotsFromScript(item({ script: { kind: 'script', hooks: [], beats: [], words: 'One.\n\nTwo.' } })).map((s) => s.line)).toEqual(['One.', 'Two.']);
  });
  it('asks for a cliffhanger in a drama and no made-up claims in an ad', () => {
    expect(shotsPrompt(item({ kind: 'film' }))).toMatch(/cliffhanger/);
    expect(shotsPrompt(item({ kind: 'ad', work: { look: 'blue room' } }), 'Test mug')).toMatch(/Product: Test mug[\s\S]*Keep this look exactly: blue room[\s\S]*Do not invent claims/);
  });
});

it('makes the next episode with the same look, and repeats a winner whole', () => {
  const ep = another(item({ title: 'Made-up drama · Ep 9', kind: 'film', series: 'Made-up drama', hook: 'old', work: { look: 'red coat', shots: [{ picture: 'a', motion: '', line: '', seconds: 1 }], done: ['script'] } }));
  expect(ep).toMatchObject({ title: 'Made-up drama · Ep 10', series: 'Made-up drama', work: { look: 'red coat' } });
  expect(ep.hook).toBeUndefined(); expect(ep.work.shots).toBeUndefined();
  expect(another(item({ title: 'D · Ep 1' }), ['D · Ep 1', 'D · Ep 12', 'Trailer']).title).toBe('D · Ep 13');
  const win = another(item({ title: 'Mug', hook: 'Stop!', work: { shots: [{ picture: 'a', motion: '', line: '', seconds: 1, done: true }], result: { sales: 9 }, done: ['script'] } }));
  expect(win).toMatchObject({ title: 'Mug · again', hook: 'Stop!', work: { shots: [{ picture: 'a', motion: '', line: '', seconds: 1 }] } });
  expect(Object.keys(win.work)).toEqual(['shots']); expect(win.work.shots![0]!.done).toBeUndefined();
});

describe('many at once', () => {
  it('reads one idea a line', () => expect(readIdeas('1. First | Stop!\n- Second\n\nfirst | again\n3 gadgets under $20')).toEqual([{ title: 'First', hook: 'Stop!' }, { title: 'Second', hook: null }, { title: '3 gadgets under $20', hook: null }]));
  it('numbers episodes', () => expect(episodes('Made-up drama', 4, 2).map((e) => e.title)).toEqual(['Made-up drama · Ep 4', 'Made-up drama · Ep 5']));
  it('pairs every hook with every angle', () => {
    expect(variations('Mug', ['a', 'b'], ['x', 'y']).map((v) => [v.title, v.hook, v.angle])).toEqual([['Mug · angle 1, hook 1', 'a', 'x'], ['Mug · angle 1, hook 2', 'b', 'x'], ['Mug · angle 2, hook 1', 'a', 'y'], ['Mug · angle 2, hook 2', 'b', 'y']]);
    expect(variations('Mug', lines('a\n2. b\na'), []).map((v) => v.title)).toEqual(['Mug · hook 1', 'Mug · hook 2']);
  });
  it('spreads posting days, with or without weekends', () => {
    expect(spreadDates(5, '2027-01-01', 2, false)).toEqual(['2027-01-01', '2027-01-01', '2027-01-02', '2027-01-02', '2027-01-03']);
    expect(spreadDates(3, '2027-01-01', 1, true)).toEqual(['2027-01-01', '2027-01-04', '2027-01-05']); // a Friday
  });
});

it('ranks posted ideas in their series: money back first, then views', () => {
  const p = (id: string, series: string | null, result: object) => item({ id, series, stage: 'posted', work: { result } });
  const r = ranked([p('a', 'Mug test', { views: 900, spend: 10, sales: 15 }), p('b', 'Mug test', { views: 100, spend: 10, sales: 40 }), p('c', null, { views: 5 }), p('d', null, { views: 50 }), p('e', 'Mug test', {})]);
  expect(r.map((g) => [g.series, g.items.map((i) => i.id), g.spend, g.sales])).toEqual([['Mug test', ['b', 'a'], 20, 55], [null, ['d', 'c'], 0, 0]]);
  expect(roas({ spend: 0, sales: 5 })).toBeNull();
});
