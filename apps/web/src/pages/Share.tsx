import { useEffect, useState } from 'react';
import { Copy, Link2, Trash2, ExternalLink, Eye } from 'lucide-react';
import { sb } from '../lib/client';
import { useLive, must } from '../lib/data';
import { formatCount, timeAgo, shownAsShort } from '../lib/model';
import { useSession } from '../lib/session';
import { Empty, Field, Logo, Modal, Notice, PlatformBadge, SkeletonRows, Thumb, useToast } from '../ui/kit';
import { copyText } from './Assist';

interface ShareRow { id: string; token_hint: string; show_notes: boolean; created_at: string; expires_at: string | null; revoked_at: string | null }

export const shareUrl = (token: string) => `${location.origin}${location.pathname}#/share/${token}`;
/** True for a share link token as the server makes them (vls_ and 48 hex digits). */
export const isShareToken = (t: string | undefined): t is string => !!t && /^vls_[0-9a-f]{48}$/.test(t);

/** Read-only links to one folder, for a client or a creator you brief. */
export function ShareFolder({ folder, editable, onClose }: { folder: { id: string; name: string }; editable: boolean; onClose: () => void }) {
  const { library } = useSession();
  const toast = useToast();
  const list = useLive(async () => must(sb().from('folder_shares').select('id, token_hint, show_notes, created_at, expires_at, revoked_at')
    .eq('folder_id', folder.id).is('revoked_at', null).order('created_at', { ascending: false })) as Promise<ShareRow[]>, [], library!.id, [folder.id]);
  const [days, setDays] = useState('30');
  const [notes, setNotes] = useState(false);
  const [fresh, setFresh] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { data, error } = await sb().rpc('create_folder_share', { folder: folder.id, valid_days: Number(days), notes });
    setBusy(false);
    if (error) return toast(error.message, 'error');
    const url = shareUrl(String(data));
    setFresh(url);
    if (await copyText(url)) toast('Link copied');
    void list.reload();
  }
  async function revoke(id: string) {
    const { error } = await sb().rpc('revoke_folder_share', { share: id });
    if (error) toast(error.message, 'error'); else { toast('Link turned off'); void list.reload(); }
  }

  return (
    <Modal title={`Share "${folder.name}"`} onClose={onClose}>
      <p className="muted small">Anyone with the link can see this folder's videos: link, title, thumbnail, views, hook and format tags. Never comments, voice notes, members or other folders. Nobody can change anything.</p>
      {fresh && (
        <div className="stack-sm">
          <Notice kind="success">Copy this link now; for safety it is shown only once.</Notice>
          <div className="row"><input className="input grow" readOnly value={fresh} aria-label="Share link" onFocus={(e) => e.currentTarget.select()} />
            <button className="btn btn-secondary" onClick={async () => toast((await copyText(fresh)) ? 'Link copied' : 'Select the link and copy it', 'info')}><Copy /> Copy</button></div>
        </div>
      )}
      {editable ? (
        <form className="stack-sm" onSubmit={create}>
          <div className="grid-2">
            <Field label="Link works for">
              <select className="select" value={days} onChange={(e) => setDays(e.target.value)}>
                <option value="7">7 days</option><option value="30">30 days</option><option value="90">90 days</option><option value="0">Until turned off</option>
              </select>
            </Field>
            <label className="check small" style={{ alignSelf: 'end', paddingBottom: 10 }}><input type="checkbox" checked={notes} onChange={(e) => setNotes(e.target.checked)} /> Show our notes too</label>
          </div>
          <button className="btn btn-primary" disabled={busy}><Link2 /> Create link</button>
        </form>
      ) : <Notice kind="info">Only editors can create share links.</Notice>}
      <section className="stack-sm">
        <h3 className="assist-h">Active links</h3>
        {!list.data ? <SkeletonRows rows={2} height={36} /> : list.data.length === 0 ? <p className="faint small">No links yet.</p> : (
          <ul className="share-list">
            {list.data.map((r) => (
              <li key={r.id} className="row">
                <Link2 aria-hidden className="faint" />
                <span className="grow small">…{r.token_hint} · made {timeAgo(r.created_at)} · {r.expires_at ? `until ${new Date(r.expires_at).toLocaleDateString()}` : 'no end date'}{r.show_notes ? ' · with notes' : ''}</span>
                {editable && <button className="btn btn-ghost btn-sm danger-text" onClick={() => revoke(r.id)}><Trash2 /> Turn off</button>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </Modal>
  );
}

interface SharedVideo { platform: 'youtube' | 'tiktok' | 'instagram'; format: 'long' | 'short'; url: string; title: string | null; caption: string | null;
  thumbnail_url: string | null; published_at: string | null; notes: string | null; hook: string | null; views: number | null; tags: string[] }

/** What someone with a share link sees: no sign-in, read only. */
export function SharedFolderPage({ token }: { token: string }) {
  const [data, setData] = useState<{ folder: string; expires_at: string | null; videos: SharedVideo[] } | null | undefined>(undefined);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    sb().rpc('shared_folder', { token }).then(({ data: d, error: e }) => {
      if (!live) return;
      if (e) setError(e.message); else setData((d as typeof data) ?? null);
    });
    return () => { live = false; };
  }, [token]);
  const safeUrl = (u: string) => (/^https:\/\//i.test(u) ? u : undefined);
  return (
    <div className="page shared-page">
      <header className="page-head">
        <div className="row"><Logo /><div><h1>{data?.folder ?? 'Shared folder'}</h1><p className="muted"><Eye aria-hidden className="inline-icon" /> Read-only swipe file{data?.expires_at ? ` · link works until ${new Date(data.expires_at).toLocaleDateString()}` : ''}</p></div></div>
      </header>
      {error && <Notice>{error}</Notice>}
      {data === undefined && !error && <SkeletonRows rows={6} height={64} />}
      {data === null && <Empty icon={<Link2 />} title="This link doesn't work">It may have expired or been turned off. Ask the person who sent it for a new one.</Empty>}
      {data && data.videos.length === 0 && <Empty icon={<Link2 />} title="Nothing in this folder yet" />}
      {data && data.videos.length > 0 && (
        <ul className="grid">
          {data.videos.map((v, i) => (
            <li key={i} className="vcard">
              <a className="vcard-hit" href={safeUrl(v.url)} target="_blank" rel="noreferrer noopener">
                <div className="vcard-thumb"><Thumb src={v.thumbnail_url && /^https?:\/\//.test(v.thumbnail_url) ? v.thumbnail_url : null} platform={v.platform} />
                  <div className="vcard-badges"><PlatformBadge platform={v.platform} short={shownAsShort(v)} /></div></div>
                <div className="vcard-body">
                  <p className="vcard-title">{v.title ?? v.caption ?? 'Video'}</p>
                  <p className="small tabular vcard-stats"><strong>{formatCount(v.views)}</strong> views</p>
                  {v.hook && <p className="small"><strong>Hook:</strong> {v.hook}</p>}
                  {v.tags.length > 0 && <div className="row wrap tags">{v.tags.slice(0, 4).map((t) => <span key={t} className="chip">{t}</span>)}</div>}
                  {v.notes && <p className="faint small prewrap">{v.notes}</p>}
                  <span className="small row-xs faint"><ExternalLink /> Watch</span>
                </div>
              </a>
            </li>
          ))}
        </ul>
      )}
      <p className="faint small center">Made with Video Library, a free shared swipe file.</p>
    </div>
  );
}
