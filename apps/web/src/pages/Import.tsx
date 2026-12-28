import { useState } from 'react';
import { Upload, FileArchive } from 'lucide-react';
import { canEdit, useSession } from '../lib/session';
import { importLinks } from '../lib/phone';
import { linksFromExport } from '../lib/links';
import { readZipTexts } from '../lib/unzip';
import { Field, Notice } from '../ui/kit';

type Found = { platform: string; url: string }[];

/** Brings in what you saved inside TikTok or Instagram, from their data download. The file is read on this device only. */
export function ImportPage() {
  const { libraries, library } = useSession();
  const writable = (libraries ?? []).filter((l) => canEdit(l));
  const [libId, setLibId] = useState(canEdit(library) ? library!.id : writable[0]?.id ?? '');
  const [found, setFound] = useState<Found | null>(null);
  const [keep, setKeep] = useState({ tiktok: true, instagram: true, youtube: true });
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [done, setDone] = useState('');
  const [progress, setProgress] = useState(0);

  async function read(file: File) {
    setError(''); setDone(''); setFound(null);
    if (file.size > 500 * 1024 * 1024) return setError('That file is over 500 MB. Pick only the activity or saved items when you request the download.');
    setBusy(true);
    try {
      const buf = await file.arrayBuffer();
      const texts = /\.zip$/i.test(file.name) ? (await readZipTexts(buf)).map((t) => t.text) : [new TextDecoder().decode(buf)];
      const links = linksFromExport(texts.join('\n'));
      setFound(links.map((l) => ({ platform: l.platform, url: l.url })));
      if (!links.length) setError('No video links were found in this file. For TikTok, pick the JSON format; for Instagram, the JSON format too.');
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }
  async function run() {
    if (!found || !libId) return;
    const list = found.filter((f) => keep[f.platform as keyof typeof keep]).map((f) => f.url);
    if (!list.length) return setError('Tick at least one kind of video to import.');
    setBusy(true); setError(''); setProgress(0);
    const total = { saved: 0, existing: 0, skipped: 0 };
    try {
      for (let i = 0; i < list.length; i += 50) {
        const r = await importLinks(list.slice(i, i + 50), libId);
        total.saved += r.saved; total.existing += r.existing; total.skipped += r.skipped;
        setProgress(Math.min(list.length, i + 50) / list.length);
      }
      setDone(`${total.saved} new videos are in the Inbox. ${total.existing} were already saved${total.skipped ? `, ${total.skipped} links were skipped` : ''}.`);
      setFound(null);
    } catch (e) { setError(`${(e as Error).message}. ${total.saved} were saved before it stopped; run it again to continue.`); }
    setBusy(false);
  }
  const counts = found ? { tiktok: found.filter((f) => f.platform === 'tiktok').length, instagram: found.filter((f) => f.platform === 'instagram').length, youtube: found.filter((f) => f.platform === 'youtube').length } : null;
  return (
    <div className="page page-narrow">
      <header className="page-head"><div><h1>Import saved videos</h1><p className="muted">Bring in what you favourited on TikTok or saved on Instagram.</p></div></header>
      <div className="card stack">
        <ol className="steps small">
          <li><strong>TikTok:</strong> Settings and privacy, Account, Download your data. Pick JSON and your activity, request it, then download the file when it's ready.</li>
          <li><strong>Instagram:</strong> Accounts Center, Your information and permissions, Download your information. Pick JSON, then download the file when it's ready.</li>
          <li>Pick the .zip (or a .json from inside it) below. It's read on this device; only the video links are sent to your library.</li>
        </ol>
        {writable.length > 1 && <Field label="Library"><select className="select" value={libId} onChange={(e) => setLibId(e.target.value)}>{writable.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select></Field>}
        <label className="btn btn-secondary btn-lg file-btn"><Upload /> Choose the download file
          <input type="file" accept=".zip,.json,.txt,.html,application/zip,application/json,text/plain" onChange={(e) => { const f = e.target.files?.[0]; if (f) void read(f); e.target.value = ''; }} disabled={busy} />
        </label>
        {busy && !found && <span className="row muted"><span className="spinner" /> Reading the file…</span>}
        {counts && found!.length > 0 && (
          <div className="stack">
            <p className="row"><FileArchive /> Found {found!.length} video links.</p>
            <div className="row wrap">{(['tiktok', 'instagram', 'youtube'] as const).filter((k) => counts[k]).map((k) => (
              <label key={k} className="chip chip-toggle row"><input type="checkbox" checked={keep[k]} onChange={(e) => setKeep({ ...keep, [k]: e.target.checked })} /> {k === 'tiktok' ? 'TikTok' : k === 'instagram' ? 'Instagram' : 'YouTube'} · {counts[k]}</label>
            ))}</div>
            <button className="btn btn-primary btn-lg" onClick={run} disabled={busy || !found!.some((f) => keep[f.platform as keyof typeof keep])}>{busy ? `Importing… ${Math.round(progress * 100)}%` : 'Import to the Inbox'}</button>
          </div>
        )}
        {error && <Notice>{error}</Notice>}
        {done && <Notice kind="success">{done}</Notice>}
        <p className="faint small">Instagram's download may not include links for saved posts; if none are found, that's why. Imported videos show their link until someone opens them; TikTok titles fill in on their own.</p>
      </div>
    </div>
  );
}
