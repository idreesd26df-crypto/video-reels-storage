// 0.17.0: downloads with yt-dlp (free, open source, Unlicense) on your own computer, for YouTube and sites whose page
// doesn't give its video away. Chrome starts a small helper (public/helper) for each video, only after you press Download.
import { fileAddress } from './any-video';

export const HELPER = 'com.videolibrary.helper';
export type HelperReady = { state: 'ready'; version: string; ffmpeg: boolean } | { state: 'missing' } | { state: 'none' };
export interface HelperJob { id: number; url: string; title: string; status: 'waiting' | 'running' | 'done' | 'failed' | 'stopped'; text: string }
interface Port { postMessage(m: unknown): void; disconnect(): void; onMessage: { addListener(f: (m: unknown) => void): void }; onDisconnect: { addListener(f: () => void): void } }
export interface HelperDeps { connect: () => Port; finished: (j: HelperJob) => void }
const AT_ONCE = 2, KEEP = 20;

/** An address for yt-dlp: any https page, YouTube's too. */
export function pageAddress(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  if (fileAddress(raw)) return fileAddress(raw);
  try { const u = new URL(raw); return u.protocol === 'https:' && !u.username && raw.length < 2000 ? u.href : null; } catch { return null; }
}
/** yt-dlp's reasons in plain words. */
export function why(raw: string): string {
  if (/DRM/i.test(raw)) return 'This video is copy-protected, so it can’t be downloaded.';
  if (/not a bot/i.test(raw)) return 'The site wants to know that you are not a robot. Wait a while and try again.';
  if (/sign in|log ?in|cookies|private|members|age/i.test(raw)) return 'The site asks for a sign-in for this video. That isn’t supported.';
  if (/Unsupported URL|No video|There.s no/i.test(raw)) return 'No video found on this page.';
  if (/HTTP Error 4(03|12|29)|is blocked|not available in your/i.test(raw)) return 'The site refused this video. Try again later, or update yt-dlp.';
  if (/getaddrinfo|timed out|Connection|resolve/i.test(raw)) return 'No connection. Press Download again: it goes on from where it stopped.';
  return raw ? `yt-dlp: ${raw.slice(0, 160)}` : 'It stopped early. Press Download again: it goes on from where it stopped.';
}

export function createHelper(d: HelperDeps) {
  let jobs: HelperJob[] = [], n = 0; const ports = new Map<number, Port>();
  const need = (m: unknown) => (m && typeof m === 'object' ? (m as Record<string, unknown>) : {}), str = (x: unknown) => (typeof x === 'string' ? x : '');
  const wants = new Map<number, { quality: number | null; folder: string }>();
  function next() {
    for (const j of jobs) { if (jobs.filter((x) => x.status === 'running').length >= AT_ONCE) return; if (j.status === 'waiting') run(j); }
  }
  function end(j: HelperJob, status: HelperJob['status'], text: string) {
    if (j.status !== 'running') return;
    j.status = status; j.text = text; ports.get(j.id)?.disconnect(); ports.delete(j.id); wants.delete(j.id);
    if (status !== 'stopped') d.finished(j);
    next();
  }
  function run(j: HelperJob) {
    j.status = 'running'; j.text = 'Starting…';
    const w = wants.get(j.id)!; let port: Port;
    try { port = d.connect(); } catch { end(j, 'failed', 'The helper isn’t set up on this computer.'); return; }
    ports.set(j.id, port);
    port.onMessage.addListener((raw) => {
      const m = need(raw);
      if (m.type === 'title') { j.title = str(m.title).slice(0, 200) || j.title; j.text = 'Downloading…'; }
      else if (m.type === 'progress') j.text = `${m.sound ? 'Sound' : 'Downloading'} ${str(m.percent)}${/\d/.test(str(m.speed)) ? ` · ${str(m.speed)}` : ''}`;
      else if (m.type === 'done') end(j, 'done', `Downloaded${/^\d+$/.test(str(m.lines)) ? ` in ${str(m.lines)}p` : ''}, in Downloads › ${w.folder.split('/').join(' › ')}`);
      else if (m.type === 'stopped') end(j, 'stopped', 'Stopped. Download again goes on from here.');
      else if (m.type === 'missing') end(j, 'failed', 'yt-dlp isn’t installed on this computer.');
      else if (m.type === 'failed') end(j, 'failed', why(str(m.text)));
    });
    port.onDisconnect.addListener(() => { void globalThis.chrome?.runtime?.lastError; end(j, 'failed', why('')); });
    port.postMessage({ cmd: 'get', url: j.url, ...w });
  }
  return {
    /** Is the helper connected, and yt-dlp installed? */
    ping: () => new Promise<HelperReady>((yes) => {
      let port: Port; try { port = d.connect(); } catch { yes({ state: 'none' }); return; }
      port.onMessage.addListener((raw) => { const m = need(raw); yes(m.type === 'ready' ? { state: 'ready', version: str(m.version), ffmpeg: m.ffmpeg === true } : { state: 'missing' }); });
      port.onDisconnect.addListener(() => { void globalThis.chrome?.runtime?.lastError; yes({ state: 'none' }); });
      port.postMessage({ cmd: 'ping' });
    }),
    get(rawUrl: unknown, quality: unknown, folder: string, title: unknown): HelperJob {
      const url = pageAddress(rawUrl); if (!url) throw new Error('Not a web address');
      const same = jobs.find((j) => j.url === url && (j.status === 'running' || j.status === 'waiting')); if (same) return same;
      const j: HelperJob = { id: ++n, url, title: str(title).slice(0, 200) || url, status: 'waiting', text: 'Waiting for the others…' };
      wants.set(j.id, { quality: typeof quality === 'number' && quality > 0 ? quality : null, folder });
      jobs = [...jobs.filter((x) => x.url !== url), j].slice(-KEEP); next(); return j;
    },
    stop(id: number) {
      const j = jobs.find((x) => x.id === id);
      if (j?.status === 'waiting') { j.status = 'stopped'; j.text = 'Stopped.'; } else if (j?.status === 'running') { j.text = 'Stopping…'; ports.get(id)?.postMessage({ cmd: 'stop' }); }
    },
    list: () => jobs,
  };
}
