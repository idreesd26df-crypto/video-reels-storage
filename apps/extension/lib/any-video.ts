// 0.16.0: the videos of a page on any site, for the popup's Download. Reads only what the page has already loaded: its
// players, the addresses in its own data, and what it fetched. No new requests. Never YouTube (its rules don't allow it).

/** One way to get a video: a plain file, a stream (HLS playlist), or a picture file with its separate sound. */
export interface AnyFile { url: string; kind: 'file' | 'hls'; audio?: string; w: number; h: number }
export interface PageVideos {
  /** The video you are looking at, best first. */
  main: AnyFile[];
  /** Other videos the page holds. */
  others: AnyFile[];
  title: string;
  poster: string | null;
  /** The page's player uses copy protection. */
  locked: boolean;
  /** Players of other sites inside the page, which only open on their own page. */
  players: string[];
}

/**
 * Runs inside the page (chrome.scripting, the page's own world), so it must not use anything outside itself.
 * What it returns comes from the page: check it with `cleanVideos`.
 */
export function findVideos(): PageVideos {
  type F = PageVideos['main'][number];
  const ADDRESS = /https?:(?:\\?\/|\\u002[fF]){2}[^\s"'<>\\]*(?:\\(?:\/|u002[fF6]|u0026)[^\s"'<>\\]*)*/g;
  const plain = (s: string) => s.replace(/\\u002[fF]/g, '/').replace(/\\u0026/g, '&').replace(/\\\//g, '/').replace(/&amp;/g, '&');
  const kind = (u: string): F['kind'] | null => { const p = u.split(/[?#]/)[0]!; return /\.m3u8$/i.test(p) ? 'hls' : /\.(mp4|webm|mov|m4v)$/i.test(p) || /[?&]mime_type=video_mp4/.test(u) ? 'file' : null; };
  const size = (u: string): [number, number] => {
    const wh = u.match(/(?:^|\D)(\d{3,4})x(\d{3,4})(?:\D|$)/), p = u.match(/(?:^|[^a-z\d])(2160|1440|1080|720|540|480|360|240)(?:p|w|[._/-])/i) ?? u.match(/_(2160|1440|1080|720|540|480|360|240)w?[._]/);
    return wh ? [+wh[1]!, +wh[2]!] : [0, p ? +p[1]! : 0];
  };
  const found = new Map<string, F & { mine: boolean }>();
  const add = (raw: unknown, mine: boolean, extra: Partial<F> = {}) => {
    if (typeof raw !== 'string' || raw.length > 4000 || found.size > 300) return;
    let u: URL; try { u = new URL(plain(raw), location.href); } catch { return; }
    if (!/^https?:$/.test(u.protocol)) return;
    const k = extra.kind ?? kind(u.href); if (!k) return;
    // The same file under another query (a refreshed link) counts once
    const key = u.origin + u.pathname, had = found.get(key), [w, h] = size(u.pathname);
    if (had) { had.mine ||= mine; had.w ||= extra.w ?? 0; had.h ||= extra.h ?? 0; had.audio ??= extra.audio; return; }
    found.set(key, { url: u.href, kind: k, w: extra.w || w, h: extra.h || h, audio: extra.audio, mine });
  };
  const area = (v: Element) => { const r = v.getBoundingClientRect(); return Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)); };
  // Players inside web components too (Reddit)
  const videos: HTMLVideoElement[] = [], roots: (Document | ShadowRoot)[] = [document];
  for (let i = 0; i < roots.length && i < 400; i++) {
    videos.push(...roots[i]!.querySelectorAll('video'));
    for (const e of roots[i]!.querySelectorAll('*')) if (e.shadowRoot) roots.push(e.shadowRoot);
  }
  const big = videos.filter((v) => area(v) > 0).sort((a, b) => Number(!b.paused) - Number(!a.paused) || area(b) - area(a))[0] ?? videos[0];
  for (const v of videos) for (const s of [v.currentSrc, v.src, ...Array.from(v.querySelectorAll('source'), (x) => x.src)]) if (s && !s.startsWith('blob:')) add(s, v === big, { kind: kind(s) ?? 'file', ...(s === v.currentSrc ? { w: v.videoWidth, h: v.videoHeight } : {}) });

  // The data the page's own player was given (React keeps it on the elements around the player)
  const seen = new Set<object>(); let left = 6000;
  const walk = (x: unknown, depth: number, near: { w?: number; h?: number }): void => {
    if (left-- <= 0 || depth > 9) return;
    if (typeof x === 'string') { if (x.length < 4000 && /^https?:/.test(x)) add(x, true, near); else if (x.length < 400_000 && /\.(mp4|m3u8)/.test(x)) for (const m of x.match(ADDRESS) ?? []) add(m, true); return; }
    if (!x || typeof x !== 'object' || seen.has(x) || x instanceof Node || x === window) return;
    seen.add(x);
    let keys: string[]; try { keys = Object.keys(x).slice(0, 80); } catch { return; }
    const o = x as Record<string, unknown>, n = (k: string) => (typeof o[k] === 'number' ? (o[k] as number) : undefined);
    const own = { w: n('width'), h: n('height') };
    for (const k of keys) { if (/^(children|_owner|return|child|sibling|alternate|stateNode|ref|store|dispatch)$/.test(k)) continue; let v: unknown; try { v = o[k]; } catch { continue; } if (typeof v === 'string' || (v && typeof v === 'object')) walk(v, depth + 1, own.w ? own : near); }
  };
  // Up from the player, as long as it is still the only one around: in a feed the next posts have their own
  for (let e: Element | null | undefined = big, i = 0; e && i < 25; e = e.parentElement ?? (e.getRootNode() as ShadowRoot).host, i++) {
    if (i && e.querySelectorAll('video').length > 1) break;
    for (const k of Object.keys(e)) if (k.startsWith('__reactProps$')) walk((e as unknown as Record<string, unknown>)[k], 0, {});
    let f = (e as unknown as Record<string, { memoizedProps?: unknown; return?: unknown } | undefined>)[Object.keys(e).find((k) => k.startsWith('__reactFiber$')) ?? ''];
    for (let j = 0; f && j < 6; j++, f = f.return as typeof f) { if (f.memoizedProps) walk(f.memoizedProps, 0, {}); }
    for (const a of Array.from(e.attributes)) if (/\.(mp4|m3u8)/.test(a.value)) for (const m of a.value.replace(/&quot;/g, '"').match(ADDRESS) ?? []) add(m, true);
  }

  // Bilibili lists picture and sound apart
  const play = (window as unknown as { __playinfo__?: { data?: { dash?: { video?: Record<string, unknown>[]; audio?: Record<string, unknown>[] }; durl?: { url?: string }[] } } }).__playinfo__?.data;
  const sound = play?.dash?.audio?.slice().sort((a, b) => Number(b.bandwidth) - Number(a.bandwidth))[0]?.baseUrl;
  for (const v of play?.dash?.video ?? []) if (/^avc|^hev|^hvc/.test(String(v.codecs))) add(v.baseUrl, true, { kind: 'file', w: Number(v.width) || 0, h: Number(v.height) || 0, audio: typeof sound === 'string' ? sound : undefined });
  for (const d of play?.durl ?? []) add(d.url, true, { kind: 'file' });

  // The page's own description of its video, its inline data, and what it fetched
  for (const m of document.querySelectorAll('meta[property="og:video"],meta[property="og:video:url"],meta[property="og:video:secure_url"],meta[name="twitter:player:stream"],meta[itemprop="contentUrl"],link[itemprop="contentUrl"]')) add(m.getAttribute('content') ?? m.getAttribute('href'), true);
  let read = 0;
  for (const s of document.scripts) {
    const t = s.textContent ?? ''; if (s.src || read > 12_000_000 || !/m3u8|mp4|mime_type=video/.test(t)) continue;
    read += t.length;
    for (const m of t.match(ADDRESS) ?? []) add(m, false);
  }
  for (const e of performance.getEntriesByType('resource')) add(e.name, false);

  // Belongs to the video you look at: shares a long id with its picture or with the page's address
  const poster = big?.poster || document.querySelector<HTMLMetaElement>('meta[property="og:image"]')?.content || null;
  const ids = `${big?.poster ?? ''} ${big?.currentSrc ?? ''} ${location.pathname}${location.search}`.match(/[A-Za-z\d]{8,}/g)?.filter((x) => /\d/.test(x) && /^(?!\d{3,4}x)/.test(x)) ?? [];
  const all = [...found.values()];
  for (const f of all) if (ids.some((i) => f.url.split('?')[0]!.includes(i))) f.mine = true;
  const out = ({ mine: _, ...f }: F & { mine: boolean }): F => f;
  const players = Array.from(document.querySelectorAll('iframe'), (f) => f.src).filter((s) => /^https:/.test(s) && /player|embed|video/i.test(s) && !/recaptcha|ads?\.|doubleclick/.test(s)).slice(0, 5);
  return { main: all.filter((f) => f.mine).map(out), others: all.filter((f) => !f.mine).map(out), title: (document.querySelector<HTMLMetaElement>('meta[property="og:title"]')?.content || document.title).slice(0, 300), poster, locked: !!big?.mediaKeys, players };
}

const NEVER = /(^|\.)(youtube(-nocookie)?\.com|youtu\.be|googlevideo\.com|ytimg\.com)$/i;
/** Sites with their own Download button, and YouTube, are left to their own pages. */
export function anySite(url: string | undefined): boolean {
  try { const u = new URL(url ?? ''); return /^https?:$/.test(u.protocol) && !NEVER.test(u.hostname) && !/(^|\.)(tiktok|instagram)\.com$/.test(u.hostname); } catch { return false; }
}
/** An address of a video file, https only and never YouTube's; null for anything else. */
export function fileAddress(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 4000) return null;
  try { const u = new URL(raw); if (u.protocol === 'http:') u.protocol = 'https:'; return u.protocol === 'https:' && !u.username && !NEVER.test(u.hostname) ? u.href : null; } catch { return null; }
}
/** "1080" for 1920x1080 and for 1080x1920; 0 when the page doesn't say. */
export const lines = (f: { w: number; h: number }) => (f.w && f.h ? Math.min(f.w, f.h) : f.h);
const text = (x: unknown, n: number) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim().slice(0, n) : '');

/** What the page answered, checked: it could say anything. */
export function cleanVideos(raw: unknown): PageVideos {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const list = (x: unknown) => (Array.isArray(x) ? x.slice(0, 300) : []).flatMap((f: Partial<AnyFile> | null): AnyFile[] => {
    const url = fileAddress(f?.url), n = (v: unknown) => (typeof v === 'number' && v > 0 && v < 10000 ? Math.round(v) : 0);
    return url && (f!.kind === 'file' || f!.kind === 'hls') ? [{ url, kind: f!.kind, w: n(f!.w), h: n(f!.h), ...(fileAddress(f!.audio) ? { audio: fileAddress(f!.audio)! } : {}) }] : [];
  });
  let main = list(r.main), others = list(r.others);
  // A player fed by a stream names no file: the streams the page fetched are its
  if (!main.length && others.some((f) => f.kind === 'hls')) { main = others.filter((f) => f.kind === 'hls'); others = others.filter((f) => f.kind !== 'hls'); }
  else others = others.filter((f) => f.kind === 'file' || !main.length);
  return { main, others: others.slice(0, 6), title: text(r.title, 200), poster: fileAddress(r.poster), locked: r.locked === true, players: (Array.isArray(r.players) ? r.players : []).flatMap((p) => fileAddress(p) ?? []).slice(0, 3) };
}

/** The files to try for a quality, in order: the best that isn't above it. A stream beats a small file, which is often a preview. */
export function order(files: AnyFile[], quality: number | null): AnyFile[] {
  const fits = (f: AnyFile) => !quality || !lines(f) || lines(f) <= quality;
  const plain = files.filter((f) => f.kind === 'file').sort((a, b) => Number(fits(b)) - Number(fits(a)) || (fits(a) ? lines(b) - lines(a) : lines(a) - lines(b)));
  const streams = files.filter((f) => f.kind === 'hls').slice(0, 6);
  const top = plain[0], enough = !!top && lines(top) >= Math.min(quality ?? 720, 720);
  return (enough ? [...plain, ...streams] : [...streams, ...plain]).slice(0, 10);
}
