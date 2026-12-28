import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Download, RefreshCw, Square, XCircle } from 'lucide-react';
import { downloadable, extensionVersion, jobStatus, linkName, profileLinks, startJob, stopJob, type JobKind, type JobStatus } from '../lib/extension';
import { Modal, Notice, Spinner } from './kit';

const QUALITIES = [[0, 'Best available (up to 1080p)'], [1080, '1080p'], [720, '720p, plays everywhere'], [540, '540p'], [360, 'Smallest file']] as const;
const TITLE = { video: 'Download videos', creator: 'Download creators’ videos', refresh: 'Refresh from the real pages' } as const;

/** Download (videos or whole creators) and Refresh: picks what, hands it to the extension and shows how it goes. */
export function JobModal({ kind, items, picked, onClose, onFinished }: {
  kind: JobKind; items: { platform: string; url: string; label: string }[]; picked?: string[]; onClose: () => void; onFinished?: () => void;
}) {
  const usable = items.filter(downloadable);
  const [there, setThere] = useState<boolean | null>(null);
  const [job, setJob] = useState<JobStatus | null>(null);
  const [mine, setMine] = useState(false);
  const [error, setError] = useState('');
  const [starting, setStarting] = useState(false);
  const [chosen, setChosen] = useState<string[]>(picked ?? (kind === 'creator' ? [] : usable.map((i) => i.url)));
  const [more, setMore] = useState('');
  const [quality, setQuality] = useState(0);
  const [limit, setLimit] = useState(0);
  const [skip, setSkip] = useState(true);
  const finished = useRef(onFinished); finished.current = onFinished;

  useEffect(() => { void extensionVersion().then(async (v) => { setThere(!!v); if (v) setJob(await jobStatus().catch(() => null)); }); }, []);
  const running = !!job?.running;
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => void jobStatus().then((j) => { setJob(j); if (j && !j.running) finished.current?.(); }, () => undefined), 1500);
    return () => clearInterval(t);
  }, [running]);

  const links = [...new Set([...chosen, ...(kind === 'creator' ? profileLinks(more) : [])])];
  async function start() {
    setStarting(true); setError('');
    try { await startJob({ kind, links, quality: quality || null, limit: limit || null, skip }); setMine(true); setJob(await jobStatus()); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    setStarting(false);
  }
  const showJob = job && (running || mine);
  return (
    <Modal title={TITLE[kind]} onClose={onClose}>
      <div className="stack">
        {there === null ? <Spinner label="Looking for the extension" /> : !there ? (
          <Notice kind="info">{/Android|iPhone|iPad/.test(navigator.userAgent) ? 'Downloads and Refresh work on a computer, in Chrome with the Video Library extension.' : 'This needs the Video Library extension 0.11.0 or newer in Chrome on this computer.'} TikTok and Instagram give their files only to their own pages, so the extension does the work there. <a href="/download">Get the extension</a>, then reload this page.</Notice>
        ) : showJob ? (
          <>
            <p role="status">{running ? <><span className="spinner" /> <strong>{job.at + 1} of {job.links.length}: {linkName(job.links[job.at] ?? '')}</strong></> : <strong>{job.text}</strong>}</p>
            {running && <p className="muted small">{job.text}</p>}
            {running && <p className="hint">Keep the window that opened in view: the site loads more only while you can see it. Closing it stops everything.</p>}
            {job.results.length > 0 && <ul className="stack-xs" aria-label="Finished">
              {job.results.map((r) => <li key={r.link} className="row small">{r.ok ? <CheckCircle2 aria-label="Done" /> : <XCircle className="danger-text" aria-label="Failed" />}<span><strong>{linkName(r.link)}</strong> <span className="muted">{r.text}</span></span></li>)}
            </ul>}
            <div className="row">{running ? <button className="btn btn-secondary" onClick={() => void stopJob().then(jobStatus).then(setJob, () => undefined)}><Square /> Stop</button>
              : <><button className="btn btn-primary" onClick={onClose}>Done</button><button className="btn btn-ghost" onClick={() => { setMine(false); setJob(null); }}>Start another</button></>}</div>
          </>
        ) : (
          <>
            {kind === 'creator' && <>
              {usable.length > 0 && <fieldset className="stack-xs job-list"><legend className="label">Creators</legend>
                {usable.map((i) => <label key={i.url} className="row small"><input type="checkbox" checked={chosen.includes(i.url)} onChange={(e) => setChosen(e.target.checked ? [...chosen, i.url] : chosen.filter((u) => u !== i.url))} /> {i.label} <span className="faint">{i.platform === 'tiktok' ? 'TikTok' : 'Instagram'}</span></label>)}
              </fieldset>}
              <label className="stack-xs"><span className="label">Or paste profile links</span><textarea className="input" rows={2} value={more} onChange={(e) => setMore(e.target.value)} placeholder="tiktok.com/@name, instagram.com/name" /></label>
              <label className="stack-xs"><span className="label">Which videos</span><select className="select" value={limit} onChange={(e) => setLimit(Number(e.target.value))}>
                <option value={0}>All videos</option>{[10, 30, 50, 100, 200].map((n) => <option key={n} value={n}>Newest {n}</option>)}</select></label>
            </>}
            {kind !== 'refresh' && <label className="stack-xs"><span className="label">Quality</span><select className="select" value={quality} onChange={(e) => setQuality(Number(e.target.value))}>
              {QUALITIES.map(([q, t]) => <option key={q} value={q}>{t}</option>)}</select></label>}
            {kind === 'creator' && <label className="row small"><input type="checkbox" checked={skip} onChange={(e) => setSkip(e.target.checked)} /> Skip videos already downloaded on this computer</label>}
            <p className="hint">{kind === 'refresh'
              ? `Opens ${links.length === 1 ? 'this profile' : `these ${links.length} profiles, one after the other,`} in a window, reads the numbers they show now, and saves them here. YouTube refreshes by itself every day.`
              : `Without the added watermark, into your Downloads folder. A window opens on TikTok or Instagram and does the work there. YouTube isn’t included: its rules don’t allow downloads. Only download what you have the right to use${kind === 'creator' ? '; sites can limit accounts that load hundreds of videos in one go' : ''}.`}</p>
            {error && <Notice>{error}</Notice>}
            <button className="btn btn-primary" onClick={() => void start()} disabled={!links.length || starting}>{starting ? <span className="spinner" /> : kind === 'refresh' ? <RefreshCw /> : <Download />} {kind === 'refresh' ? `Refresh ${links.length}` : kind === 'creator' ? `Download from ${links.length} ${links.length === 1 ? 'creator' : 'creators'}` : `Download ${links.length} ${links.length === 1 ? 'video' : 'videos'}`}</button>
          </>
        )}
      </div>
    </Modal>
  );
}
