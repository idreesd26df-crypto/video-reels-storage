import type { ReadResult } from '@vl/core';
import type { Msg, Reply } from '../../lib/messages';

export async function ask<T>(msg: Msg): Promise<T> {
  const res = (await chrome.runtime.sendMessage(msg)) as Reply<T>;
  if (!res?.ok) throw new Error(res?.error ?? 'No answer from the extension');
  return res.data;
}

async function activeTabId() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab?.id;
}

export async function readActiveTab(): Promise<ReadResult | null> {
  const id = await activeTabId();
  if (!id) return null;
  const res = await chrome.tabs.sendMessage(id, { type: 'read-page' }).catch(() => null);
  return res?.ok ? res.data : null;
}

/** YouTube captions from the page, if the video has them. */
export async function readTranscript(): Promise<string | undefined> {
  const id = await activeTabId();
  if (!id) return undefined;
  const res = await chrome.tabs.sendMessage(id, { type: 'read-transcript' }).catch(() => null);
  return res?.ok && typeof res.data === 'string' ? res.data : undefined;
}
