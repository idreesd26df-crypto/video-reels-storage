// 0.11.0: asks the Video Library extension on this computer to download videos or read profiles again. The files' links
// work only on TikTok's and Instagram's own pages, so the web app can't fetch them itself.
export const EXTENSION_ID = 'aimilfijkimeccbcamhalplfhclaeehb';
export type JobKind = 'video' | 'creator' | 'refresh';
export interface JobStatus { kind: JobKind; links: string[]; at: number; running: boolean; paused?: boolean; text: string; results: { link: string; ok: boolean; text: string }[] }
export interface JobRequest { kind: JobKind; links: string[]; quality?: number | null; limit?: number | null; skip?: boolean; folder?: string | null }
export const MAX_CREATORS = 50;

type Send = (id: string, msg: unknown, cb: (r: { ok?: boolean; data?: unknown; error?: string } | undefined) => void) => void;
/** Chrome gives a page this only when an installed extension accepts messages from it. */
const runtime = () => (globalThis as { chrome?: { runtime?: { sendMessage?: Send; lastError?: unknown } } }).chrome?.runtime;

async function ask<T>(msg: unknown, ms = 15000): Promise<T> {
  const rt = runtime();
  if (!rt?.sendMessage) throw new Error('No extension');
  return new Promise<T>((yes, no) => {
    const timer = setTimeout(() => no(new Error('The extension did not answer. Reload it at chrome://extensions.')), ms);
    rt.sendMessage!(EXTENSION_ID, msg, (r) => {
      clearTimeout(timer);
      void rt.lastError; // read, so Chrome doesn't log it
      if (r?.ok) yes(r.data as T); else no(new Error(r?.error ?? 'No extension'));
    });
  });
}
/** Its version when it is here and new enough to help. */
export const extensionVersion = (): Promise<string | null> => ask<string>({ type: 'vl-ping' }, 4000).catch(() => null);
export const startJob = (job: JobRequest) => ask<number>({ type: 'vl-job-start', job });
export const jobStatus = () => ask<JobStatus | null>({ type: 'vl-job-status' });
export const resumeJob = () => ask<number>({ type: 'vl-job-resume' });
export const stopJob = () => ask<null>({ type: 'vl-job-stop' });

/** Videos and creators that can be downloaded (YouTube's rules don't allow it). */
export const downloadable = (v: { platform: string; url: string }) => (v.platform === 'tiktok' || v.platform === 'instagram') && /^https:\/\/(www\.)?(tiktok|instagram)\.com\//.test(v.url);

/** Profile links typed or pasted: one per line, or with spaces or commas between. */
export function profileLinks(text: string): string[] {
  return [...new Set(text.split(/[\s,]+/).flatMap((t) => {
    const m = t.match(/^(?:https?:\/\/)?(?:www\.)?(?:tiktok\.com\/(@[A-Za-z0-9._]{2,30})|instagram\.com\/([A-Za-z0-9._]{1,30}))\/?(?:[?#].*)?$/i);
    return !m ? [] : m[1] ? [`https://www.tiktok.com/${m[1]}`] : [`https://www.instagram.com/${m[2]}/`];
  }))];
}
/** "@name", or the video's id, for the progress list. */
export function linkName(link: string): string {
  try { const p = new URL(link).pathname.split('/').filter(Boolean); return /tiktok/.test(link) ? (p.length > 1 ? `${p[0]} · ${p.at(-1)}` : p[0]!) : p[0] === 'reel' ? `Reel ${p[1]}` : `@${p[0]}`; } catch { return link; }
}
