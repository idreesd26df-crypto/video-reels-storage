import { cleanFolder } from './download';
// 0.11.0: work the web app asks for (its Download and Refresh buttons): the extension opens each video or creator in one
// visible window, one after the other; the page script there does the work and reports back. Started only by your press
// in the web app, and stopped by its Stop button or by closing the window.
export type JobKind = 'video' | 'creator' | 'refresh';
export interface JobResult { link: string; ok: boolean; text: string }
export interface Job {
  kind: JobKind; links: string[]; at: number; tabId: number | null; running: boolean; text: string; results: JobResult[]; beat: number;
  quality: number | null; limit: number | null; skip: boolean; folder: string | null;
  /** 0.15: stopped partway (you pressed Stop, the window or Chrome was closed): Continue goes on from here. */
  paused?: boolean; /** Which link was open when it went on: its creator goes on from the videos already here. */ resumed?: number; /** Opened a second time after silence. */ again?: number;
}
/** What a page script gets for its tab. */
export interface PageJob { kind: JobKind; at: number; quality: number | null; limit: number | null; skip: boolean; folder: string | null; resume: boolean }
export const MAX_LINKS = { video: 200, creator: 50, refresh: 50 } as const;
/** A page that says nothing for this long is given up, and the next one opens. */
export const SILENT_MS = 120_000;

/** The link rebuilt from its parts, so only a TikTok or Instagram video or profile is ever opened. */
export function jobLink(kind: JobKind, raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 500) return null;
  let u: URL; try { u = new URL(raw); } catch { return null; }
  const host = u.hostname.replace(/^www\./, '');
  if (u.protocol !== 'https:') return null;
  if (host === 'tiktok.com') {
    const m = u.pathname.match(/^\/@([A-Za-z0-9._]{2,30})(?:\/video\/(\d{8,25}))?\/?$/);
    if (!m || (kind === 'video') !== !!m[2]) return null;
    return `https://www.tiktok.com/@${m[1]}${m[2] ? `/video/${m[2]}` : ''}`;
  }
  if (host !== 'instagram.com') return null;
  if (kind === 'video') { const id = u.pathname.match(/^\/(?:[A-Za-z0-9._]{1,30}\/)?(?:reels?|p)\/([A-Za-z0-9_-]{5,40})\/?$/)?.[1]; return id ? `https://www.instagram.com/reel/${id}/` : null; }
  const h = u.pathname.match(/^\/([A-Za-z0-9._]{1,30})\/?(?:reels\/?)?$/)?.[1];
  // The Posts grid lists the files; the Reels tab lists the views
  return h && !/^(reels?|p|explore|accounts|stories|direct)$/i.test(h) ? `https://www.instagram.com/${h}/${kind === 'refresh' ? 'reels/' : ''}` : null;
}

export function cleanJob(raw: unknown, now = Date.now()): Job | null {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const kind = r.kind as JobKind;
  if (!(kind === 'video' || kind === 'creator' || kind === 'refresh') || !Array.isArray(r.links)) return null;
  const links = [...new Set(r.links.slice(0, 1000).map((l) => jobLink(kind, l)).filter((l): l is string => !!l))].slice(0, MAX_LINKS[kind]);
  if (!links.length) return null;
  const num = (v: unknown, min: number, max: number) => (typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : null);
  return { kind, links, at: 0, tabId: null, running: true, text: 'Opening…', results: [], beat: now, quality: num(r.quality, 100, 4400), limit: num(r.limit, 1, 5000), skip: r.skip !== false, folder: cleanFolder(r.folder) };
}

export interface JobsApi {
  load: () => Promise<Job | null>;
  store: (j: Job) => Promise<void>;
  /** Opens a new window at this address; answers its tab. */
  open: (url: string) => Promise<number>;
  go: (tabId: number, url: string) => Promise<void>;
  close: (tabId: number) => Promise<void>;
  online?: () => boolean;
}

export function createJobs(api: JobsApi, now = () => Date.now()) {
  // One change at a time: page messages, the timer and the web app can all arrive together
  let line: Promise<unknown> = Promise.resolve();
  const turn = <T>(f: () => Promise<T>): Promise<T> => { const p = line.then(f, f); line = p.catch(() => undefined); return p; };
  async function next(j: Job, ok: boolean, text: string) {
    j.results.push({ link: j.links[j.at]!, ok, text: text.slice(0, 200) }); j.at++; j.beat = now();
    const tab = j.tabId;
    if (j.at >= j.links.length) {
      j.running = false; j.tabId = null;
      const bad = j.results.filter((r) => !r.ok).length;
      j.text = bad ? `Finished: ${j.results.length - bad} done, ${bad} failed` : 'Finished';
      await api.store(j);
      if (tab != null) await api.close(tab).catch(() => undefined);
      return;
    }
    j.text = 'Opening…'; await api.store(j);
    if (tab != null) await api.go(tab, j.links[j.at]!).catch(async () => { j.running = false; j.paused = true; j.tabId = null; j.text = 'Stopped: the window was closed'; await api.store(j); });
  }
  /** The running job when this message is from its tab and about the page open now. */
  const mine = async (tabId: number | undefined, at?: unknown) => { const j = await api.load(); return j?.running && tabId != null && j.tabId === tabId && (at === undefined || at === j.at) ? j : null; };
  return {
    start: (raw: unknown) => turn(async () => {
      if ((await api.load())?.running) throw new Error('Another download or refresh is still running');
      const j = cleanJob(raw, now()); if (!j) throw new Error('No TikTok or Instagram link to open');
      j.tabId = await api.open(j.links[0]!); await api.store(j);
      return j.links.length;
    }),
    status: () => turn(async () => { const j = await api.load(); if (!j) return null; const { tabId: _t, beat: _b, ...rest } = j; return rest; }),
    /** Goes on with a stopped job at the link it was on. */
    resume: () => turn(async () => {
      const j = await api.load();
      if (!j || j.running || !j.paused || j.at >= j.links.length) throw new Error('Nothing to continue');
      j.tabId = await api.open(j.links[j.at]!); j.running = true; j.paused = false; j.resumed = j.at; j.beat = now(); j.text = 'Opening…'; await api.store(j);
      return j.links.length - j.at;
    }),
    /** Chrome started: a job still marked as running was cut off. Answers how many links are left. */
    startup: () => turn(async () => {
      const j = await api.load(); if (!j) return 0;
      if (j.running) { j.running = false; j.paused = true; j.tabId = null; j.text = 'Paused: Chrome was closed'; await api.store(j); }
      return j.paused ? j.links.length - j.at : 0;
    }),
    stop: (why = 'Stopped') => turn(async () => {
      const j = await api.load(); if (!j?.running) return;
      const tab = j.tabId; j.running = false; j.paused = true; j.tabId = null; j.text = why; await api.store(j);
      if (tab != null) await api.close(tab).catch(() => undefined);
    }),
    here: (tabId: number | undefined) => turn(async (): Promise<PageJob | null> => { const j = await mine(tabId); return j && { kind: j.kind, at: j.at, quality: j.quality, limit: j.limit, skip: j.skip, folder: j.folder ?? null, resume: j.resumed === j.at || j.again === j.at }; }),
    progress: (tabId: number | undefined, at: unknown, text: unknown) => turn(async () => { const j = await mine(tabId, at); if (j) { j.beat = now(); j.text = String(text ?? '').slice(0, 200); await api.store(j); } return !!j; }),
    done: (tabId: number | undefined, at: unknown, ok: unknown, text: unknown) => turn(async () => { const j = await mine(tabId, at); if (j) await next(j, ok === true, String(text ?? '')); }),
    closed: (tabId: number) => turn(async () => { const j = await mine(tabId); if (j) { j.running = false; j.paused = true; j.tabId = null; j.text = 'Stopped: the window was closed'; await api.store(j); } }),
    /** Every minute: a page that went silent (a login wall, an error page) must not hold up the rest. */
    watch: () => turn(async () => { 
      const j = await api.load(); if (!j?.running || now() - j.beat <= SILENT_MS) return;
      if (api.online?.() === false) { j.text = 'Waiting for the internet…'; await api.store(j); return; }
      // Once more before giving up: the connection may have dropped while the page opened
      if (j.again !== j.at && j.tabId != null) { j.again = j.at; j.beat = now(); j.text = 'Opening again…'; await api.store(j); await api.go(j.tabId, j.links[j.at]!).catch(() => undefined); return; }
      await next(j, false, 'The page did not answer');
    }),
  };
}

/** A name Chrome's Downloads takes: "Video Library/<folder>/<file>" or just the file; no way out of the Downloads folder. */
export function savePath(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 400) return null;
  const parts = raw.split('/').map((p) => p.replace(/[\u0000-\u001f\\:*?"<>|]/g, ' ').replace(/^[. ]+|[. ]+$/g, ''));
  return parts.length <= 6 && parts.every(Boolean) && /\.(mp4|webm|jpg|png)$/.test(parts.at(-1)!) ? parts.join('/') : null;
}
/** Only a file this very page made (never a web address) is saved for a page script. */
export const ownBlob = (url: unknown, pageUrl: unknown): url is string => {
  try { const o = new URL(String(pageUrl)).origin; return typeof url === 'string' && /^https:\/\/(?!([\w-]+\.)*youtube\.com$)/.test(o) && url.startsWith(`blob:${o}/`); } catch { return false; }
};
