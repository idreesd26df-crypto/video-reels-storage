import { useEffect, useState } from 'react';
import { Download, ExternalLink } from 'lucide-react';
import { anySite, cleanVideos, findVideos, lines, order, type AnyFile, type PageVideos } from '../../lib/any-video';
import { BASE_FOLDER, cleanFolder, fileName } from '../../lib/download';
import { QUALITIES } from '../../lib/page-tools';
import { Notice } from './ui';

/** Downloads the video of the open page, on any site other than YouTube, TikTok and Instagram (those have their own buttons). */
export function PageVideo({ tabId, url }: { tabId?: number; url?: string }) {
  const [v, setV] = useState<PageVideos | null>(null);
  const [quality, setQuality] = useState(0);
  const [note, setNote] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const here = tabId != null && anySite(url);
  useEffect(() => {
    if (!here) return;
    let live = true;
    // The page's own world: only there can the data its player was given be read
    chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func: findVideos }).then(([r]) => { if (live) setV(cleanVideos(r?.result)); }).catch(() => undefined); // Chrome's own pages can't be read
    return () => { live = false; };
  }, [tabId, here]);
  if (!here || !v) return null;
  const site = new URL(url!).hostname.replace(/^(www|m|mobile)\./, '');
  async function get(files: AnyFile[], i = 0) {
    const id = new URL(url!).pathname.split('/').filter(Boolean).pop()?.replace(/[^\w-]/g, '').slice(0, 40) ?? '';
    const req = { files: order(files, quality || null), quality: quality || null, folder: `${BASE_FOLDER}/${cleanFolder(site) ?? 'web'}`, name: fileName({ platform: '', platform_id: `${id}${i ? `-${i}` : ''}` || 'video', caption: v!.title }, '') };
    try {
      await chrome.scripting.executeScript({ target: { tabId: tabId! }, files: ['anywhere.js'] });
      await chrome.scripting.executeScript({ target: { tabId: tabId! }, args: [req], func: (r) => { void (globalThis as unknown as { __vlGrab(x: typeof r): Promise<void> }).__vlGrab(r); } });
      setNote({ kind: 'success', text: 'Started. The corner of the page shows how far it is. You can close this popup; keep the page open.' });
    } catch { setNote({ kind: 'error', text: 'Chrome doesn’t allow downloads on this page.' }); }
  }
  const best = Math.max(0, ...v.main.map(lines));
  if (v.locked) return <Notice kind="info">The video on this page is copy-protected, so it can’t be downloaded.</Notice>;
  if (!v.main.length && !v.others.length) return v.players.length ? (
    <section className="card card-pad stack-sm" aria-label="Download from this page">
      <strong className="row"><Download size={16} /> Download</strong>
      <p className="faint small">The video here plays inside another site’s player. Open the player, start the video, then open this popup again.</p>
      {v.players.map((p) => <a key={p} className="link-btn small" href={p} target="_blank" rel="noreferrer">Open {new URL(p).hostname} <ExternalLink size={12} /></a>)}
    </section>
  ) : null;
  return (
    <section className="card card-pad stack-sm" aria-label="Download from this page">
      <div className="row-between"><strong className="row"><Download size={16} /> Video on this page</strong>
        <select className="select select-sm" aria-label="Quality" value={quality} onChange={(e) => setQuality(Number(e.target.value))}>
          {QUALITIES.map(([q, name]) => <option key={q} value={q}>{q === 0 && best ? `Best (${best}p)` : name}</option>)}
        </select>
      </div>
      {v.title && <p className="small ellipsis" title={v.title}>{v.title}</p>}
      {v.main.length > 0 && <button type="button" className="btn btn-primary" onClick={() => void get(v.main)}><Download /> Download</button>}
      {v.others.length > 0 && <span className="faint small">{v.main.length ? 'Also on this page' : 'Files on this page'}</span>}
      {v.others.map((f, i) => (
        <div key={f.url} className="row-between"><span className="small ellipsis" title={f.url}>{lines(f) ? `${lines(f)}p · ` : ''}{decodeURIComponent(new URL(f.url).pathname.split('/').pop() ?? '').slice(-40)}</span>
          <button type="button" className="btn btn-secondary btn-sm" aria-label={`Download file ${i + 1}`} onClick={() => void get([f], i + 1)}>Download</button></div>
      ))}
      {note && <Notice kind={note.kind}>{note.text}</Notice>}
      <p className="faint small">The file as the site has it; a mark that is part of the picture stays. Only download what you have the right to use.</p>
    </section>
  );
}
