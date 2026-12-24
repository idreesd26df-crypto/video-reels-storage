import type { Msg, Reply } from '../../lib/messages';

export async function ask<T>(msg: Msg): Promise<T> {
  const res = (await chrome.runtime.sendMessage(msg)) as Reply<T>;
  if (!res?.ok) throw new Error(res?.error ?? 'No answer from the extension');
  return res.data;
}

export async function readActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) return null;
  const res = await chrome.tabs.sendMessage(tab.id, { type: 'read-page' }).catch(() => null);
  return res?.ok ? res.data : null;
}
