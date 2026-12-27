import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, Flame, FolderPlus, Puzzle, GraduationCap, ExternalLink, Copy, Archive, FolderInput, KanbanSquare, Tag as TagIcon, X, CheckSquare, Keyboard } from 'lucide-react';
import { sb } from '../lib/client';
import { useLive, must } from '../lib/data';
import { accountLabel, applyFilters, bestStats, emptyFilters, formatCount, hookOf, LIBRARY_SELECT, moveCursor, outlier, tagKey, type Filters, type VideoRow } from '../lib/model';
import { canEdit, useSession } from '../lib/session';
import { go } from '../lib/router';
import { Empty, Modal, Notice, PlatformBadge, Thumb, useToast } from '../ui/kit';
import { VideoDrawer } from './VideoDrawer';
import { BulkTag, FolderPicker } from './Inbox';

type Folder = { id: string; name: string };
type TagRow = { id: string; kind: string; name: string };

/** True when a key press belongs to a text field or a dialog, so page shortcuts stay out of the way. */
function typing(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  return !!t?.closest('input, textarea, select, [contenteditable=true], [role=dialog]') || e.metaKey || e.ctrlKey || e.altKey;
}

export function LibraryPage({ openVideo }: { openVideo?: string }) {
  const { library } = useSession();
  const lib = library!;
  const editable = canEdit(lib);
  const toast = useToast();
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const videos = useLive(async () => must(sb().from('videos').select(LIBRARY_SELECT).eq('library_id', lib.id).order('created_at', { ascending: false }).limit(2000)) as Promise<VideoRow[]>,
    ['videos', 'video_tags', 'video_stats', 'alerts', 'video_products', 'breakdowns'], lib.id);
  const folders = useLive(async () => must(sb().from('folders').select('id, name').eq('library_id', lib.id).order('name')) as Promise<Folder[]>, ['folders'], lib.id);
  const products = useLive(async () => must(sb().from('products').select('id, name').eq('library_id', lib.id).order('name')) as Promise<{ id: string; name: string }[]>, ['products'], lib.id);
  const allTags = useLive(async () => must(sb().from('tags').select('id, kind, name').eq('library_id', lib.id).in('kind', ['hook', 'format', 'product']).order('name')) as Promise<TagRow[]>, ['tags'], lib.id);

  const rows = videos.data;
  const tags = useMemo(() => {
    const m = new Map<string, { kind: string; name: string }>();
    rows?.forEach((r) => r.video_tags.forEach((t) => t.tags && m.set(tagKey(t.tags), t.tags)));
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [rows]);
  const savers = useMemo(() => [...new Set((rows ?? []).flatMap((r) => (r.source === 'saved' && r.profiles?.display_name ? [r.profiles.display_name] : [])))].sort(), [rows]);
  const shown = useMemo(() => (rows ? applyFilters(rows, filters) : []), [rows, filters]);
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => setFilters((f) => ({ ...f, [k]: v }));
  const savedCount = rows?.filter((r) => r.source === 'saved').length ?? 0;
  const active = Object.entries(filters).some(([k, v]) => k !== 'sort' && (v ?? '') !== ((emptyFilters as any)[k] ?? ''));

  // Selection for bulk actions, and the j/k keyboard cursor
  const [selected, setSelected] = useState<string[]>([]);
  const [cursor, setCursor] = useState(-1);
  const [picking, setPicking] = useState<VideoRow[] | null>(null);
  const [tagging, setTagging] = useState<VideoRow[] | null>(null);
  const [help, setHelp] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const gridRef = useRef<HTMLUListElement>(null);
  const picked = useMemo(() => shown.filter((v) => selected.includes(v.id)), [shown, selected]);
  const toggle = (id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  useEffect(() => { setCursor((c) => Math.min(c, shown.length - 1)); }, [shown.length]);
  // Selected videos that a filter hid are dropped, so a bulk action only touches what's on screen
  useEffect(() => {
    const visible = new Set(shown.map((v) => v.id));
    setSelected((s) => (s.every((id) => visible.has(id)) ? s : s.filter((id) => visible.has(id))));
  }, [shown]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && document.activeElement === searchRef.current) { searchRef.current?.blur(); return; }
      if (typing(e) || openVideo) return;
      if (e.key === '/') { e.preventDefault(); searchRef.current?.focus(); searchRef.current?.select(); }
      else if (e.key === 'j' || e.key === 'k') { e.preventDefault(); setCursor((c) => moveCursor(c, e.key === 'j' ? 1 : -1, shown.length)); }
      else if ((e.key === 'Enter' || e.key === 'o') && shown[cursor]) { e.preventDefault(); go(`video/${shown[cursor]!.id}`); }
      else if (e.key === 'x' && shown[cursor] && editable) { e.preventDefault(); toggle(shown[cursor]!.id); }
      else if (e.key === 'v' && shown[cursor]) { e.preventDefault(); window.open(shown[cursor]!.url, '_blank', 'noopener,noreferrer'); }
      else if (e.key === 'Escape' && selected.length) setSelected([]);
      else if (e.key === '?') setHelp((h) => !h);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [shown, cursor, selected.length, openVideo, editable]);
  // Keep the card under the cursor in view
  useEffect(() => {
    const el = gridRef.current?.children[cursor] as HTMLElement | undefined;
    el?.scrollIntoView?.({ block: 'nearest' });
  }, [cursor]);

  async function newFolder() {
    const name = prompt('Folder name')?.trim();
    if (!name) return;
    const { error } = await sb().from('folders').insert({ library_id: lib.id, name: name.slice(0, 60) });
    if (error) toast(error.message, 'error'); else { toast(`Folder "${name}" created`); void folders.reload(); }
  }
  async function patch(vs: VideoRow[], values: Record<string, unknown>, label: string) {
    const { error } = await sb().from('videos').update({ ...values, updated_at: new Date().toISOString() }).in('id', vs.map((v) => v.id));
    if (error) return toast(error.message, 'error');
    toast(label); setSelected([]); void videos.reload();
  }
  async function toPipeline(vs: VideoRow[]) {
    const { error } = await sb().from('pipeline_items').insert(vs.map((v) => ({ library_id: lib.id, video_id: v.id, title: (v.title ?? v.caption ?? 'Video idea').slice(0, 200), stage: 'saved' })));
    if (error) return toast(error.message, 'error');
    toast(`${vs.length} added to the pipeline`); setSelected([]);
  }
  const plural = (n: number) => `${n} video${n === 1 ? '' : 's'}`;

  return (
    <div className="page">
      <header className="page-head">
        <div><h1>Library</h1><p className="muted">{rows ? `${savedCount} saved videos in ${lib.name}` : 'Loading…'}</p></div>
        <button className="btn btn-ghost btn-sm hide-phone" onClick={() => setHelp((h) => !h)} aria-expanded={help}><Keyboard /> Shortcuts</button>
      </header>
      {help && (
        <div className="alert alert-info small" role="status">
          <div><kbd>/</kbd> search · <kbd>j</kbd>/<kbd>k</kbd> next/previous · <kbd>Enter</kbd> open · <kbd>v</kbd> watch original · {editable && <><kbd>x</kbd> select · </>}<kbd>Esc</kbd> clear selection · <kbd>?</kbd> this help</div>
        </div>
      )}

      <section className="toolbar" aria-label="Filters">
        <div className="input-icon grow" style={{ minWidth: 220 }}>
          <Search aria-hidden />
          <input ref={searchRef} className="input" type="search" placeholder="Search titles, captions, hooks, notes, creators, tags  ( / )" value={filters.search} onChange={(e) => set('search', e.target.value)} aria-label="Search" />
        </div>
        <select className="select w-auto" value={filters.platform} onChange={(e) => set('platform', e.target.value as Filters['platform'])} aria-label="Platform">
          <option value="">All platforms</option><option value="youtube">YouTube</option><option value="tiktok">TikTok</option><option value="instagram">Instagram</option>
        </select>
        <select className="select w-auto" value={filters.format} onChange={(e) => set('format', e.target.value as Filters['format'])} aria-label="Format">
          <option value="">Short and long</option><option value="short">Short</option><option value="long">Long</option>
        </select>
        <select className="select w-auto" value={filters.tag} onChange={(e) => set('tag', e.target.value)} aria-label="Tag">
          <option value="">All tags</option>{tags.map(([k, t]) => <option key={k} value={k}>{t.kind}: {t.name}</option>)}
        </select>
        {savers.length > 1 && (
          <select className="select w-auto" value={filters.savedBy ?? ''} onChange={(e) => set('savedBy', e.target.value)} aria-label="Saved by">
            <option value="">Saved by anyone</option>{savers.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        )}
        <select className="select w-auto" value={filters.since ?? ''} onChange={(e) => set('since', e.target.value as Filters['since'])} aria-label="Saved when">
          <option value="">Any time</option><option value="1">Last 24 hours</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option>
        </select>
        {(products.data?.length ?? 0) > 0 && (
          <select className="select w-auto" value={filters.product} onChange={(e) => set('product', e.target.value)} aria-label="Product">
            <option value="">All products</option>{products.data!.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        )}
        <select className="select w-auto" value={filters.sort} onChange={(e) => set('sort', e.target.value as Filters['sort'])} aria-label="Sort">
          <option value="newest">Newest saves</option><option value="views">Most views</option><option value="likes">Most likes</option><option value="outlier">Biggest outliers</option>
        </select>
      </section>

      <div className="row wrap folder-row">
        <button className="chip chip-toggle" aria-pressed={filters.folder === ''} onClick={() => set('folder', '')}>All folders</button>
        {folders.data?.map((f) => (
          <button key={f.id} className="chip chip-toggle" aria-pressed={filters.folder === f.id} onClick={() => set('folder', filters.folder === f.id ? '' : f.id)}>{f.name}</button>
        ))}
        {editable && <button className="btn btn-ghost btn-sm" onClick={newFolder}><FolderPlus /> New folder</button>}
        <span className="grow" />
        <label className="check small"><input type="checkbox" checked={filters.includeTracked} onChange={(e) => set('includeTracked', e.target.checked)} /> Show tracked posts</label>
        <label className="check small"><input type="checkbox" checked={!!filters.showArchived} onChange={(e) => set('showArchived', e.target.checked)} /> Show archived</label>
        <button className="btn btn-ghost btn-sm" onClick={() => go(filters.folder ? `study/${filters.folder}` : 'study')}><GraduationCap /> Study mode</button>
      </div>

      {editable && picked.length > 0 && (
        <div className="bulk-bar card" role="toolbar" aria-label="Selected videos">
          <strong className="small">{plural(picked.length)} selected</strong>
          <button className="btn btn-ghost btn-sm" onClick={() => setSelected(shown.map((v) => v.id))}><CheckSquare /> All {shown.length}</button>
          <span className="grow" />
          <button className="btn btn-secondary btn-sm" onClick={() => setTagging(picked)}><TagIcon /> Tag</button>
          <button className="btn btn-secondary btn-sm" onClick={() => setPicking(picked)}><FolderInput /> Move</button>
          <button className="btn btn-secondary btn-sm" onClick={() => void toPipeline(picked)}><KanbanSquare /> Pipeline</button>
          <button className="btn btn-secondary btn-sm" onClick={() => void patch(picked, { archived_at: new Date().toISOString(), in_inbox: false }, `${plural(picked.length)} archived`)}><Archive /> Archive</button>
          <button className="btn btn-ghost btn-sm btn-icon" onClick={() => setSelected([])} aria-label="Clear selection"><X /></button>
        </div>
      )}

      {videos.error && <Notice>{videos.error}</Notice>}
      {!rows ? (
        <ul className="grid" aria-busy="true">{Array.from({ length: 8 }, (_, i) => <li key={i} className="vcard"><div className="skeleton" style={{ aspectRatio: '3/4' }} /><div className="vcard-body stack-sm"><div className="skeleton" style={{ height: 14 }} /><div className="skeleton" style={{ height: 12, width: '60%' }} /></div></li>)}</ul>
      ) : shown.length === 0 ? (
        rows.length === 0 ? (
          <Empty icon={<Puzzle />} title="No saves yet" action={<button className="btn btn-primary" onClick={() => go('save')}>Save a video</button>}>
            Paste a link on the Save page, share a video to the app, or press Save on a YouTube, TikTok or Reels page with the extension. It shows up here for everyone in {lib.name}.
          </Empty>
        ) : (
          <Empty icon={<Search />} title="Nothing matches these filters" action={active ? <button className="btn btn-secondary" onClick={() => setFilters(emptyFilters)}>Clear filters</button> : undefined} />
        )
      ) : (
        <>
          <p className="faint small">{shown.length === rows.length ? plural(shown.length) : `${shown.length} of ${plural(rows.length)}`}</p>
          <ul className="grid" ref={gridRef}>{shown.map((v, i) => (
            <VideoCard key={v.id} v={v} focused={i === cursor} selectable={editable} selected={selected.includes(v.id)} selecting={selected.length > 0}
              onToggle={() => toggle(v.id)} onOpen={() => { setCursor(i); go(`video/${v.id}`); }} onCopied={(what) => toast(`${what} copied`)} />
          ))}</ul>
        </>
      )}
      {openVideo && <VideoDrawer videoId={openVideo} onClose={() => go('library')} onChanged={() => void videos.reload()} />}
      {picking && (
        <Modal title={`Move ${plural(picking.length)} to a folder`} onClose={() => setPicking(null)}>
          <FolderPicker folders={folders.data ?? []} libraryId={lib.id} onPick={(f) => { void patch(picking, { folder_id: f.id, in_inbox: false }, `Moved to ${f.name}`); setPicking(null); void folders.reload(); }} />
        </Modal>
      )}
      {tagging && (
        <Modal title={`Tag ${plural(tagging.length)}`} onClose={() => setTagging(null)}>
          <BulkTag videos={tagging} tags={allTags.data ?? []} libraryId={lib.id} onDone={() => { setTagging(null); setSelected([]); void videos.reload(); void allTags.reload(); }} />
        </Modal>
      )}
    </div>
  );
}

async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

function VideoCard({ v, onOpen, focused, selectable, selected, selecting, onToggle, onCopied }: {
  v: VideoRow; onOpen: () => void; focused: boolean; selectable: boolean; selected: boolean; selecting: boolean; onToggle: () => void; onCopied: (what: string) => void;
}) {
  const s = bestStats(v);
  const o = outlier(v);
  const hook = hookOf(v);
  const who = v.accounts ? accountLabel({ platform: v.platform, handle: v.accounts.handle, display_name: v.accounts.display_name }) : null;
  const copy = async (text: string, what: string) => { if (await copyText(text)) onCopied(what); else prompt(`Copy the ${what.toLowerCase()}`, text); };
  return (
    <li className={`vcard ${focused ? 'vcard-focused' : ''} ${selected ? 'vcard-selected' : ''}`} aria-current={focused ? 'true' : undefined}>
      {selectable && (
        <label className={`vcard-check ${selecting || selected ? 'show' : ''}`} title="Select (x)">
          <input type="checkbox" checked={selected} onChange={onToggle} aria-label={`Select ${v.title ?? v.caption ?? 'video'}`} />
        </label>
      )}
      <button className="vcard-hit" onClick={selecting ? onToggle : onOpen} aria-label={`${selecting ? 'Select' : 'Open'} ${v.title ?? v.caption ?? 'video'}`}>
        <div className="vcard-thumb">
          <Thumb src={v.thumbnail_url} platform={v.platform} />
          <div className="vcard-badges"><PlatformBadge platform={v.platform} short={v.format === 'short'} />{v.source === 'tracked' && <span className="badge badge-neutral">Tracked</span>}</div>
          {o && <span className="badge badge-outlier vcard-outlier"><Flame /> {o}x</span>}
        </div>
        <div className="vcard-body">
          <p className="vcard-title">{v.title ?? v.caption ?? v.platform_id}</p>
          {who && <p className="faint small ellipsis">{who}</p>}
          <p className="small tabular vcard-stats"><strong>{formatCount(s.views)}</strong> views · <strong>{formatCount(s.likes)}</strong> likes</p>
          {v.video_tags.length > 0 && (
            <div className="row wrap tags">{v.video_tags.slice(0, 4).map((t) => t.tags && <span key={t.tags.id} className={`chip ${t.added_by === 'ai' ? 'chip-ai' : ''}`}>{t.tags.name}</span>)}</div>
          )}
        </div>
      </button>
      <div className="vcard-actions">
        <a className="btn btn-ghost btn-sm btn-icon" href={v.url} target="_blank" rel="noreferrer noopener" title="Watch the original" aria-label="Watch the original"><ExternalLink /></a>
        <button className="btn btn-ghost btn-sm btn-icon" onClick={() => void copy(v.url, 'Link')} title="Copy link" aria-label="Copy link"><Copy /></button>
        {(hook || v.caption || v.title) && (
          <button className="btn btn-ghost btn-sm" onClick={() => void copy(hook ?? v.caption ?? v.title ?? '', hook ? 'Hook' : 'Caption')} title={hook ? 'Copy the hook' : 'Copy the caption'}>{hook ? 'Copy hook' : 'Copy caption'}</button>
        )}
      </div>
    </li>
  );
}
