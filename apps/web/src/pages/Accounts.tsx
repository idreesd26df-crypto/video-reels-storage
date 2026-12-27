import { Fragment, useMemo, useState } from 'react';
import { Radar, Plus, ExternalLink, Trash2, AlertTriangle, RefreshCw, BarChart3, ChevronDown } from 'lucide-react';
import { sb } from '../lib/client';
import { useLive, must } from '../lib/data';
import { accountLabel, bestStats, formatCount, outlier, parseAccountUrl, timeAgo, type VideoRow } from '../lib/model';
import { accountInsights, hourRange } from '../lib/insights';
import { timeZone } from '../lib/dates';
import { canEdit, useSession } from '../lib/session';
import { Empty, Notice, PlatformBadge, SkeletonRows, useToast } from '../ui/kit';

interface AccountRow {
  id: string; platform: 'youtube' | 'tiktok' | 'instagram'; handle: string; display_name: string | null; url: string; tracked: boolean; post_limit: number; updated_at: string;
  last_checked_at: string | null; last_error: string | null;
  account_snapshots: { followers: number | null; taken_at: string }[];
  videos: { count: number }[];
}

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
  const list = useLive(async () => must(sb().from('accounts')
    .select('id, platform, handle, display_name, url, tracked, post_limit, updated_at, last_checked_at, last_error, account_snapshots(followers, taken_at), videos(count)')
    .eq('library_id', lib.id).order('tracked', { ascending: false }).order('handle')
    .order('taken_at', { referencedTable: 'account_snapshots', ascending: false }).limit(1, { referencedTable: 'account_snapshots' })) as Promise<AccountRow[]>,
    ['accounts', 'account_snapshots'], lib.id);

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
  /** Asks the server to find the YouTube channel behind an @name, or confirm an Instagram account can be tracked. */
  async function check(id: string) {
    setChecking(id);
    const { data, error } = await sb().functions.invoke('enrich-video', { body: { accountId: id } });
    setChecking(null);
    if (error) toast('Could not check this account right now. It will be checked in the daily run.', 'error');
    else if (data && data.ok === false && data.note) toast(String(data.note).slice(0, 160), 'error');
    void list.reload();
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

  const rows = (list.data ?? []).filter((a) => show === 'all' || a.tracked);
  const trackedCount = list.data?.filter((a) => a.tracked).length ?? 0;

  return (
    <div className="page">
      <header className="page-head">
        <div><h1>Competitors</h1><p className="muted">Creators you saved from, and the ones you track for outliers.</p></div>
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
              'YouTube channels and Instagram Business or Creator accounts are checked once a day through their official free APIs. TikTok profiles update when someone in the library opens that profile with the extension.'}
          </p>
        </form>
      )}

      <div className="row">
        <div className="segmented" role="tablist">
          <button role="tab" aria-selected={show === 'all'} onClick={() => setShow('all')}>All ({list.data?.length ?? 0})</button>
          <button role="tab" aria-selected={show === 'tracked'} onClick={() => setShow('tracked')}>Tracked ({trackedCount})</button>
        </div>
      </div>

      {list.error && <Notice>{list.error}</Notice>}
      {!list.data && !list.error ? <SkeletonRows rows={4} height={52} /> : list.data && rows.length === 0 ? (
        <Empty icon={<Radar />} title={show === 'tracked' ? 'No tracked competitors yet' : 'No creators yet'}>
          {edit ? 'Paste a profile link above, or save a TikTok or Reels video and its creator shows up here.' : 'When an editor tracks a competitor, it shows up here.'}
        </Empty>
      ) : (
        <div className="card table-card">
          <table className="table">
            <thead><tr><th>Creator</th><th className="num">Followers</th><th className="num" title="Saved and tracked videos from this creator">Videos</th><th>Track</th><th>Posts checked</th><th /></tr></thead>
            <tbody>
              {(list.data ? rows : []).map((a) => {
                const snap = a.account_snapshots[0];
                const openInsight = insight === a.id;
                return (
                  <Fragment key={a.id}>
                  <tr>
                    <td>
                      <div className="row"><PlatformBadge platform={a.platform} />
                        <div className="stack-xs" style={{ minWidth: 0 }}>
                          <div className="ellipsis"><strong>{accountLabel(a)}</strong>
                            {a.display_name && a.platform !== 'youtube' && <span className="faint small"> @{a.handle}</span>}</div>
                          {a.tracked && a.last_error && <span className="small danger-text row-xs" title={a.last_error}><AlertTriangle /> <span className="ellipsis">{a.last_error}</span></span>}
                          {a.tracked && !a.last_error && a.last_checked_at && a.platform !== 'tiktok' && <span className="faint small">Checked {timeAgo(a.last_checked_at)}</span>}
                          {a.tracked && !a.last_checked_at && a.platform !== 'tiktok' && <span className="faint small">Waiting for the first check</span>}
                        </div></div>
                    </td>
                    <td className="num tabular">{formatCount(snap?.followers)}{snap && <div className="faint small">{timeAgo(snap.taken_at)}</div>}</td>
                    <td className="num tabular">{a.videos[0]?.count ?? 0}</td>
                    <td><label className="switch"><input type="checkbox" checked={a.tracked} disabled={!edit} onChange={(e) => patch(a.id, { tracked: e.target.checked })} aria-label={`Track ${accountLabel(a)}`} /><span /></label></td>
                    <td>
                      <select className="select select-sm w-auto" value={a.post_limit} disabled={!edit || !a.tracked} onChange={(e) => patch(a.id, { post_limit: Number(e.target.value) })} aria-label="Posts checked">
                        {[10, 20, 30, 50].map((n) => <option key={n} value={n}>Last {n}</option>)}
                      </select>
                    </td>
                    <td className="actions">
                      {edit && a.tracked && a.platform !== 'tiktok' && <button className="btn btn-ghost btn-icon btn-sm" onClick={() => check(a.id)} disabled={checking === a.id} aria-label={`Check ${accountLabel(a)} now`} title="Check now">{checking === a.id ? <span className="spinner" /> : <RefreshCw />}</button>}
                      <a className="btn btn-ghost btn-icon btn-sm" href={a.url} target="_blank" rel="noreferrer noopener" aria-label="Open profile"><ExternalLink /></a>
                      {edit && <button className="btn btn-ghost btn-icon btn-sm" onClick={() => remove(a)} aria-label="Remove"><Trash2 /></button>}
                      <button className="btn btn-ghost btn-sm" onClick={() => setInsight(openInsight ? null : a.id)} aria-expanded={openInsight} disabled={!(a.videos[0]?.count)}
                        title={a.videos[0]?.count ? 'How this creator posts and what works' : 'No posts saved or tracked yet'}><BarChart3 /> Insights <ChevronDown className={openInsight ? 'rot-180' : ''} /></button>
                    </td>
                  </tr>
                  {openInsight && <tr className="insight-row"><td colSpan={6}><Insights accountId={a.id} libraryId={lib.id} /></td></tr>}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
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
