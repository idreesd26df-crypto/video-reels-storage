// @vitest-environment node
// 0.9.1 web: a busy AI reads as one plain sentence wherever AI errors show (script/brief, tag suggestions), and the
// Week plan shows people's names in full. Made-up data only (TEST).
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect, vi, beforeEach } from 'vitest';

const invoke = vi.fn();
vi.mock('../src/lib/client', () => ({ loadWebConfig: () => null, sb: () => ({ functions: { invoke } }) }));
const { askAssist, callFunction } = await import('../src/lib/assist');
const { askTagSuggestions } = await import('../src/lib/tags');
const { AI_BUSY_TEXT } = await import('@vl/core');

const httpError = (status: number, body: unknown) => ({ message: `Edge Function returned a non-2xx status code`, context: new Response(JSON.stringify(body), { status }) });
const VID = '00000000-0000-4000-8000-000000000191';

beforeEach(() => invoke.mockReset());

describe('AI busy errors in plain words', () => {
  it('ai-assist: the busy code from the server', async () => {
    invoke.mockResolvedValue({ data: null, error: httpError(503, { error: 'The AI is busy right now. Try again in a minute.', code: 'ai_busy' }) });
    await expect(askAssist('script', VID, {})).rejects.toThrow(AI_BUSY_TEXT);
  });
  it('ai-assist: a raw "Gemini answered 503" from an older server', async () => {
    invoke.mockResolvedValue({ data: null, error: httpError(502, { error: 'Gemini answered 503' }) });
    await expect(askAssist('brief', VID, {})).rejects.toThrow(AI_BUSY_TEXT);
  });
  it('other messages are kept as the server wrote them', async () => {
    invoke.mockResolvedValue({ data: null, error: httpError(429, { error: 'Daily AI limit reached. Try again tomorrow.' }) });
    await expect(askAssist('script', VID, {})).rejects.toThrow('Daily AI limit reached. Try again tomorrow.');
    invoke.mockResolvedValue({ data: null, error: httpError(422, { error: 'This video has no title, caption or breakdown yet. Press Refresh details first.' }) });
    await expect(callFunction('ai-assist', {})).rejects.toThrow(/Press Refresh details first/);
  });
  it('tag suggestions: a busy note becomes the plain sentence', async () => {
    invoke.mockResolvedValue({ data: { suggestions: [], note: 'The AI is busy right now. Try again in a minute.', code: 'ai_busy' }, error: null });
    expect(await askTagSuggestions(VID)).toEqual({ suggestions: [], note: AI_BUSY_TEXT, limited: false });
    invoke.mockResolvedValue({ data: { suggestions: [], note: 'Gemini answered 500' }, error: null });
    expect((await askTagSuggestions(VID)).note).toBe(AI_BUSY_TEXT);
  });
});

describe('Week plan names', () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const css = readFileSync(join(here, '../src/style.css'), 'utf8');
  const week = readFileSync(join(here, '../src/pages/Week.tsx'), 'utf8');
  it('a person\'s name wraps instead of being cut to one short line', () => {
    expect(week).toMatch(/<span className="week-name" title=\{row\.name\}>\{row\.name\}<\/span>/);
    expect(week).not.toMatch(/className="ellipsis">\{row\.name\}/);
    const rule = css.match(/\.week-name \{([^}]*)\}/)?.[1] ?? '';
    expect(rule).toMatch(/white-space: normal/);
    expect(rule).toMatch(/overflow-wrap: break-word/);
    // The names column is wide enough for a first name next to its avatar on every screen size
    for (const m of css.matchAll(/\.week-grid \{[^}]*grid-template-columns: minmax\((\d+)px/g)) expect(Number(m[1])).toBeGreaterThanOrEqual(128);
  });
});
