import { useMemo, useState } from 'react';
import { Search, Flame, FolderPlus, Puzzle, GraduationCap } from 'lucide-react';
import { sb } from '../lib/client';
import { useLive, must } from '../lib/data';
import { accountLabel, applyFilters, bestStats, emptyFilters, formatCount, outlier, tagKey, VIDEO_SELECT, type Filters, type VideoRow } from '../lib/model';
import { canEdit, useSession } from '../lib/session';
import { go } from '../lib/router';
import { Empty, Notice, PlatformBadge, Thumb, useToast } from '../ui/kit';
import { VideoDrawer } from './VideoDrawer';

export function LibraryPage({ openVideo }: { openVideo?: string }) {
  const { library } = useSession();
  const lib = library!;
  const toast = useToast();
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const videos = useLive(async () => must(sb().from('videos').select(VIDEO_SELECT).eq('library_id', lib.id).order('created_at', { ascending: false }).limit(2000)) as Promise<VideoRow[]>,
    ['videos', 'video_tags', 'video_stats', 'alerts', 'video_products'], lib.id);
  const folders = useLive(async () => must(sb().from('folders').select('id, name').eq('library_id', lib.id).order('name')) as Promise<{ id: string; name: string }[]>, ['folders'], lib.id);
  const products = useLive(async () => must(sb().from('products').select('id, name').eq('library_id', lib.id).order('name')) as Promise<{ id: string; name: string }[]>, ['products'], lib.id);

  const rows = videos.data;
  const tags = useMemo(() => {
    const m = new Map<string, { kind: string; name: string }>();
    rows?.forEach((r) => r.video_tags.forEach((t) => t.tags && m.set(tagKey(t.tags), t.tags)));
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [rows]);
  const shown = useMemo(() => (rows ? applyFilters(rows, filters) : []), [rows, filters]);
  const set = <K extends keyof Filters>(k: K, v: Filters[K]) => setFilters((f) => ({ ...f, [k]: v }));
  const savedCount = rows?.filter((r) => r.source === 'saved').length ?? 0;
  const active = Object.entries(filters).some(([k, v]) => k !== 'sort' && v !== (emptyFilters as any)[k]);

  async function newFolder() {
    const name = prompt('Folder name')?.trim();
    if (!name) return;
    const { error } = await sb().from('folders').insert({ library_id: lib.id, name: name.slice(0, 60) });
    if (error) toast(error.message, 'error'); else { toast(`Folder "${name}" created`); void folders.reload(); }
  }

  return (
    <div className="page">
      <header className="page-head">
        <div><h1>Library</h1><p className="muted">{rows ? `${savedCount} saved videos in ${lib.name}` : 'Loading…'}</p></div>
      </header>

      <section className="toolbar" aria-label="Filters">
        <div className="input-icon grow" style={{ minWidth: 220 }}>
          <Search aria-hidden />
          <input className="input" type="search" placeholder="Search captions, creators, tags, products" value={filters.search} onChange={(e) => set('search', e.target.value)} aria-label="Search" />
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
        {canEdit(lib) && <button className="btn btn-ghost btn-sm" onClick={newFolder}><FolderPlus /> New folder</button>}
        <span className="grow" />
        <label className="check small"><input type="checkbox" checked={filters.includeTracked} onChange={(e) => set('includeTracked', e.target.checked)} /> Show tracked posts</label>
        <label className="check small"><input type="checkbox" checked={!!filters.showArchived} onChange={(e) => set('showArchived', e.target.checked)} /> Show archived</label>
        <button className="btn btn-ghost btn-sm" onClick={() => go(filters.folder ? `study/${filters.folder}` : 'study')}><GraduationCap /> Study mode</button>
      </div>

      {videos.error && <Notice>{videos.error}</Notice>}
      {!rows ? (
        <ul className="grid" aria-busy="true">{Array.from({ length: 8 }, (_, i) => <li key={i} className="vcard"><div className="skeleton" style={{ aspectRatio: '3/4' }} /><div className="vcard-body stack-sm"><div className="skeleton" style={{ height: 14 }} /><div className="skeleton" style={{ height: 12, width: '60%' }} /></div></li>)}</ul>
      ) : shown.length === 0 ? (
        rows.length === 0 ? (
          <Empty icon={<Puzzle />} title="No saves yet">
            Install the extension, open a YouTube, Shorts, TikTok or Reels video, and press Save. It will show up here for everyone in {lib.name}.
          </Empty>
        ) : (
          <Empty icon={<Search />} title="Nothing matches these filters" action={active ? <button className="btn btn-secondary" onClick={() => setFilters(emptyFilters)}>Clear filters</button> : undefined} />
        )
      ) : (
        <>
          <p className="faint small">{shown.length === rows.length ? `${shown.length} videos` : `${shown.length} of ${rows.length} videos`}</p>
          <ul className="grid">{shown.map((v) => <VideoCard key={v.id} v={v} onOpen={() => go(`video/${v.id}`)} />)}</ul>
        </>
      )}
      {openVideo && <VideoDrawer videoId={openVideo} onClose={() => go('library')} onChanged={() => void videos.reload()} />}
    </div>
  );
}

function VideoCard({ v, onOpen }: { v: VideoRow; onOpen: () => void }) {
  const s = bestStats(v);
  const o = outlier(v);
  const who = v.accounts ? accountLabel({ platform: v.platform, handle: v.accounts.handle, display_name: v.accounts.display_name }) : null;
  return (
    <li className="vcard">
      <button className="vcard-hit" onClick={onOpen} aria-label={`Open ${v.title ?? v.caption ?? 'video'}`}>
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
    </li>
  );
}

