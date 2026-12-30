// 0.19.0: who made a shared video, for "Add to Competitors" from a phone. Only TikTok's and YouTube's own public embed
// answers are asked (no key, one request, on the user's press). No npm imports, so it runs in Deno and in Node tests.
import type { VideoLink } from './links.ts';

/** The creator's profile address from the site's public embed answer, or null where there is none (Instagram needs a key). */
export async function askCreator(v: VideoLink, f: typeof fetch = fetch): Promise<string | null> {
  const api = v.platform === 'tiktok' ? 'https://www.tiktok.com/oembed' : v.platform === 'youtube' ? 'https://www.youtube.com/oembed' : null;
  if (!api) return null;
  const res = await f(`${api}?format=json&url=${encodeURIComponent(v.url)}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(6000) });
  if (!res.ok) return null;
  const url = ((await res.json()) as { author_url?: unknown }).author_url;
  return typeof url === 'string' ? url : null;
}

/** "Added @made.up to Competitors in viral" / "@made.up is already in Competitors in viral". */
export function creatorMessage(d: { status: string; handle: string; display_name?: string | null; library_name?: string | null }): string {
  // Some sites know a creator only by a long number or code: then the name, or nothing, is clearer
  const name = d.display_name || (/^[\w.-]{1,30}$/.test(d.handle) && /[a-z]/i.test(d.handle) ? `@${d.handle}` : d.handle.startsWith('@') ? d.handle : 'The creator'), lib = d.library_name ?? 'your library';
  return d.status === 'exists' ? `${name} is already in Competitors in ${lib}` : `${name} is now in Competitors in ${lib}`;
}
