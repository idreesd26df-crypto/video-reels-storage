import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { anySite } from '../../lib/any-video';
import { BASE_FOLDER, cleanFolder } from '../../lib/download';
import type { HelperJob, HelperReady } from '../../lib/helper';
import { ask } from './api';
import { Notice } from './ui';

const SIZES = [[0, 'Best'], [2160, '4K'], [1440, '1440p'], [1080, '1080p'], [720, '720p'], [480, '480p'], [360, '360p']] as const;
/** Download with yt-dlp on this computer: YouTube videos, and any page whose video the page itself doesn't give. */
export function HelperCard({ url, title, youtube }: { url: string; title?: string; youtube?: boolean }) {
  const [ready, setReady] = useState<HelperReady | null>(null);
  const [jobs, setJobs] = useState<HelperJob[]>([]);
  const [quality, setQuality] = useState(0);
  const [error, setError] = useState('');
  const load = () => ask<HelperJob[]>({ type: 'helper-list' }).then(setJobs).catch(() => undefined);
  const show = youtube || anySite(url);
  useEffect(() => {
    if (!show) return;
    void ask<HelperReady>({ type: 'helper-ping' }).then(setReady).catch(() => setReady({ state: 'none' }));
    void load(); const t = setInterval(load, 1000); return () => clearInterval(t);
  }, [show]);
  if (!show || !ready) return null;
  const site = youtube ? 'youtube' : cleanFolder(new URL(url).hostname.replace(/^(www|m|mobile)\./, '')) ?? 'web';
  const active = jobs.filter((j) => j.status !== 'stopped').slice(-4).reverse();
  return (
    <section className="card card-pad stack-sm" aria-label="Download with yt-dlp">
      <div className="row-between"><strong className="row"><Download size={16} /> {youtube ? 'Download' : 'Another way: yt-dlp'}</strong>
        {ready.state === 'ready' && <select className="select select-sm" aria-label="Quality for yt-dlp" value={quality} onChange={(e) => setQuality(Number(e.target.value))}>{SIZES.map(([q, name]) => <option key={q} value={q}>{name}</option>)}</select>}
      </div>
      {ready.state === 'ready' ? (
        <>
          <button type="button" className={`btn ${youtube ? 'btn-primary' : 'btn-secondary'}`} onClick={() => { setError(''); ask({ type: 'helper-get', url, quality: quality || null, folder: `${BASE_FOLDER}/${site}`, title }).then(load, (e) => setError((e as Error).message)); }}><Download /> Download</button>
          {!ready.ffmpeg && <Notice kind="warning">FFmpeg isn’t installed, so the best qualities may fail.</Notice>}
        </>
      ) : <p className="small muted">{ready.state === 'missing' ? 'yt-dlp isn’t installed on this computer.' : 'Needs a one-time setup on this computer.'} Open the extension’s folder, then <strong>helper</strong>, and double-click <strong>install.bat</strong>.</p>}
      {error && <Notice kind="error">{error}</Notice>}
      {active.map((j) => (
        <div key={j.id} className="row-between" role="status">
          <span className="stack-xs grow" style={{ minWidth: 0 }}><span className="small ellipsis" title={j.title}>{j.title}</span><span className="faint small">{j.text}</span></span>
          {(j.status === 'running' || j.status === 'waiting') && <button type="button" className="btn btn-secondary btn-sm" onClick={() => void ask({ type: 'helper-stop', id: j.id }).then(load)}>Stop</button>}
        </div>
      ))}
      {ready.state === 'ready' && <p className="faint small">{youtube ? 'YouTube’s terms don’t allow downloads without permission: use it for your own videos and ones you may use. ' : ''}You can close this popup; keep Chrome open.</p>}
    </section>
  );
}
