// 0.13.0 Similar channels: reads the YouTube Data API's own answers. A channel counts as similar when several of its
// recent videos match the same words; nothing is guessed about it beyond that.
export interface SimilarChannel {
  id: string; title: string; handle: string | null; url: string; about: string | null; thumb: string | null; country: string | null;
  subscribers: number | null; videos: number | null; views: number | null;
  /** How many of the 50 best matching videos are theirs, and one of them. */
  matches: number; example: string | null;
}
const obj = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, any>) : {});
const count = (v: unknown) => (typeof v === 'string' && /^\d{1,15}$/.test(v) ? Number(v) : null);

/** Search answers write & ' " < > as HTML codes, unlike YouTube's other answers. */
const plain = (s: string) => s.replace(/&(quot|#39|lt|gt|amp);/g, (_, c) => (({ quot: '"', '#39': "'", lt: '<', gt: '>', amp: '&' }) as Record<string, string>)[c]!);

/** The channels behind a search answer's videos, most matching videos first. */
export function channelsInSearch(body: unknown): { id: string; matches: number; example: string | null }[] {
  const seen = new Map<string, { id: string; matches: number; example: string | null }>();
  for (const it of (Array.isArray(obj(body).items) ? obj(body).items : [])) {
    const s = obj(obj(it).snippet); const id = s.channelId;
    if (typeof id !== 'string' || !/^UC[\w-]{22}$/.test(id)) continue;
    const c = seen.get(id) ?? { id, matches: 0, example: typeof s.title === 'string' ? plain(s.title).slice(0, 200) : null };
    c.matches++; seen.set(id, c);
  }
  return [...seen.values()].sort((a, b) => b.matches - a.matches);
}

export function similarChannels(found: ReturnType<typeof channelsInSearch>, body: unknown): SimilarChannel[] {
  const rows = new Map<string, Record<string, any>>((Array.isArray(obj(body).items) ? obj(body).items : []).map((c: any) => [String(obj(c).id), obj(c)]));
  return found.flatMap((f) => {
    const c = rows.get(f.id); if (!c) return [];
    const s = obj(c.snippet); const st = obj(c.statistics);
    const handle = typeof s.customUrl === 'string' && /^@[\w.\-·]{3,40}$/u.test(s.customUrl) ? s.customUrl : null;
    const thumb = obj(obj(s.thumbnails).default).url;
    return [{ id: f.id, title: String(s.title ?? '').slice(0, 120), handle, url: `https://www.youtube.com/channel/${f.id}`,
      about: typeof s.description === 'string' && s.description.trim() ? s.description.trim().slice(0, 1000) : null,
      thumb: typeof thumb === 'string' && thumb.startsWith('https://') ? thumb : null, country: typeof s.country === 'string' ? s.country.slice(0, 2) : null,
      subscribers: st.hiddenSubscriberCount === true ? null : count(st.subscriberCount), videos: count(st.videoCount), views: count(st.viewCount), matches: f.matches, example: f.example }];
  });
}
