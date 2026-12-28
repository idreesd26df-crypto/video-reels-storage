// 0.9.2: who a creator is (bio, picture, category, link), from what their open profile page already loaded, and a guess at
// their niche. Nothing here fetches anything; unknown stays undefined.
import { get } from './readers/common';

export interface CreatorProfile { bio?: string; avatar_url?: string; category?: string; link?: string; verified?: boolean }

const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
const https = (v: unknown) => (typeof v === 'string' && /^https:\/\/[^\s"'<>]{1,2040}$/.test(v) ? v : undefined);
/** A bio link as people write it ("example.com/shop"); only web addresses. */
function webLink(v: unknown): string | undefined {
  const t = text(v, 500); if (!t) return undefined;
  try { const u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`); return /^https?:$/.test(u.protocol) && u.hostname.includes('.') ? u.href : undefined; } catch { return undefined; }
}
function clean(p: CreatorProfile): CreatorProfile | null {
  const out = Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined)) as CreatorProfile;
  return out.bio || out.avatar_url || out.category || out.link ? out : null;
}

/** The profile of `handle` anywhere in JSON the page loaded (its embedded data or an answer it asked for); null when it isn't there. */
export function parseCreatorProfile(platform: 'tiktok' | 'instagram', body: unknown, handle: string, maxNodes = 30000): CreatorProfile | null {
  const h = handle.toLowerCase(); let seen = 0; let found: CreatorProfile | null = null;
  const walk = (v: unknown, depth: number) => {
    if (found || !v || typeof v !== 'object' || depth > 16 || ++seen > maxNodes) return;
    if (!Array.isArray(v)) {
      const o = v as Record<string, unknown>;
      if (platform === 'tiktok' && String(o.uniqueId ?? '').toLowerCase() === h && 'signature' in o) {
        const cat = text(get(o, ['commerceUserInfo', 'category']), 80);
        found = clean({ bio: text(o.signature, 1000), avatar_url: https(o.avatarMedium) ?? https(o.avatarLarger) ?? https(o.avatarThumb),
          category: cat && !/^(others?|none|unknown)$/i.test(cat) ? cat : undefined, link: webLink(get(o, ['bioLink', 'link'])), ...(typeof o.verified === 'boolean' ? { verified: o.verified } : {}) });
        return;
      }
      if (platform === 'instagram' && String(o.username ?? '').toLowerCase() === h && 'biography' in o) {
        found = clean({ bio: text(o.biography, 1000), avatar_url: https(get(o, ['hd_profile_pic_url_info', 'url'])) ?? https(o.profile_pic_url_hd) ?? https(o.profile_pic_url),
          category: text(o.category_name, 80) ?? text(o.category, 80), link: webLink(o.external_url) ?? webLink(get(o, ['bio_links', '0', 'url'])),
          ...(typeof o.is_verified === 'boolean' ? { verified: o.is_verified } : {}) });
        return;
      }
    }
    for (const x of Object.values(v)) walk(x, depth + 1);
  };
  walk(body, 0);
  return found;
}

/** What the open profile page shows about its creator: its embedded data first, then its header (only when that is this profile's). */
export function readCreatorProfile(doc: Document, platform: 'tiktok' | 'instagram', handle: string): CreatorProfile | null {
  const h = handle.toLowerCase();
  const key = platform === 'tiktok' ? '"signature"' : '"biography"';
  for (const s of Array.from(doc.querySelectorAll('script[type="application/json"]'))) {
    const t = s.textContent ?? '';
    if (!t.includes(key) || !t.toLowerCase().includes(`"${h}"`)) continue;
    try { const p = parseCreatorProfile(platform, JSON.parse(t), h); if (p) return p; } catch { /* not JSON */ }
  }
  const src = (e: Element | null | undefined) => https(e?.getAttribute('src'));
  if (platform === 'tiktok') {
    const shown = (doc.querySelector('[data-e2e="user-title"], [data-e2e="user-subtitle"]')?.textContent ?? '').trim().replace(/^@/, '').toLowerCase();
    if (shown !== h) return null;
    return clean({ bio: text(doc.querySelector('[data-e2e="user-bio"]')?.textContent, 1000), avatar_url: src(doc.querySelector('[data-e2e="user-avatar"] img')), link: webLink(doc.querySelector('[data-e2e="user-link"]')?.textContent) });
  }
  const header = doc.querySelector('main header') ?? doc.querySelector('header');
  if (!header || !Array.from(header.querySelectorAll('h1, h2, a, span')).some((e) => (e.textContent ?? '').trim().toLowerCase() === h)) return null;
  // The bio is the first free text after the counts (names, buttons, links and highlights are left out)
  const following = header.querySelector('a[href$="/following/"]');
  const bio = following ? Array.from(header.querySelectorAll('[dir="auto"], h1')).find((e) => (following.compareDocumentPosition(e) & 4) && !e.closest('a, button, li, [role="button"]')
    && (e.textContent ?? '').trim().length > 1) : null;
  return clean({ bio: text((bio as HTMLElement | null | undefined)?.textContent, 1000), avatar_url: src(header.querySelector('img')) });
}

const NICHES: [string, RegExp][] = [
  ['Kitchen & cooking', /\b(kitchen|cook(ing)?|recipes?|air ?fryer|blender|baking|bak(e|er|ery)|chef|foodie|food|meal ?prep)\b/i],
  ['Home & cleaning', /\b(home ?(decor|finds|hacks|organi[sz]ation)|clean(ing|er)?|organi[sz](e|ing|er|ation)|interior|laundry|decor)\b/i],
  ['Beauty & skincare', /\b(beauty|make ?up|skin ?care|lipstick|lashes|nails?|hair ?(care|style|styling)?|serum|cosmetics?)\b/i],
  ['Fashion & style', /\b(fashion|outfits?|ootd|style|dress(es)?|streetwear|jewell?ery|sneakers|thrift(ing)?)\b/i],
  ['Fitness & health', /\b(fitness|gym|workouts?|weight ?loss|yoga|protein|muscle|wellness|health(y)?|running)\b/i],
  ['Tech & gadgets', /\b(tech|gadgets?|iphone|android|laptop|pc ?(build|setup)|smart ?home|desk ?setup|ai ?tools?|software|coding)\b/i],
  ['Gaming', /\b(gam(e|er|ers|es|ing|eplay)|roblox|minecraft|fortnite|xbox|playstation|ps5|twitch|esports)\b/i],
  ['Money & business', /\b(business|entrepreneur|side ?hustle|invest(ing|or)?|finance|money|dropship(ping)?|ecom(merce)?|marketing|tiktok ?shop)\b/i],
  ['Parenting & kids', /\b(mom(life)?|mum|dad(life)?|baby|babies|toddlers?|kids?|parent(ing)?|newborn)\b/i],
  ['Pets & animals', /\b(dogs?|cats?|puppy|puppies|kittens?|pets?|animals?)\b/i],
  ['Travel', /\b(travel(ling|ing)?|trip|vacation|hotels?|flight|beach|explore the world|wanderlust)\b/i],
  ['Comedy & entertainment', /\b(comedy|funny|memes?|skits?|prank(s)?|jokes?|humou?r)\b/i],
  ['Music & dance', /\b(music|songs?|singer|dance(r|rs)?|dancing|rapper|producer|guitar|piano|dj)\b/i],
  ['Education', /\b(learn(ing)?|teacher|education(al)?|history|science|facts|study|language)\b/i],
  ['Sports', /\b(football|soccer|basketball|nba|nfl|cricket|tennis|ufc|boxing|sports?)\b/i],
  ['Cars & vehicles', /\b(cars?|automotive|motorcycles?|truck|supercars?|bmw|drift(ing)?)\b/i],
  ['DIY & crafts', /\b(diy|crafts?|crochet|knitting|woodwork(ing)?|handmade|3d ?print(ing|s)?)\b/i],
];

/**
 * A best guess at a creator's niche from the words in their bio (counted three times) and captions. It is a guess and must be
 * shown as one; null when too little points one way.
 */
export function guessNiche(bio: string | null | undefined, captions: (string | null | undefined)[]): string | null {
  // "#fyp #foryou" say nothing about a niche; other hashtags do ("#kitchenhacks" counts through its first word)
  const words = (t: string) => t.replace(/#/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2');
  const caps = captions.filter((c): c is string => !!c).slice(0, 200).map(words); const b = words(bio ?? '');
  const scored = NICHES.map(([name, re]) => ({ name, n: (re.test(b) ? 3 : 0) + caps.filter((c) => re.test(c)).length })).sort((x, y) => y.n - x.n);
  const [a, c] = [scored[0]!, scored[1]!];
  return a.n >= 3 && a.n > c.n ? a.name : null;
}
