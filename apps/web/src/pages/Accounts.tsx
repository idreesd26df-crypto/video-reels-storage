import { useMemo, useState } from 'react';
import { Radar, Plus, ExternalLink, Trash2, AlertTriangle, RefreshCw, BarChart3, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { percent, statReason, type SortDir } from '@vl/core';
import { creatorCells, engagementOfRow, loadCreators, loadCreatorVideos, loadTopVideos, sortCreatorVideos, sourceLabel, type CreatorRow, type CreatorSort, type TopVideo } from '../lib/creators';
import { sb } from '../lib/client';
import { useLive, must } from '../lib/data';
import { accountLabel, bestStats, formatCount, outlier, parseAccountUrl, shownAsShort, timeAgo, type VideoRow } from '../lib/model';
import { accountInsights, hourRange } from '../lib/insights';
import { timeZone } from '../lib/dates';
import { canEdit, useSession } from '../lib/session';
import { Empty, Notice, PlatformBadge, SkeletonRows, Thumb, useToast } from '../ui/kit';

type AccountRow = CreatorRow;

export function AccountsPage() {
  const { library } = useSession();
  const lib = library!;
  const edit = canEdit(lib);
  const toast = useToast();
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState<'all' | 'tracked'>('all');
  const [checking, setChecking] = useState<string | null>(null);
  const [insight, setInsight] = useState<string | null>(null);
  const list = useLive(() => loadCreators(lib.id), ['accounts', 'account_snapshots'], lib.id);
  const top = useLive(() => loadTopVideos(lib.id, 5).catch(() => new Map<string, { top: TopVideo[]; low: TopVideo[] }>()), ['accounts', 'video_stats'], lib.id);

  const parsed = url.trim() ? parseAccountUrl(url) : null;

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!parsed) return;
    setBusy(true);
    const { data, error } = await sb().from('accounts').upsert({ library_id: lib.id, platform: parsed.platform, handle: parsed.handle, url: parsed.url,
      platform_account_id: parsed.platform_account_id ?? null, tracked: true }, { onConflict: 'library_id,platform,handle' }).select('id').single();
    setBusy(false);
    if (error) { toast(error.message, 'error'); return; }
    setUrl('');
    toast(`Tracking ${accountLabel({ platform: parsed.platform, handle: parsed.handle, display_name: null })}`);
    void list.reload();
    if (parsed.platform !== 'tiktok') void check(data!.id);
  }
  /** Asks the server to read the channel or account through its official API now (totals, newest videos). */
  async function check(id: string) {
    setChecking(id);
    const { data, error } = await sb().functions.invoke('enrich-video', { body: { accountId: id } });
    setChecking(null);
    if (error) toast('Could not check this account right now. It will be checked in the daily run.', 'error');
    else if (data && data.ok === false && data.note) toast(String(data.note).slice(0, 160), 'error');
    else if (data?.videos) toast(`Checked: ${data.videos} videos with numbers`);
    void list.reload(); void top.reload();
  }
  async function patch(id: string, values: Partial<Pick<AccountRow, 'tracked' | 'post_limit'>>) {
    const { error } = await sb().from('accounts').update({ ...values, updated_at: new Date().toISOString() }).eq('id', id);
    if (error) toast(error.message, 'error'); else void list.reload();
  }
  async function remove(a: AccountRow) {
    if (!confirm(`Remove ${accountLabel(a)}? Saved videos stay in the library.`)) return;
    const { error } = await sb().from('accounts').delete().eq('id', a.id);
    if (error) toast(error.message, 'error'); else void list.reload();
  }

  const all = list.data?.rows ?? [];
  const rows = all.filter((a) => show === 'all' || a.tracked);
  const trackedCount = all.filter((a) => a.tracked).length;

  return (
    <div className="page">
      <header className="page-head">
        <div><h1>Competitors</h1><p className="muted">Creators you saved from and the ones you track: followers, videos, their top and lowest videos.</p></div>
      </header>

      {edit && (
        <form className="card stack-sm" onSubmit={add}>
          <label className="label" htmlFor="acc-url">Track a competitor</label>
          <div className="row">
            <input id="acc-url" className="input grow" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Paste a profile link: youtube.com/@name, instagram.com/name or tiktok.com/@name" />
            <button className="btn btn-primary" disabled={!parsed || busy}><Plus /> Track</button>
          </div>
          <p className="hint">
            {url.trim() && !parsed ? 'That link isn’t a TikTok profile, an Instagram profile, or a YouTube channel link (@name, /channel/ or /user/).' :
              'YouTube channels and Instagram Business or Creator accounts are checked once a day through their official free APIs. TikTok has no free API for other creators: open their profile with the extension and press Send stats to Competitors.'}
          </p>
        </form>
      )}

      <div className="row wrap">
        <div className="segmented" role="tablist">
          <button role="tab" aria-selected={show === 'all'} onClick={() => setShow('all')}>All ({all.length})</button>
          <button role="tab" aria-selected={show === 'tracked'} onClick={() => setShow('tracked')}>Tracked ({trackedCount})</button>
        </div>
        {list.data && !list.data.updated && <span className="small warning-text row-xs"><AlertTriangle /> Followers only: the library needs the 0.9.0 database update for videos, likes and top videos.</span>}
      </div>

      {list.error && <Notice>{list.error}</Notice>}
      {!list.data && !list.error ? <SkeletonRows rows={3} height={180} /> : list.data && rows.length === 0 ? (
        <Empty icon={<Radar />} title={show === 'tracked' ? 'No tracked competitors yet' : 'No creators yet'}>
          {edit ? 'Paste a profile link above, or save a TikTok or Reels video and its creator shows up here.' : 'When an editor tracks a competitor, it shows up here.'}
        </Empty>
      ) : (
        <ul className="creator-grid" aria-label="Creators">
          {rows.map((a) => (
            <CreatorCard key={a.id} a={a} edit={edit} checking={checking === a.id} top={top.data?.get(a.id)} insightOpen={insight === a.id} libraryId={lib.id}
              onCheck={() => check(a.id)} onPatch={(v) => patch(a.id, v)} onRemove={() => remove(a)} onInsight={() => setInsight(insight === a.id ? null : a.id)} />
          ))}
        </ul>
      )}
      <p className="faint small">Numbers you see as “—” aren’t known; they are never counted as 0. YouTube numbers come from the YouTube Data API and are refreshed within 30 days.
        Totals added up and engagement are calculated by Video Library.</p>
    </div>
  );
}

function CreatorCard({ a, edit, checking, top, insightOpen, libraryId, onCheck, onPatch, onRemove, onInsight }: {
  a: AccountRow; edit: boolean; checking: boolean; top?: { top: TopVideo[]; low: TopVideo[] }; insightOpen: boolean; libraryId: string;
  onCheck: () => void; onPatch: (v: Partial<Pick<AccountRow, 'tracked' | 'post_limit'>>) => void; onRemove: () => void; onInsight: () => void;
}) {
  const [which, setWhich] = useState<'top' | 'low'>('top');
  const cells = creatorCells(a);
  const videos = a.videos[0]?.count ?? 0;
  const checkedAt = a.stats_checked_at ?? a.account_snapshots[0]?.taken_at ?? null;
  const src = sourceLabel(a.stats_source);
  const list = (which === 'top' ? top?.top : top?.low) ?? [];
  return (
    <li className="card creator-card">
      <div className="creator-head">
        <PlatformBadge platform={a.platform} />
        <div className="stack-xs grow" style={{ minWidth: 0 }}>
          <a className="ellipsis creator-name" href={`#/accounts/${a.id}`}><strong>{accountLabel(a)}</strong>
            {a.display_name && a.platform !== 'youtube' && <span className="faint small"> @{a.handle}</span>}</a>
          <span className="faint small">
            {a.tracked ? 'Tracked' : 'Not tracked'}{checkedAt ? ` · checked ${timeAgo(checkedAt)}` : a.tracked && a.platform !== 'tiktok' ? ' · waiting for the first check' : ''}{src ? ` · from ${src}` : ''}
          </span>
        </div>
        <a className="btn btn-ghost btn-icon btn-sm" href={a.url} target="_blank" rel="noreferrer noopener" aria-label={`Open ${accountLabel(a)}’s profile`} title="Open profile"><ExternalLink /></a>
      </div>
      {a.tracked && a.last_error && <span className="small danger-text row-xs" title={a.last_error}><AlertTriangle /> <span className="ellipsis">{a.last_error}</span></span>}
      <dl className="stats creator-stats">
        {cells.map((c) => (
          <div key={c.label} title={c.why || (c.value != null ? c.value.toLocaleString() : undefined)}>
            <dt>{c.label}</dt><dd className="tabular">{formatCount(c.value)}</dd>{c.why && <span className="faint xsmall">{c.why}</span>}
          </div>
        ))}
      </dl>
      <div className="row-between">
        <strong className="small">{which === 'top' ? 'Top videos' : 'Lowest videos'} <span className="faint">by views</span></strong>
        <div className="segmented segmented-sm" role="tablist" aria-label="Top or lowest videos">
          <button role="tab" aria-selected={which === 'top'} onClick={() => setWhich('top')}>Top 5</button>
          <button role="tab" aria-selected={which === 'low'} onClick={() => setWhich('low')}>Lowest 5</button>
        </div>
      </div>
      {list.length ? (
        <ol className="top-list">
          {list.map((v, i) => (
            <li key={v.id}>
              <span className="faint tabular rank">{i + 1}</span>
              <a className="ellipsis grow" href={v.url} target="_blank" rel="noreferrer noopener" title={v.title ?? v.caption ?? v.url}>{v.title ?? v.caption ?? 'Untitled video'}</a>
              <span className="tabular small" title={v.views != null ? `${v.views.toLocaleString()} views` : undefined}><strong>{formatCount(v.views)}</strong></span>
              <span className="tabular small faint" title={v.likes != null ? `${v.likes.toLocaleString()} likes` : statReason(v.platform, 'likes')}>{formatCount(v.likes)} ♥</span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="faint small">{videos ? 'No videos with a view count yet.' : 'No videos known yet.'}{' '}
          {a.platform === 'tiktok' ? 'Open the profile with the extension and press Send stats to Competitors.' : a.tracked ? 'They come with the next check.' : 'Track this creator to check them daily.'}</p>
      )}
      <div className="creator-foot">
        <label className="switch" title={a.tracked ? 'Tracked' : 'Not tracked'}><input type="checkbox" checked={a.tracked} disabled={!edit} onChange={(e) => onPatch({ tracked: e.target.checked })} aria-label={`Track ${accountLabel(a)}`} /><span /></label>
        <select className="select select-sm w-auto" value={a.post_limit} disabled={!edit || !a.tracked} onChange={(e) => onPatch({ post_limit: Number(e.target.value) })} aria-label="Posts checked">
          {[10, 20, 30, 50].map((n) => <option key={n} value={n}>Last {n}</option>)}
        </select>
        <span className="grow" />
        {edit && a.tracked && a.platform !== 'tiktok' && <button className="btn btn-ghost btn-icon btn-sm" onClick={onCheck} disabled={checking} aria-label={`Check ${accountLabel(a)} now`} title="Check now">{checking ? <span className="spinner" /> : <RefreshCw />}</button>}
        <button className="btn btn-ghost btn-sm" onClick={onInsight} aria-expanded={insightOpen} disabled={!videos} title={videos ? 'How this creator posts and what works' : 'No posts saved or tracked yet'}><BarChart3 /> Insights <ChevronDown className={insightOpen ? 'rot-180' : ''} /></button>
        <a className="btn btn-secondary btn-sm" href={`#/accounts/${a.id}`}>{videos === 1 ? '1 video' : videos ? `All ${videos} videos` : 'Videos'} <ChevronRight /></a>
        {edit && <button className="btn btn-ghost btn-icon btn-sm" onClick={onRemove} aria-label="Remove"><Trash2 /></button>}
      </div>
      {insightOpen && <Insights accountId={a.id} libraryId={libraryId} />}
    </li>
  );
}

/** One creator's page: totals and every known video, sortable by views, likes, comments, engagement or date, either way. */
export function CreatorPage({ id }: { id: string }) {
  const { library } = useSession();
  const lib = library!;
  const creators = useLive(() => loadCreators(lib.id), ['accounts'], lib.id);
  const vids = useLive(() => loadCreatorVideos(id), ['video_stats'], lib.id, [id]);
  const [key, setKey] = useState<CreatorSort>('views');
  const [dir, setDir] = useState<SortDir>('desc');
  const [format, setFormat] = useState<'' | 'short' | 'long'>('');
  const a = creators.data?.rows.find((r) => r.id === id);
  const sorted = useMemo(() => sortCreatorVideos((vids.data ?? []).filter((v) => !format || (shownAsShort(v) ? 'short' : 'long') === format), key, dir), [vids.data, key, dir, format]);
  if (creators.error) return <div className="page"><Notice>{creators.error}</Notice></div>;
  if (!creators.data) return <div className="page"><SkeletonRows rows={4} height={60} /></div>;
  if (!a) return <div className="page"><Empty icon={<Radar />} title="This creator isn’t in this library" action={<a className="btn btn-secondary" href="#/accounts">Back to Competitors</a>} /></div>;
  const cells = creatorCells(a);
  const unknown = sorted.filter((v) => (key === 'engagement' ? engagementOfRow(v) : key === 'date' ? v.published_at : v[key]) == null).length;
  const cols: { k: CreatorSort; label: string; show: boolean }[] = [
    { k: 'views', label: 'Views', show: true }, { k: 'likes', label: 'Likes', show: true }, { k: 'comments', label: 'Comments', show: true },
    { k: 'shares', label: 'Shares', show: a.platform === 'tiktok' }, { k: 'saves', label: 'Saves', show: a.platform === 'tiktok' },
    { k: 'engagement', label: 'Eng. %', show: true }, { k: 'date', label: 'Uploaded', show: true },
  ];
  const sortBy = (k: CreatorSort) => { if (k === key) setDir(dir === 'desc' ? 'asc' : 'desc'); else { setKey(k); setDir('desc'); } };
  return (
    <div className="page">
      <header className="page-head">
        <div className="stack-xs" style={{ minWidth: 0 }}>
          <a className="small" href="#/accounts"><ChevronLeft /> Competitors</a>
          <h1 className="row"><PlatformBadge platform={a.platform} /> <span className="ellipsis">{accountLabel(a)}</span></h1>
          <p className="muted small">{a.display_name && a.platform !== 'youtube' ? `@${a.handle} · ` : ''}{a.stats_checked_at ? `checked ${timeAgo(a.stats_checked_at)} from ${sourceLabel(a.stats_source)}` : 'no totals yet'}</p>
        </div>
        <a className="btn btn-secondary" href={a.url} target="_blank" rel="noreferrer noopener"><ExternalLink /> Open profile</a>
      </header>
      <dl className="stats stats-4 creator-stats">
        {cells.map((c) => <div key={c.label} title={c.why || undefined}><dt>{c.label}</dt><dd className="tabular">{formatCount(c.value)}</dd>{c.why && <span className="faint xsmall">{c.why}</span>}</div>)}
        <div title="Videos in this library from this creator (saved and tracked)"><dt>Known videos</dt><dd className="tabular">{vids.data?.length ?? '…'}</dd><span className="faint xsmall">in this library</span></div>
      </dl>
      <section className="toolbar" aria-label="Sort">
        <select className="select w-auto" value={key} onChange={(e) => setKey(e.target.value as CreatorSort)} aria-label="Sort by">
          {cols.filter((c) => c.show).map((c) => <option key={c.k} value={c.k}>{c.label}</option>)}
        </select>
        <div className="segmented" role="tablist" aria-label="Order">
          <button role="tab" aria-selected={dir === 'desc'} onClick={() => setDir('desc')}>{key === 'date' ? 'Newest first' : 'Most first'}</button>
          <button role="tab" aria-selected={dir === 'asc'} onClick={() => setDir('asc')}>{key === 'date' ? 'Oldest first' : 'Fewest first'}</button>
        </div>
        {a.platform === 'youtube' && (
          <select className="select w-auto" value={format} onChange={(e) => setFormat(e.target.value as '' | 'short' | 'long')} aria-label="Format">
            <option value="">Shorts and long</option><option value="short">Shorts</option><option value="long">Long videos</option>
          </select>
        )}
        <span className="faint small">{sorted.length} videos{unknown ? ` · ${unknown} without this number, listed last` : ''}</span>
      </section>
      {vids.error && <Notice>{vids.error}</Notice>}
      {!vids.data && !vids.error ? <SkeletonRows rows={6} height={52} /> : sorted.length === 0 ? (
        <Empty icon={<Radar />} title="No videos known yet">{a.platform === 'tiktok' ? 'Open the profile with the extension and press Send stats to Competitors.' : 'They come with the next check through the official API.'}</Empty>
      ) : (
        <div className="card table-card">
          <table className="table creator-table">
            <thead><tr><th className="num">#</th><th>Video</th>
              {cols.filter((c) => c.show).map((c) => (
                <th key={c.k} className="num" aria-sort={c.k === key ? (dir === 'desc' ? 'descending' : 'ascending') : undefined}>
                  <button className="th-sort" onClick={() => sortBy(c.k)}>{c.label}{c.k === key ? (dir === 'desc' ? ' ↓' : ' ↑') : ''}</button>
                </th>
              ))}</tr></thead>
            <tbody>
              {sorted.slice(0, 1000).map((v, i) => {
                const eng = engagementOfRow(v);
                const num = (n: number | null, what: 'views' | 'likes' | 'comments' | 'shares' | 'saves') =>
                  <td className={`num tabular ${n == null ? 'faint' : ''}`} title={n == null ? statReason(a.platform, what) : n.toLocaleString()}>{formatCount(n)}</td>;
                return (
                  <tr key={v.id}>
                    <td className="num faint tabular">{i + 1}</td>
                    <td className="creator-video">
                      <a href={v.url} target="_blank" rel="noreferrer noopener" className="row" title={v.title ?? v.caption ?? v.url}>
                        <span className="mini-thumb"><Thumb src={v.thumbnail_url} platform={v.platform} /></span>
                        <span className="ellipsis">{v.title ?? v.caption ?? 'Untitled video'}</span>
                      </a>
                      {v.source === 'saved' && <span className="badge badge-neutral">Saved</span>}
                    </td>
                    {num(v.views, 'views')}{num(v.likes, 'likes')}{num(v.comments, 'comments')}
                    {a.platform === 'tiktok' && num(v.shares, 'shares')}{a.platform === 'tiktok' && num(v.saves, 'saves')}
                    <td className={`num tabular ${eng == null ? 'faint' : ''}`} title={eng == null ? 'Needs views and likes' : 'Calculated by Video Library'}>{percent(eng)}</td>
                    <td className="num small">{v.published_at ? new Date(v.published_at).toLocaleDateString() : <span className="faint">—</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="faint small">Engagement = (likes + comments + shares + saves) ÷ views, calculated by Video Library.{a.platform === 'youtube' ? ' View, like and comment counts from the YouTube Data API (YouTube rounds subscriber counts).' : a.platform === 'instagram' ? ' Instagram gives views for Reels only.' : ' TikTok numbers are as the profile page showed them when last sent from the extension.'}</p>
    </div>
  );
}

type PostRow = Pick<VideoRow, 'id' | 'format' | 'published_at' | 'created_at' | 'video_stats' | 'alerts' | 'video_tags'>;

/** Posting frequency, middle views, outlier hit rate, best weekday and time (in your time zone) and formats for one creator. */
function Insights({ accountId, libraryId }: { accountId: string; libraryId: string }) {
  const posts = useLive(async () => must(sb().from('videos').select('id, format, published_at, created_at, alerts(ratio), video_tags(tags(kind, name)), video_stats(views, likes, comments, taken_at)')
    .eq('account_id', accountId).order('published_at', { ascending: false, nullsFirst: false }).limit(200)
    .order('taken_at', { referencedTable: 'video_stats', ascending: false }).limit(3, { referencedTable: 'video_stats' })) as Promise<PostRow[]>, [], libraryId, [accountId]);
  const tz = timeZone();
  const i = useMemo(() => posts.data ? accountInsights(posts.data.map((p) => ({
    published_at: p.published_at, views: bestStats(p).views, format: p.format, alert: outlier(p) != null,
    tags: p.video_tags.flatMap((t) => (t.tags && t.tags.kind !== 'custom' ? [t.tags.name] : [])),
  })), { timeZone: tz }) : null, [posts.data, tz]);
  if (posts.error) return <Notice>{posts.error}</Notice>;
  if (!i) return <SkeletonRows rows={2} height={48} />;
  if (!i.posts) return <p className="faint small">No posts from the last 90 days yet. Track this creator or save more of their videos.</p>;
  const pct = (n: number | null) => (n == null ? '—' : `${Math.round(n * 100)}%`);
  return (
    <div className="insights">
      <dl className="stats stats-4">
        <div><dt>Posts a week</dt><dd className="tabular">{i.perWeek ?? '—'}</dd><span className="faint small">{i.posts} in 90 days</span></div>
        <div><dt>Usual views</dt><dd className="tabular">{formatCount(i.medianViews)}</dd><span className="faint small">middle value</span></div>
        <div><dt>Outlier rate</dt><dd className="tabular">{pct(i.outlierRate)}</dd><span className="faint small">posts with an alert</span></div>
        <div><dt>Best slot</dt><dd className="small">{i.bestDay ? i.bestDay.day : '—'}{i.bestTime ? ` · ${hourRange(i.bestTime.from, i.bestTime.to)}` : ''}</dd><span className="faint small">your time ({tz})</span></div>
      </dl>
      <div className="row wrap small">
        {i.formats.map((f) => <span key={f.format} className="chip">{f.format === 'short' ? 'Shorts/Reels/TikToks' : 'Long videos'}: {f.posts} · {formatCount(f.median)} usual</span>)}
        {i.topTags.map((t) => <span key={t.name} className="chip chip-accent">{t.name} × {t.posts}</span>)}
      </div>
      {(!i.bestDay || !i.bestTime) && <p className="faint small">Best day and time show once there are at least two posts with views in the same slot.</p>}
    </div>
  );
}
