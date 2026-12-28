// Creator profile pages where the page button offers "Track" (kept free of chrome.* and the DOM so it can be tested).
import { parseAccountLink, type AccountLink } from '../../../supabase/functions/_shared/links';

/** The creator behind this page if it is a profile page (YouTube channel, TikTok profile, Instagram profile), else null. */
export function profilePage(href: string): AccountLink | null {
  let u: URL; try { u = new URL(href); } catch { return null; }
  // A video page is never a profile page, even where the address looks like one
  const path = u.pathname;
  if (u.searchParams.has('v') || /^\/(watch|embed\/|live\/|shorts\/[A-Za-z0-9_-]{6,})/.test(path) || /\/video\/\d/.test(path)
    // A single Reel or post has a code after reel/, reels/, p/ or tv/; /<name>/reels/ alone is the profile's Reels tab
    || /^\/([A-Za-z0-9._]+\/)?(reel|reels|p|tv)\/[A-Za-z0-9_-]{5,}/.test(path)) return null;
  return parseAccountLink(href);
}

/** The Track button's words for a profile: "Track @name", or "Track this channel" for a channel ID. */
export function trackLabel(a: AccountLink): string {
  if (a.platform === 'youtube' && !a.handle.startsWith('@')) return 'Track this channel';
  const name = a.handle.replace(/^@/, '');
  return `Track @${name.length > 22 ? `${name.slice(0, 21)}…` : name}`;
}
