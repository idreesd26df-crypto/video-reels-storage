import { useEffect, useMemo, useRef, useState } from 'react';
import { Archive, FolderInput, KanbanSquare, Inbox as InboxIcon, Tag as TagIcon, LayoutList, Layers, Plus, Undo2, ExternalLink } from 'lucide-react';
import { sb } from '../lib/client';
import { useLive, must } from '../lib/data';
import { canEdit, useSession } from '../lib/session';
import { accountLabel, tagName, timeAgo, VIDEO_SELECT, type VideoRow, shownAsShort, videoTitle } from '../lib/model';
import { go } from '../lib/router';
import { Empty, Modal, Notice, PlatformBadge, SkeletonRows, Thumb, useToast } from '../ui/kit';
import { SuggestTags } from './Save';

type Folder = { id: string; name: string };
type Tag = { id: string; kind: string; name: string };
const VIA: Record<string, string> = { share: 'Share', shortcut: 'Shortcut', telegram: 'Telegram', import: 'Import', app: 'Phone', android: 'Android app', web: 'Web', extension: 'Extension' };

/** Sort new saves: right files it, left archives it, up adds it to the pipeline. Or pick several and tag them at once. */
export function InboxPage() {
  const { library } = useSession();
  const lib = library!;
  const toast = useToast();
  const editable = canEdit(lib);
  const items = useLive(async () => must(sb().from('videos').select(VIDEO_SELECT).eq('library_id', lib.id).eq('in_inbox', true).is('archived_at', null).order('created_at', { ascending: false }).limit(300)) as Promise<VideoRow[]>,
    ['videos', 'video_tags'], lib.id);
  const folders = useLive(async () => must(sb().from('folders').select('id, name').eq('library_id', lib.id).order('name')) as Promise<Folder[]>, ['folders'], lib.id);
  const tags = useLive(async () => must(sb().from('tags').select('id, kind, name').eq('library_id', lib.id).in('kind', ['hook', 'format', 'product']).order('name')) as Promise<Tag[]>, [], lib.id);
  const [mode, setMode] = useState<'cards' | 'list'>(() => (localStorage.getItem('vl-inbox-mode') as 'cards' | 'list') ?? 'cards');
  useEffect(() => localStorage.setItem('vl-inbox-mode', mode), [mode]);
  const [picking, setPicking] = useState<VideoRow[] | null>(null);
  const [tagging, setTagging] = useState<VideoRow[] | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [undo, setUndo] = useState<{ ids: string[]; label: string; folders: Record<string, string | null> } | null>(null);
  const list = items.data ?? [];

  async function patch(ids: string[], values: Record<string, unknown>, label: string) {
    const { error } = await sb().from('videos').update({ ...values, updated_at: new Date().toISOString() }).in('id', ids);
    if (error) return toast(error.message, 'error');
    // Remember each video's folder so Undo puts a filed video back exactly as it was
    const folders = Object.fromEntries(ids.map((id) => [id, list.find((v) => v.id === id)?.folder_id ?? null]));
    setUndo({ ids, label, folders }); setSelected([]); void items.reload();
  }
  const archive = (vs: VideoRow[]) => patch(vs.map((v) => v.id), { in_inbox: false, archived_at: new Date().toISOString() }, vs.length > 1 ? `${vs.length} archived` : 'Archived');
  const file = (vs: VideoRow[], f: Folder) => patch(vs.map((v) => v.id), { in_inbox: false, folder_id: f.id }, `Filed in ${f.name}`);
  async function pipeline(vs: VideoRow[]) {
    const { error } = await sb().from('pipeline_items').insert(vs.map((v) => ({ library_id: lib.id, video_id: v.id, title: (v.title ?? accountLabelOf(v) ?? 'Video idea').slice(0, 200), stage: 'saved' })));
    if (error) return toast(error.message, 'error');
    await patch(vs.map((v) => v.id), { in_inbox: false }, 'Added to the pipeline');
  }
  async function back() {
    if (!undo) return;
    const byFolder = new Map<string | null, string[]>();
    undo.ids.forEach((id) => { const f = undo.folders[id] ?? null; byFolder.set(f, [...(byFolder.get(f) ?? []), id]); });
    for (const [folder_id, ids] of byFolder) {
      const { error } = await sb().from('videos').update({ in_inbox: true, archived_at: null, folder_id }).in('id', ids);
      if (error) return toast(error.message, 'error');
    }
    setUndo(null); void items.reload();
  }

  return (
    <div className="page page-narrow">
      <header className="page-head">
        <div><h1>Inbox</h1><p className="muted">{items.data ? `${list.length} to sort in ${lib.name}` : 'Loading…'}</p></div>
        <div className="segmented" role="radiogroup" aria-label="View">
          <button role="radio" aria-checked={mode === 'cards'} onClick={() => setMode('cards')}><Layers /> Cards</button>
          <button role="radio" aria-checked={mode === 'list'} onClick={() => setMode('list')}><LayoutList /> List</button>
        </div>
      </header>
      {items.error && <Notice>{items.error}</Notice>}
      {!items.data && !items.error && <SkeletonRows rows={3} height={96} />}
      {undo && <div className="alert alert-info row-between" role="status"><span>{undo.label}</span><button className="btn btn-ghost btn-sm" onClick={back}><Undo2 /> Undo</button></div>}
      {items.data && !list.length && (
        <Empty icon={<InboxIcon />} title="Inbox is clear" action={<button className="btn btn-primary" onClick={() => go('save')}><Plus /> Save a video</button>}>
          Videos you save from your phone, Telegram, a playlist or an import land here until someone sorts them.
        </Empty>
      )}
      {!editable && list.length > 0 && <Notice kind="info">You can view this library, so sorting is off.</Notice>}
      {mode === 'cards' && list[0] && (
        <SwipeCard key={list[0].id} v={list[0]} libraryId={lib.id} left={list.length} editable={editable}
          onRight={() => setPicking([list[0]!])} onLeft={() => archive([list[0]!])} onUp={() => pipeline([list[0]!])} onTag={() => setTagging([list[0]!])} />
      )}
      {mode === 'list' && list.length > 0 && (
        <div className="card">
          {editable && (
            <div className="row wrap inbox-bulk">
              <label className="row small"><input type="checkbox" checked={selected.length === list.length} onChange={(e) => setSelected(e.target.checked ? list.map((v) => v.id) : [])} /> Select all</label>
              <span className="grow" />
              <button className="btn btn-secondary btn-sm" disabled={!selected.length} onClick={() => setTagging(list.filter((v) => selected.includes(v.id)))}><TagIcon /> Tag</button>
              <button className="btn btn-secondary btn-sm" disabled={!selected.length} onClick={() => setPicking(list.filter((v) => selected.includes(v.id)))}><FolderInput /> File</button>
              <button className="btn btn-secondary btn-sm" disabled={!selected.length} onClick={() => archive(list.filter((v) => selected.includes(v.id)))}><Archive /> Archive</button>
            </div>
          )}
          <ul className="inbox-list">
            {list.map((v) => (
              <li key={v.id}>
                {editable && <input type="checkbox" aria-label={`Select ${videoTitle(v)}`} checked={selected.includes(v.id)} onChange={(e) => setSelected((s) => (e.target.checked ? [...s, v.id] : s.filter((x) => x !== v.id)))} />}
                <div className="alert-thumb"><Thumb src={v.thumbnail_url} platform={v.platform} /></div>
                <button className="link-btn grow stack-xs inbox-text" onClick={() => go(`video/${v.id}`)}>
                  <span className="ellipsis" style={{ color: 'var(--text)', fontWeight: 600 }}>{videoTitle(v)}</span>
                  <span className="faint small">{[accountLabelOf(v), v.profiles?.display_name ?? 'Someone', VIA[v.saved_via ?? ''], timeAgo(v.created_at)].filter(Boolean).join(' · ')}</span>
                </button>
                <PlatformBadge platform={v.platform} short={shownAsShort(v)} />
              </li>
            ))}
          </ul>
        </div>
      )}
      {picking && (
        <Modal title={picking.length > 1 ? `File ${picking.length} videos` : 'File in a folder'} onClose={() => setPicking(null)}>
          <FolderPicker folders={folders.data ?? []} libraryId={lib.id} onPick={(f) => { void file(picking, f); setPicking(null); void folders.reload(); }} />
        </Modal>
      )}
      {tagging && (
        <Modal title={tagging.length > 1 ? `Tag ${tagging.length} videos` : 'Tag this video'} onClose={() => setTagging(null)}>
          <BulkTag videos={tagging} tags={tags.data ?? []} libraryId={lib.id} onDone={() => { setTagging(null); void items.reload(); void tags.reload(); }} />
        </Modal>
      )}
    </div>
  );
}

function accountLabelOf(v: VideoRow) { return v.accounts ? accountLabel({ platform: v.platform, handle: v.accounts.handle, display_name: v.accounts.display_name }) : null; }

function SwipeCard({ v, left, editable, onRight, onLeft, onUp, onTag, libraryId }: { v: VideoRow; libraryId: string; left: number; editable: boolean; onRight: () => void; onLeft: () => void; onUp: () => void; onTag: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const [d, setD] = useState({ x: 0, y: 0 });
  const hint = d.x > 60 ? 'File' : d.x < -60 ? 'Archive' : d.y < -60 ? 'Pipeline' : '';
  function end() {
    const { x, y } = d; start.current = null; setD({ x: 0, y: 0 });
    if (!editable) return;
    if (x > 90) onRight(); else if (x < -90) onLeft(); else if (y < -90) onUp();
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Not while typing, and not while a dialog (file, tag) is open over the card
      if (!editable || (e.target as HTMLElement)?.closest('input, textarea, select, [role=dialog]') || document.querySelector('.modal')) return;
      if (e.key === 'ArrowRight') onRight(); else if (e.key === 'ArrowLeft') onLeft(); else if (e.key === 'ArrowUp') { e.preventDefault(); onUp(); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [editable, onRight, onLeft, onUp]);
  const tagList = v.video_tags.flatMap((t) => (t.tags ? [t.tags] : []));
  return (
    <div className="swipe-wrap">
      <div ref={ref} className="swipe-card card" aria-label={`Inbox: ${videoTitle(v)}`}
        style={{ transform: `translate(${d.x}px, ${Math.min(0, d.y)}px) rotate(${d.x / 20}deg)` }}
        onPointerDown={(e) => { if ((e.target as HTMLElement).closest('button, a')) return; start.current = { x: e.clientX, y: e.clientY }; (e.target as HTMLElement).setPointerCapture?.(e.pointerId); }}
        onPointerMove={(e) => { if (start.current) setD({ x: e.clientX - start.current.x, y: e.clientY - start.current.y }); }}
        onPointerUp={end} onPointerCancel={() => { start.current = null; setD({ x: 0, y: 0 }); }}>
        {hint && <span className={`swipe-hint swipe-${hint.toLowerCase()}`}>{hint}</span>}
        <div className="swipe-media"><Thumb src={v.thumbnail_url} platform={v.platform} /><div className="vcard-badges"><PlatformBadge platform={v.platform} short={shownAsShort(v)} /></div></div>
        <div className="stack-sm swipe-body">
          <strong className="vcard-title">{videoTitle(v)}</strong>
          <span className="faint small">{accountLabelOf(v) ? `${accountLabelOf(v)} · ` : ''}saved by {v.profiles?.display_name ?? 'someone'} {timeAgo(v.created_at)}{v.saved_via && VIA[v.saved_via] ? ` via ${VIA[v.saved_via]}` : ''}</span>
          {v.notes && <p className="small prewrap">{v.notes}</p>}
          {tagList.length > 0 && <div className="row wrap tags">{tagList.map((t) => <span key={t.id} className="chip">{t.name}</span>)}</div>}
          <div className="row wrap">
            <a className="btn btn-ghost btn-sm" href={v.url} target="_blank" rel="noreferrer noopener"><ExternalLink /> Watch</a>
            {editable && <button className="btn btn-ghost btn-sm" onClick={onTag}><TagIcon /> Tag</button>}
            {editable && <SuggestTags videoId={v.id} libraryId={libraryId} />}
          </div>
        </div>
      </div>
      {editable && (
        <div className="swipe-actions">
          <button className="btn btn-secondary btn-lg" onClick={onLeft}><Archive /> Archive</button>
          <button className="btn btn-secondary btn-lg" onClick={onUp}><KanbanSquare /> Pipeline</button>
          <button className="btn btn-primary btn-lg" onClick={onRight}><FolderInput /> File</button>
        </div>
      )}
      <p className="faint small center">{left} in the Inbox · swipe right to file, left to archive, up for the pipeline (arrow keys work too)</p>
    </div>
  );
}

export function FolderPicker({ folders, libraryId, onPick }: { folders: Folder[]; libraryId: string; onPick: (f: Folder) => void }) {
  const toast = useToast();
  const [name, setName] = useState('');
  const last = localStorage.getItem('vl-last-folder');
  const sorted = useMemo(() => [...folders].sort((a, b) => (a.id === last ? -1 : b.id === last ? 1 : a.name.localeCompare(b.name))), [folders, last]);
  const pick = (f: Folder) => { localStorage.setItem('vl-last-folder', f.id); onPick(f); };
  return (
    <div className="stack">
      <div className="folder-pick">{sorted.map((f) => <button key={f.id} className="btn btn-secondary" onClick={() => pick(f)}>{f.name}</button>)}</div>
      <form className="row" onSubmit={async (e) => {
        e.preventDefault(); const n = name.trim().slice(0, 60); if (!n) return;
        const { data, error } = await sb().from('folders').insert({ library_id: libraryId, name: n }).select('id, name').single();
        if (error) toast(error.message, 'error'); else pick(data as Folder);
      }}>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="New folder" aria-label="New folder name" />
        <button className="btn btn-primary" type="submit"><Plus /> Create</button>
      </form>
    </div>
  );
}

export function BulkTag({ videos, tags, libraryId, onDone }: { videos: VideoRow[]; tags: Tag[]; libraryId: string; onDone: () => void }) {
  const toast = useToast();
  const [picked, setPicked] = useState<string[]>([]);
  const [name, setName] = useState(''); const [kind, setKind] = useState('hook');
  const [extra, setExtra] = useState<{ kind: string; name: string }[]>([]);
  async function apply() {
    const ids = [...picked];
    for (const t of extra) {
      const r = await sb().from('tags').upsert({ library_id: libraryId, kind: t.kind, name: tagName(t.name) }, { onConflict: 'library_id,kind,name' }).select('id').single();
      if (r.error) return toast(r.error.message, 'error');
      ids.push(r.data.id);
    }
    const rows = videos.flatMap((v) => ids.map((tag_id) => ({ library_id: libraryId, video_id: v.id, tag_id })));
    if (!rows.length) return onDone();
    const { error } = await sb().from('video_tags').upsert(rows, { onConflict: 'video_id,tag_id', ignoreDuplicates: true });
    if (error) toast(error.message, 'error'); else { toast(`Tagged ${videos.length} video${videos.length > 1 ? 's' : ''}`); onDone(); }
  }
  return (
    <div className="stack">
      {(['hook', 'format', 'product'] as const).map((k) => {
        const list = tags.filter((t) => t.kind === k);
        return list.length ? <div className="stack-sm" key={k}><span className="label">{k}</span><div className="row wrap">{list.map((t) => (
          <button key={t.id} className="chip chip-toggle" aria-pressed={picked.includes(t.id)} onClick={() => setPicked((p) => (p.includes(t.id) ? p.filter((x) => x !== t.id) : [...p, t.id]))}>{t.name}</button>
        ))}</div></div> : null;
      })}
      {extra.length > 0 && <div className="row wrap">{extra.map((t) => <span key={t.kind + t.name} className="chip chip-accent">{t.kind}: {t.name}</span>)}</div>}
      <form className="row" onSubmit={(e) => { e.preventDefault(); const n = tagName(name); if (n && !extra.some((x) => x.kind === kind && x.name === n)) { setExtra((x) => [...x, { kind, name: n }]); setName(''); } }}>
        <select className="select w-auto" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="New tag type"><option value="hook">Hook</option><option value="format">Format</option><option value="product">Product</option></select>
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="New tag" aria-label="New tag" />
        <button className="btn btn-secondary" type="submit">Add</button>
      </form>
      <button className="btn btn-primary btn-lg" onClick={apply} disabled={!picked.length && !extra.length}>Apply tags</button>
    </div>
  );
}
