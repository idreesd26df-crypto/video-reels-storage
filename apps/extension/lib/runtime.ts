// Talking to the extension from a content script that may outlive it.
// After the extension is reloaded or updated, a script already in an open tab is cut off ("orphaned"):
// chrome.runtime.id is gone and sendMessage throws "Extension context invalidated" (sometimes synchronously),
// or its promise never settles. Every call here ends, with an answer, a timeout or "orphaned".
import { TimeoutError, withTimeout } from '@vl/core';
import type { SaveOutcome } from './messages';

export type AskResult<T = unknown> =
  | { kind: 'answer'; value: T }
  | { kind: 'timeout' }
  | { kind: 'orphaned' }
  | { kind: 'error'; error: string };

const INVALIDATED = /context invalidated/i;

/** True when the error means this copy of the script can no longer reach its extension. */
export function isInvalidated(e: unknown): boolean {
  return INVALIDATED.test(e instanceof Error ? e.message : String(e));
}

/** False once the extension that put this script here was reloaded, updated or removed. Never throws. */
export function contextAlive(runtime: () => { id?: string } | undefined): boolean {
  try { return !!runtime()?.id; } catch { return false; }
}

/**
 * Sends a message and always settles within `ms`. `alive` (contextAlive in the content script) turns any failure
 * into "orphaned" once the extension is gone, whatever the error says (e.g. chrome.runtime itself is undefined).
 */
export async function askExtension<T>(send: (msg: unknown) => Promise<T> | undefined, msg: unknown, ms: number, alive: () => boolean = () => true): Promise<AskResult<T>> {
  const failed = (e: unknown): AskResult<T> => (isInvalidated(e) || !alive() ? { kind: 'orphaned' } : { kind: 'error', error: e instanceof Error ? e.message : String(e) });
  let p: Promise<T> | undefined;
  try { p = send(msg); } catch (e) { return failed(e); }
  if (!p || typeof (p as Promise<T>).then !== 'function') return { kind: 'orphaned' };
  try { return { kind: 'answer', value: await withTimeout(p, ms) }; }
  catch (e) { return e instanceof TimeoutError && alive() ? { kind: 'timeout' } : failed(e); }
}

/** Element id of the page button's host; every copy of the script uses it, so old copies' buttons can be found. */
export const HOST_ID = 'vl-save-host';
/** Attribute on <html> naming the copy of the script that owns the button now (the newest one). */
export const OWNER_ATTR = 'data-vl-owner';

interface El { getAttribute(n: string): string | null; remove(): void }
interface Root { getAttribute(n: string): string | null; setAttribute(n: string, v: string): void; querySelectorAll(sel: string): ArrayLike<El> }

/** Makes this copy the owner of the page button. Called once when the script starts. */
export function claimPage(root: Root, token: string): void { root.setAttribute(OWNER_ATTR, token); }

/**
 * True while no newer copy of the script has taken over the page. A missing mark (a site that rewrote <html>'s
 * attributes) is claimed again rather than read as "taken over", so the button doesn't vanish.
 */
export function ownsPage(root: Root, token: string): boolean {
  const owner = root.getAttribute(OWNER_ATTR);
  if (owner === null || owner === '') { root.setAttribute(OWNER_ATTR, token); return true; }
  return owner === token;
}

/**
 * Removes page buttons left by older copies of the script (an orphaned one, or an older version that keeps adding its own).
 * Only the owner does this, so two copies never remove each other's button back and forth. Returns how many it removed.
 */
export function removeStaleButtons(root: Root, token: string): number {
  if (!ownsPage(root, token)) return 0;
  const all = Array.from(root.querySelectorAll(`[id="${HOST_ID}"]`));
  let n = 0;
  for (const el of all) if (el.getAttribute(OWNER_ATTR) !== token) { el.remove(); n++; }
  return n;
}

/** Plain words for a save the extension didn't answer. */
export const NO_ANSWER = 'The extension did not answer in time';
export const UPDATED = 'Extension updated · click to reload page';

/** Turns the extension's answer to a save into what the page button shows; null means this script was cut off (show UPDATED). */
export function saveOutcomeFrom(r: AskResult<unknown>): SaveOutcome | null {
  if (r.kind === 'orphaned') return null;
  if (r.kind === 'timeout') return { ok: false, error: NO_ANSWER };
  if (r.kind === 'error') return { ok: false, error: r.error || 'No answer from the extension' };
  const res = r.value as { ok?: boolean; data?: SaveOutcome; error?: string } | null | undefined;
  if (res?.ok && res.data) return res.data;
  return { ok: false, error: res?.error ?? 'No answer from the extension' };
}
