import { aiErrorMessage } from '@vl/core';
import { sb } from './client';

export interface Script {
  kind: 'script'; hooks: string[]; beats: { label: string; say: string; show: string }[]; on_screen_text: string[];
  cta: string; caption: string; hashtags: string[]; length_seconds: number | null;
}
export interface Brief {
  kind: 'brief'; title: string; persona: string; hook: string; shots: { shot: string; direction: string; seconds: number | null }[];
  broll: string[]; cta: string; dos: string[]; donts: string[]; deliverables: string[];
}
export type AssistResult = Script | Brief;
export interface AssistInput { product?: string; niche?: string; angle?: string; platform?: string; seconds?: number }

/** Calls one of the app's server functions; failures throw with the function's own message where it gave one. */
export async function callFunction<T = unknown>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await sb().functions.invoke(name, { body });
  if (error) {
    let msg = error.message;
    let code: unknown;
    try { const b = await (error as { context?: Response }).context?.json(); if (b?.error) msg = String(b.error); else if (b?.note) msg = String(b.note); code = b?.code; } catch { /* keep the generic one */ }
    // A busy AI ("Gemini answered 503" or the ai_busy code) reads as one plain sentence; other messages are kept
    throw new Error(/Failed to send|Failed to fetch|NetworkError/i.test(msg) ? 'Could not reach the server. Check your connection and try again.' : aiErrorMessage(msg, code));
  }
  return data as T;
}

/** Asks the server's free AI for a script or a creator brief from a saved video. Throws with a readable message. */
export async function askAssist(kind: 'script' | 'brief', videoId: string, input: AssistInput): Promise<{ result: AssistResult; left: number | null }> {
  const data = await callFunction<{ result?: AssistResult; left?: number; error?: string; code?: string }>('ai-assist', { kind, videoId, input });
  if (!data?.result) throw new Error(aiErrorMessage(data?.error ?? 'No answer from the AI', data?.code));
  return { result: data.result, left: typeof data.left === 'number' ? data.left : null };
}

/** Fetches a saved video's title, thumbnail, creator and latest views again from YouTube or TikTok. */
export async function refreshDetails(videoId: string): Promise<{ filled: string[]; note?: string }> {
  const data = await callFunction<{ filled?: string[]; note?: string }>('enrich-video', { videoId });
  return { filled: Array.isArray(data?.filled) ? data.filled : [], note: data?.note };
}

/** What a refresh found, in a few words. */
export function refreshMessage(r: { filled: string[]; note?: string }): { text: string; ok: boolean } {
  if (r.filled.includes('title') || r.filled.includes('thumbnail_url')) return { text: 'Details filled in', ok: true };
  if (r.filled.includes('stats')) return { text: 'Views and likes updated', ok: true };
  if (r.note) return { text: `Couldn't refresh: ${r.note}`, ok: false };
  return { text: 'Nothing new to add', ok: true };
}

/** A script or brief as plain text, to copy into notes, a doc or a message to a creator. */
export function assistText(r: AssistResult): string {
  if (r.kind === 'script') {
    return [
      'HOOK OPTIONS', ...r.hooks.map((h, i) => `${i + 1}. ${h}`), '',
      'BEATS', ...r.beats.map((b, i) => `${i + 1}. ${b.label}: ${b.say}${b.show ? `\n   On screen: ${b.show}` : ''}`), '',
      r.on_screen_text.length ? `TEXT ON SCREEN\n${r.on_screen_text.map((t) => `- ${t}`).join('\n')}\n` : '',
      r.cta ? `CTA: ${r.cta}` : '',
      r.caption ? `CAPTION: ${r.caption}${r.hashtags.length ? ` ${r.hashtags.map((h) => `#${h}`).join(' ')}` : ''}` : '',
      r.length_seconds ? `LENGTH: about ${r.length_seconds}s` : '',
    ].filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n').trim();
  }
  return [
    r.title.toUpperCase(), '',
    r.persona ? `PERSONA: ${r.persona}` : '',
    r.hook ? `HOOK: ${r.hook}` : '', '',
    'SHOTS', ...r.shots.map((s, i) => `${i + 1}. ${s.shot}${s.seconds ? ` (${s.seconds}s)` : ''}${s.direction ? ` - ${s.direction}` : ''}`), '',
    r.broll.length ? `B-ROLL\n${r.broll.map((b) => `- ${b}`).join('\n')}\n` : '',
    r.cta ? `CTA: ${r.cta}` : '',
    r.dos.length ? `\nDO\n${r.dos.map((d) => `- ${d}`).join('\n')}` : '',
    r.donts.length ? `\nDON'T\n${r.donts.map((d) => `- ${d}`).join('\n')}` : '',
    r.deliverables.length ? `\nDELIVER\n${r.deliverables.map((d) => `- ${d}`).join('\n')}` : '',
  ].filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n').trim();
}

/** Reads a script or brief kept on a pipeline item (null if it isn't one). */
export function asAssist(v: unknown): AssistResult | null {
  if (!v || typeof v !== 'object') return null;
  const k = (v as { kind?: unknown }).kind;
  if (k === 'script' && Array.isArray((v as Script).hooks) && Array.isArray((v as Script).beats)) return v as Script;
  if (k === 'brief' && Array.isArray((v as Brief).shots)) return v as Brief;
  return null;
}
