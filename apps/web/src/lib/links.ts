// The same link reader the server uses, so the save screen can say what it found before saving.
import { findLink, parseVideoLink, isShortLink, linkSite } from '../../../../supabase/functions/_shared/links';
export { extractVideoLinks, linksFromExport, parseVideoLink } from '../../../../supabase/functions/_shared/links';

export function linkPreview(text: string): string | null {
  const link = findLink(text);
  if (!link) return null;
  if (isShortLink(link)) return `${linkSite(link)} share link`;
  const v = parseVideoLink(link);
  if (!v) return null;
  return v.platform === 'youtube' ? (v.format === 'short' ? 'YouTube Short' : 'YouTube video') : v.platform === 'instagram' ? 'Instagram Reel or post' : `${linkSite(v.url)} ${v.platform === 'x' || v.platform === 'xiaohongshu' || v.platform === 'pinterest' ? 'post' : 'video'}`;
}

/** A save's line in the list: what kind of link it is and the video's own ID ("YouTube video · abcdefghijk"), or the share link. */
export function linkLabel(text: string): string {
  const link = findLink(text);
  const kind = linkPreview(text) ?? 'Link';
  if (!link) return kind;
  const v = isShortLink(link) ? null : parseVideoLink(link);
  return v ? `${kind} · ${v.platform_id}` : `${kind} · ${link.replace(/^https?:\/\/(www\.)?/, '')}`;
}
