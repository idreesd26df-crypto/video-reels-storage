import { describe, expect, it } from 'vitest';
import { calendarFile, countWords, emptyScript, hookTests, postText, readTags, sayingSeconds, scriptOf, spokenText, withScript } from '../src/lib/make';

const script = { ...emptyScript(), hooks: ['Stop buying dull knives', 'Your knife is lying to you', 'One pull. Sharp.'], beats: [{ label: 'Hook', say: 'Stop buying dull knives', show: '' }, { label: 'Demo', say: 'Watch this tomato.', show: 'tomato' }], cta: 'Link below.' };

describe('what to read while filming', () => {
  it('puts the chosen hook first, then the beats and the call to action', () => {
    expect(spokenText({ script: script as never, hook: 'Your knife is lying to you', notes: 'x' })).toBe('Your knife is lying to you\n\nWatch this tomato.\n\nLink below.');
    expect(spokenText({ script: script as never, hook: null, notes: null })).toBe('Stop buying dull knives\n\nWatch this tomato.\n\nLink below.');
  });
  it('uses the person’s own words first, and hook and notes when there is no script', () => {
    expect(spokenText({ script: { ...script, words: ' Mine ' } as never, hook: 'h', notes: null })).toBe('Mine');
    expect(spokenText({ script: null, hook: 'Hook line', notes: 'Say this' })).toBe('Hook line\n\nSay this');
    expect(spokenText({ script: { kind: 'brief', shots: [] } as never, hook: null, notes: null })).toBe('');
  });
  it('counts words and time', () => { expect(countWords('One — two, three!')).toBe(3); expect(sayingSeconds('a '.repeat(75), 150)).toBe(30); });
});

describe('the text for each platform', () => {
  it('reads hashtags however they are typed', () => expect(readTags('#Kitchen, gadget  #kitchen tik-tok #çay')).toEqual(['Kitchen', 'gadget', 'tiktok', 'çay']));
  it('keeps Instagram to five hashtags and says so', () => {
    const r = postText('reels', 'Sharp again', ['a', 'b', 'c', 'd', 'e', 'f']);
    expect(r.text).toBe('Sharp again\n\n#a #b #c #d #e'); expect(r.note).toMatch(/first 5/);
    expect(postText('tiktok', 'Sharp again', ['a', 'b', 'c', 'd', 'e', 'f'])).toMatchObject({ note: null, text: 'Sharp again\n\n#a #b #c #d #e #f' });
  });
  it('says how much is too long', () => expect(postText('reels', 'x'.repeat(2210), []).note).toBe('10 characters too long'));
});

it('keeps a creator brief when words or a caption are saved with it', () => {
  const brief = { kind: 'brief', title: 'Made up', shots: [{ shot: 'Hands', direction: '', seconds: 3 }] };
  const script = withScript({ script: brief, hook: null }, { words: 'Say this', caption: 'Cap', hashtags: ['a'] });
  expect(script).toMatchObject(brief);
  expect(spokenText({ script, hook: 'h', notes: null })).toBe('Say this');
  expect(scriptOf({ script, hook: null })).toMatchObject({ caption: 'Cap', hashtags: ['a'] });
});

describe('one idea per hook', () => {
  it('makes the ones not used yet, each with its hook first', () => {
    const t = hookTests({ title: 'Knife', script: script as never, hook: 'Your knife is lying to you' });
    expect(t.map((x) => [x.title, x.hook])).toEqual([['Knife · hook 2', 'Stop buying dull knives'], ['Knife · hook 3', 'One pull. Sharp.']]);
    expect(t[1]!.script.hooks[0]).toBe('One pull. Sharp.');
    expect(spokenText({ script: t[1]!.script as never, hook: t[1]!.hook, notes: null })).toMatch(/^One pull\. Sharp\.\n\nWatch/);
  });
  it('makes none without a script', () => expect(hookTests({ title: 'x', script: null, hook: 'h' })).toEqual([]));
});

it('writes a calendar file with all-day events, escaped and folded', () => {
  const f = calendarFile([{ id: 'i1', title: 'Film: knives, pans; ' + 'é'.repeat(60), due_date: '2026-12-31', hook: 'A\nB', stage: 'saved', platforms: ['tiktok'] }, { id: 'i2', title: 'No day', due_date: null, hook: null, stage: 'saved', platforms: [] }], 'Made up', new Date('2026-12-28T10:00:00.123Z'));
  expect(f).toContain('DTSTAMP:20261228T100000Z\r\nDTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101');
  expect(f.replace(/\r\n /g, '')).toContain('SUMMARY:Film: knives\\, pans\\; é'); expect(f).toContain('DESCRIPTION:A\\nB\\ntiktok');
  expect(f).not.toContain('No day'); expect(f.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true);
});
