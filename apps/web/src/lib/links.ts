// The same link reader the server uses, so the save screen can say what it found before saving.
import { findLink, parseVideoLink, isShortLink } from '../../../../supabase/functions/_shared/links';
export { extractVideoLinks, linksFromExport, parseVideoLink } from '../../../../supabase/functions/_shared/links';

export function linkPreview(text: string): string | null {
  const link = findLink(text);
  if (!link) return null;
  if (isShortLink(link)) return link.includes('instagram') ? 'Instagram share link' : 'TikTok share link';
  const v = parseVideoLink(link);
  if (!v) return null;
  return v.platform === 'youtube' ? (v.format === 'short' ? 'YouTube Short' : 'YouTube video') : v.platform === 'tiktok' ? 'TikTok video' : 'Instagram Reel or post';
}
