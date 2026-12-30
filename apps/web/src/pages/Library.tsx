import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Search, Flame, FolderPlus, Puzzle, GraduationCap, ExternalLink, Copy, Archive, FolderInput, KanbanSquare, Tag as TagIcon, X, CheckSquare, Keyboard, RefreshCw, Download, Share2, Pencil, Trash2, BookmarkPlus } from 'lucide-react';
import { dropFilter, keepFilter, readFilters, sameFilters } from '../lib/saved-filters';
import { sb } from '../lib/client';
import { useLive, must } from '../lib/data';
import { engagementRate, hasNumbers, percent, PLATFORM_LABELS, PLATFORMS } from '@vl/core';
import { accountLabel, applyFilters, bestStats, emptyFilters, formatCount, hookOf, LIBRARY_SELECT, LIBRARY_SORTS, moveCursor, outlier, sortValueOf, tagKey, type Filters, type VideoRow, shownAsShort, videoTitle, timeAgo } from '../lib/model';
import { canEdit, useSession } from '../lib/session';
import { goBack, go } from '../lib/router';
import { Empty, Modal, Notice, PlatformBadge, Thumb, useDialog, useToast } from '../ui/kit';
import { refreshDetails, refreshMessage } from '../lib/assist';
import { downloadable } from '../lib/extension';
import { JobModal } from '../ui/jobs';
import { downloadCsv, libraryCsv } from '../lib/csv';
import { localDate } from '../lib/dates';
import { ShareFolder } from './Share';
import { VideoDrawer } from './VideoDrawer';
import { BulkTag, FolderPicker } from './Inbox';

type Folder = { id: string; name: string };
type TagRow = { id: string; kind: string; name: string };
const LIBRARY_LIMIT = 2000;
const STATS_PER_VIDEO = 5;
/** Cards drawn at a time; more are added as you scroll. */
const PAGE = 60;

/** True when a key press belongs to a text field or a dialog, so page shortcuts stay out of the way. */
function typing(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  return !!t?.closest('input, textarea, select, [contenteditable=true], [role=dialog]') || e.metaKey || e.ctrlKey || e.altKey;
}

export function LibraryPage({ openVideo }: { openVideo?: string }) {
  const { library } = useSession();
  const lib = library!;
  const editable = canEdit(lib), folderEdit = editable && !lib.areas; // team members with limited access don't change folders
  const toast = useToast();
  const dialog = useDialog();
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const [kept, setKept] = useState(() => readFilters(lib.id));
  useEffect(() => setKept(readFilters(lib.id)), [lib.id]);
  // Tracked posts pile up daily, so they are only fetched when shown (they used to push older saves past the limit),
  // and each video brings only its latest few readings instead of its whole history
  const videos = useLive(async () => {
    const page = async (from: number) => {
      let q = sb().from('videos').select(LIBRARY_SELECT, { count: 'exact' }).eq('library_id', lib.id);
      if (!filters.includeTracked) q = q.eq('source', 'saved');
      const { data, error, count } = await q.order('created_at', { ascending: false }).order('id')
        .order('taken_at', { referencedTable: 'video_stats', ascending: false }).limit(STATS_PER_VIDEO, { referencedTable: 'video_stats' })
        .range(from, LIBRARY_LIMIT - 1);
      if (error) throw new Error(error.message);
      return { rows: (data ?? []) as unknown as VideoRow[], total: count ?? (data ?? []).length };
    };
    // The server may send fewer rows than asked for (its own limit is 1,000 by default): ask for the rest
    const all = await page(0);
    while (all.rows.length < Math.min(all.total, LIBRARY_LIMIT)) {
      const next = await page(all.rows.length);
      if (!next.rows.length) break;
      all.rows.push(...next.rows);
    }
    return all;
  }, ['videos', 'video_tags', 'video_stats', 'alerts', 'video_products', 'breakdowns'], lib.id, [filters.includeTracked]);
  const folders = useLive(async () => must(sb().from('folders').select('id, name').eq('library_id', lib.id).order('name')) as Promise<Folder[]>, ['folders'], lib.id);
  const products = useLive(async () => must(sb().from('products').select('id, name').eq('library_id', lib.id).order('name')) as Promise<{ id: string; name: string }[]>, ['products'], lib.id);
  const allTags = useLive(async () => must(sb().from('tags').select('id, kind, name').eq('library_id', lib.id).in('kind', ['hook', 'format', 'product']).order('name')) as Promise<TagRow[]>, ['tags'], lib.id);

  const rows = videos.data?.rows ?? null;
  const truncated = videos.data ? videos.data.total > videos.data.rows.length : false;
  const tags = useMemo(() => {
    const m = new Map<string, { kind: string; name: string }>();
    rows?.forEach((r) => r.video_tags.forEach((t) => t.tags && m.set(tagKey(t.tags), t.tags)));
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [rows]);
  const savers = useMemo(() => [...new Set((rows ?? []).flatMap((r) => (r.source === 'saved' && r.profiles?.display_name ? [r.profiles.display_name] : [])))].sort(), [rows]);
  // Typing stays quick in a big library: the list catches up right after the letters
  const search = useDeferredValue(filters.search);
  const applied = useMemo(() => ({ ...filters, search }), [filters, search]);
  const shown = useMemo(() => (rows ? applyFilters(rows, applied) : []), [rows, applied]);
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => setFilters((f) => ({ ...f, [k]: v }));
  const savedCount = rows?.filter((r) => r.source === 'saved').length ?? 0;
  const active = Object.entries(filters).some(([k, v]) => k !== 'sort' && (v ?? '') !== ((emptyFilters as any)[k] ?? ''));

  // Selection for bulk actions, and the j/k keyboard cursor
  const [selected, setSelected] = useState<string[]>([]);
  const [saving, setSaving] = useState<VideoRow[] | null>(null);
  const [cursor, setCursor] = useState(-1);
  const [picking, setPicking] = useState<VideoRow[] | null>(null);
  const [tagging, setTagging] = useState<VideoRow[] | null>(null);
  const [help, setHelp] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const gridRef = useRef<HTMLUListElement>(null);
  const picked = useMemo(() => shown.filter((v) => selected.includes(v.id)), [shown, selected]);
  const toggle = useCallback((id: string) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id])), []);
  const openCard = useCallback((id: string, i: number) => { setCursor(i); go(`video/${id}`); }, []);
  const copied = useCallback((what: string) => toast(`${what} copied`), [toast]);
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
  // Only the first cards are drawn; the next ones when the end of the list comes near (or the j key reaches it)
  const [drawn, setDrawn] = useState(PAGE);
  const moreRef = useRef<HTMLDivElement>(null);
  useEffect(() => { setDrawn(PAGE); }, [applied]);
  useEffect(() => { if (cursor >= drawn) setDrawn(cursor + PAGE); }, [cursor, drawn]);
  useEffect(() => {
    if (!moreRef.current || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) setDrawn((n) => n + PAGE); }, { rootMargin: '800px' });
    io.observe(moreRef.current);
    return () => io.disconnect();
  }, [drawn, shown.length]);
  // Keep the card under the cursor in view
  useEffect(() => {
    const el = gridRef.current?.children[cursor] as HTMLElement | undefined;
    el?.scrollIntoView?.({ block: 'nearest' });
  }, [cursor]);

  async function keep() {
    const name = await dialog.ask({ title: 'Save these filters', label: 'Name', placeholder: 'e.g. Fast TikToks this month', maxLength: 40, ok: 'Save' });
    if (name?.trim()) { setKept(keepFilter(lib.id, name.trim().slice(0, 40), filters)); toast('Filters saved on this device'); }
  }
  async function newFolder() {
    const name = await dialog.ask({ title: 'New folder', label: 'Folder name', placeholder: 'e.g. Kitchen gadgets', maxLength: 60, ok: 'Create folder' });
    if (!name) return;
    const { error } = await sb().from('folders').insert({ library_id: lib.id, name: name.slice(0, 60) });
    if (error) toast(error.message, 'error'); else { toast(`Folder "${name}" created`); void folders.reload(); }
  }
  async function renameFolder(f: Folder) {
    const name = await dialog.ask({ title: 'Rename folder', label: 'Folder name', value: f.name, maxLength: 60, ok: 'Rename' });
    if (!name || name === f.name) return;
    const { error } = await sb().from('folders').update({ name: name.slice(0, 60) }).eq('id', f.id);
    if (error) toast(error.message, 'error'); else { toast(`Renamed to "${name}"`); void folders.reload(); }
  }
  async function deleteFolder(f: Folder) {
    const ok = await dialog.confirm({ title: `Delete "${f.name}"?`, text: 'Its videos stay in the library, without a folder. A shared link to this folder stops working.', ok: 'Delete folder', danger: true });
    if (!ok) return;
    const { error } = await sb().from('folders').delete().eq('id', f.id);
    if (error) toast(error.message, 'error'); else { toast(`Folder "${f.name}" deleted, its videos kept`); set('folder', ''); void folders.reload(); void videos.reload(); }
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
  async function archive(vs: VideoRow[]) {
    const ids = vs.map((v) => v.id);
    const prev = new Map(vs.map((v) => [v.id, { in_inbox: !!v.in_inbox }]));
    const { error } = await sb().from('videos').update({ archived_at: new Date().toISOString(), in_inbox: false, updated_at: new Date().toISOString() }).in('id', ids);
    if (error) return toast(error.message, 'error');
    setSelected([]); void videos.reload();
    toast(`${plural(vs.length)} archived`, 'info', { label: 'Undo', run: async () => {
      const back = [...prev.entries()];
      const inbox = back.filter(([, p]) => p.in_inbox).map(([id]) => id), rest = back.filter(([, p]) => !p.in_inbox).map(([id]) => id);
      const r1 = inbox.length ? await sb().from('videos').update({ archived_at: null, in_inbox: true }).in('id', inbox) : { error: null };
      const r2 = rest.length ? await sb().from('videos').update({ archived_at: null }).in('id', rest) : { error: null };
      if (r1.error || r2.error) toast((r1.error ?? r2.error)!.message, 'error'); else void videos.reload();
    } });
  }
  const [refreshing, setRefreshing] = useState<{ done: number; total: number } | null>(null);
  /** Fetches details again for the picked videos, a few at a time (only YouTube and TikTok have a free source). */
  async function refreshMany(vs: VideoRow[]) {
    const todo = vs.filter((v) => v.platform === 'youtube' || v.platform === 'tiktok').slice(0, 50);
    if (!todo.length) return toast('Only YouTube and TikTok videos can be refreshed', 'error');
    setRefreshing({ done: 0, total: todo.length });
    let filled = 0, failed = 0, done = 0;
    for (let i = 0; i < todo.length; i += 3) {
      await Promise.all(todo.slice(i, i + 3).map(async (v) => {
        try { const r = await refreshDetails(v.id); if (refreshMessage(r).ok) filled++; else failed++; } catch { failed++; }
        setRefreshing({ done: ++done, total: todo.length });
      }));
    }
    setRefreshing(null); setSelected([]); void videos.reload();
    toast(failed ? `Refreshed ${filled}, ${failed} couldn't be refreshed` : `Refreshed ${plural(filled)}`, failed && !filled ? 'error' : 'info');
  }
  const { reload } = videos;
  const refreshOne = useCallback(async (v: VideoRow) => {
    try { const m = refreshMessage(await refreshDetails(v.id)); toast(m.text, m.ok ? 'info' : 'error'); void reload(); }
    catch (e) { toast((e as Error).message, 'error'); }
  }, [toast, reload]);
  const [sharing, setSharing] = useState(false);
  const currentFolder = folders.data?.find((f) => f.id === filters.folder) ?? null;

  return (
    <div className="page">
      <header className="page-head">
        <div><h1>Library</h1><p className="muted">{rows ? `${savedCount} saved videos in ${lib.name}` : 'Loading…'}</p></div>
        <div className="row wrap">
          {rows && shown.length > 0 && <button className="btn btn-ghost btn-sm" onClick={() => downloadCsv(`${lib.name}-library-${localDate()}.csv`, libraryCsv(shown, folders.data ?? []))} title="Download what's shown as a spreadsheet (CSV)"><Download /> Export CSV</button>}
          <button className="btn btn-ghost btn-sm hide-phone" onClick={() => setHelp((h) => !h)} aria-expanded={help}><Keyboard /> Shortcuts</button>
        </div>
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
          <option value="">All platforms</option><option value="youtube">YouTube</option><option value="shorts">YouTube Shorts</option><option value="tiktok">TikTok</option><option value="instagram">Instagram</option>
          {PLATFORMS.filter((p) => !hasNumbers(p)).map((p) => <option key={p} value={p}>{PLATFORM_LABELS[p]}</option>)}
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
          {LIBRARY_SORTS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
        </select>
      </section>

      <div className="row wrap folder-row">
        <button className="chip chip-toggle" aria-pressed={filters.folder === ''} onClick={() => set('folder', '')}>All folders</button>
        {folders.data?.map((f) => (
          <button key={f.id} className="chip chip-toggle" aria-pressed={filters.folder === f.id} onClick={() => set('folder', filters.folder === f.id ? '' : f.id)}>{f.name}</button>
        ))}
        {folderEdit && <button className="btn btn-ghost btn-sm" onClick={newFolder}><FolderPlus /> New folder</button>}
        {currentFolder && <button className="btn btn-ghost btn-sm" onClick={() => setSharing(true)}><Share2 /> Share folder</button>}
        {folderEdit && currentFolder && <><button className="btn btn-ghost btn-sm" onClick={() => void renameFolder(currentFolder)}><Pencil /> Rename</button><button className="btn btn-ghost btn-sm" onClick={() => void deleteFolder(currentFolder)}><Trash2 /> Delete folder</button></>}
        <span className="grow" />
        <label className="check small"><input type="checkbox" checked={filters.includeTracked} onChange={(e) => set('includeTracked', e.target.checked)} /> Show tracked posts</label>
        <label className="check small"><input type="checkbox" checked={!!filters.showArchived} onChange={(e) => set('showArchived', e.target.checked)} /> Show archived</label>
        <button className="btn btn-ghost btn-sm" onClick={() => go(filters.folder ? `study/${filters.folder}` : 'study')}><GraduationCap /> Study mode</button>
      </div>

      {(kept.length > 0 || active || filters.sort !== 'newest') && (
        <div className="row wrap" role="group" aria-label="Saved filters">
          {kept.map((k) => { const on = sameFilters(k.f, filters); return (
            <span key={k.name} className="row-xs"><button className="chip chip-toggle" aria-pressed={on} onClick={() => setFilters(on ? emptyFilters : k.f)}>{k.name}</button>
              {on && <button className="btn btn-ghost btn-sm btn-icon" onClick={() => setKept(dropFilter(lib.id, k.name))} aria-label={`Remove saved filters ${k.name}`} title="Remove"><X /></button>}</span>); })}
          {(active || filters.sort !== 'newest') && !kept.some((k) => sameFilters(k.f, filters)) && <button className="btn btn-ghost btn-sm" onClick={() => void keep()}><BookmarkPlus /> Save these filters</button>}
        </div>
      )}

      {editable && picked.length > 0 && (
        <div className="bulk-bar card" role="toolbar" aria-label="Selected videos">
          <strong className="small">{plural(picked.length)} selected</strong>
          <button className="btn btn-ghost btn-sm" onClick={() => setSelected(shown.map((v) => v.id))}><CheckSquare /> All {shown.length}</button>
          <span className="grow" />
          <button className="btn btn-secondary btn-sm" onClick={() => setTagging(picked)}><TagIcon /> Tag</button>
          <button className="btn btn-secondary btn-sm" onClick={() => setPicking(picked)}><FolderInput /> Move</button>
          <button className="btn btn-secondary btn-sm" onClick={() => void toPipeline(picked)}><KanbanSquare /> Pipeline</button>
          <button className="btn btn-secondary btn-sm" onClick={() => void refreshMany(picked)} disabled={!!refreshing}>{refreshing ? <><span className="spinner" /> {refreshing.done}/{refreshing.total}</> : <><RefreshCw /> Refresh</>}</button>
          <button className="btn btn-secondary btn-sm" onClick={() => void archive(picked)}><Archive /> Archive</button>
          {picked.some(downloadable) && <button className="btn btn-secondary btn-sm" onClick={() => setSaving(picked.filter(downloadable))}><Download /> Download</button>}
          <button className="btn btn-ghost btn-sm btn-icon" onClick={() => setSelected([])} aria-label="Clear selection"><X /></button>
        </div>
      )}

      {saving && <JobModal kind="video" items={saving.map((v) => ({ platform: v.platform, url: v.url, label: v.title ?? 'Video' }))} onClose={() => setSaving(null)} />}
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
          <p className="faint small">{shown.length === rows.length ? plural(shown.length) : `${shown.length} of ${plural(rows.length)}`}{unknownNote(shown, filters.sort)}</p>
          {truncated && <Notice kind="info">Showing the newest {rows.length} of {videos.data!.total}. Search and filters look at these; archive old saves or turn off tracked posts to see older ones.</Notice>}
          <ul className="grid" ref={gridRef}>{shown.slice(0, drawn).map((v, i) => (
            <VideoCard key={v.id} v={v} index={i} focused={i === cursor} selectable={editable} selected={selected.includes(v.id)} selecting={selected.length > 0}
              onToggle={toggle} onOpen={openCard} onCopied={copied}
              onRefresh={editable && !v.title && !v.thumbnail_url && (v.platform === 'youtube' || v.platform === 'tiktok') ? refreshOne : undefined} />
          ))}</ul>
          {drawn < shown.length && <div className="row more-cards" ref={moreRef}><button className="btn btn-secondary" onClick={() => setDrawn((n) => n + PAGE)}>Show more ({shown.length - drawn} left)</button></div>}
        </>
      )}
      {/* key: each video gets a fresh panel, so typed notes or an AI draft never carry over to the next video */}
      {openVideo && <VideoDrawer key={openVideo} videoId={openVideo} onClose={() => goBack('library')} onChanged={() => void videos.reload()} />}
      {sharing && currentFolder && <ShareFolder folder={currentFolder} editable={folderEdit} onClose={() => setSharing(false)} />}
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

/** "· 12 have no view count (listed last)" when sorting by a number some videos don't have. */
function unknownNote(rows: VideoRow[], sort: Filters['sort']): string {
  if (sort === 'newest' || sort === 'oldest' || sort === 'outlier') return '';
  const n = rows.filter((v) => sortValueOf(v, sort) == null).length;
  if (!n) return '';
  const what = sort.startsWith('views') ? 'view count' : sort.startsWith('likes') ? 'like count' : sort === 'comments' ? 'comment count' : 'engagement (needs views and likes)';
  return ` · ${n} ${n === 1 ? 'has' : 'have'} no ${what}, listed last`;
}

/** The numbers on a card in full, where they came from, and why one is missing. */
function statsTitle(platform: VideoRow['platform'], s: ReturnType<typeof bestStats>): string {
  const full = (n: number | null, what: string) => (n == null ? `${what}: — (not known yet)` : `${what}: ${n.toLocaleString()}`);
  const eng = engagementRate(s);
  return [full(s.views, 'Views'), full(s.likes, 'Likes'), full(s.comments, 'Comments'),
    eng != null ? `Engagement: ${percent(eng)} (calculated by Video Library)` : '',
    platform === 'youtube' ? 'YouTube numbers from the YouTube Data API, refreshed within 30 days' : platform === 'instagram' ? 'Instagram gives views for Reels only' : ''].filter(Boolean).join('\n');
}

/** Memoized, with handlers that stay the same between renders: moving the cursor or ticking a card redraws that card only. */
const VideoCard = memo(function VideoCard({ v, index, onOpen, focused, selectable, selected, selecting, onToggle, onCopied, onRefresh }: {
  v: VideoRow; index: number; onOpen: (id: string, index: number) => void; focused: boolean; selectable: boolean; selected: boolean; selecting: boolean; onToggle: (id: string) => void; onCopied: (what: string) => void;
  onRefresh?: (v: VideoRow) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const s = bestStats(v);
  const eng = engagementRate(s);
  const o = outlier(v);
  const hook = hookOf(v);
  const who = v.accounts ? accountLabel({ platform: v.platform, handle: v.accounts.handle, display_name: v.accounts.display_name }) : null;
  const dialog = useDialog();
  const copy = async (text: string, what: string) => { if (await copyText(text)) onCopied(what); else await dialog.ask({ title: `Copy the ${what.toLowerCase()}`, label: what, value: text, ok: 'Done' }); };
  return (
    <li className={`vcard ${focused ? 'vcard-focused' : ''} ${selected ? 'vcard-selected' : ''}`} aria-current={focused ? 'true' : undefined}>
      {selectable && (
        <label className={`vcard-check ${selecting || selected ? 'show' : ''}`} title="Select (x)">
          <input type="checkbox" checked={selected} onChange={() => onToggle(v.id)} aria-label={`Select ${v.title ?? v.caption ?? 'video'}`} />
        </label>
      )}
      <button className="vcard-hit" onClick={() => (selecting ? onToggle(v.id) : onOpen(v.id, index))} aria-label={`${selecting ? 'Select' : 'Open'} ${v.title ?? v.caption ?? 'video'}`}>
        <div className="vcard-thumb">
          <Thumb src={v.thumbnail_url} platform={v.platform} large={shownAsShort(v) ? 'short' : 'long'} eager={index < 6} />
          <div className="vcard-badges"><PlatformBadge platform={v.platform} short={shownAsShort(v)} />{v.source === 'tracked' && <span className="badge badge-neutral">Tracked</span>}</div>
          {o && <span className="badge badge-outlier vcard-outlier"><Flame /> {o}x</span>}
        </div>
        <div className="vcard-body">
          <p className="vcard-title">{videoTitle(v)}</p>
          {who && <p className="faint small ellipsis">{who}</p>}
          {v.source === 'saved' && v.profiles?.display_name && <p className="added-by ellipsis">Added by {v.profiles.display_name} · {timeAgo(v.created_at)}</p>}
          <p className="small tabular vcard-stats" title={statsTitle(v.platform, s)}>
            <strong>{formatCount(s.views)}</strong> views · <strong>{formatCount(s.likes)}</strong> likes{s.comments != null && <> · <strong>{formatCount(s.comments)}</strong> comments</>}
            {eng != null && <span className="faint"> · {percent(eng)} eng.</span>}
          </p>
          {v.video_tags.length > 0 && (
            <div className="row wrap tags">{v.video_tags.slice(0, 4).map((t) => t.tags && <span key={t.tags.id} className={`chip ${t.added_by === 'ai' ? 'chip-ai' : ''}`}>{t.tags.name}</span>)}</div>
          )}
        </div>
      </button>
      <div className="vcard-actions">
        <a className="btn btn-ghost btn-sm btn-icon" href={v.url} target="_blank" rel="noreferrer noopener" title="Watch the original" aria-label="Watch the original"><ExternalLink /></a>
        <button className="btn btn-ghost btn-sm btn-icon" onClick={() => void copy(v.url, 'Link')} title="Copy link" aria-label="Copy link"><Copy /></button>
        {onRefresh && <button className="btn btn-ghost btn-sm btn-icon" onClick={async () => { setBusy(true); await onRefresh(v); setBusy(false); }} disabled={busy} title="Refresh details" aria-label="Refresh details">{busy ? <span className="spinner" /> : <RefreshCw />}</button>}
        {(hook || v.caption || v.title) && (
          <button className="btn btn-ghost btn-sm" onClick={() => void copy(hook ?? v.caption ?? v.title ?? '', hook ? 'Hook' : 'Caption')} title={hook ? 'Copy the hook' : 'Copy the caption'}>{hook ? 'Copy hook' : 'Copy caption'}</button>
        )}
      </div>
    </li>
  );
});
