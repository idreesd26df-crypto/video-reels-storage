import { DEFAULT_AI_SETTINGS, providersFrom, runBreakdown, type AiSettings, type BreakdownInput } from '@vl/core';

const KEY = 'vl-ai-settings';

export function loadAi(): AiSettings {
  try { return { ...DEFAULT_AI_SETTINGS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return DEFAULT_AI_SETTINGS; }
}
export function saveAi(s: AiSettings) { localStorage.setItem(KEY, JSON.stringify(s)); }

export function breakdown(input: BreakdownInput) {
  const allowNano = typeof (globalThis as { LanguageModel?: unknown }).LanguageModel !== 'undefined';
  return runBreakdown(providersFrom(loadAi(), { allowNano }), input);
}
