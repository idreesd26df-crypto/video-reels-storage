import { useMemo, useState } from 'react';
import { Radar, Plus, ExternalLink, Trash2, AlertTriangle, RefreshCw, BarChart3, Search, ChevronDown, ChevronLeft, ChevronRight, Download, Scale, TrendingUp, TrendingDown } from 'lucide-react';
import { downloadable, type JobKind } from '../lib/extension';
import { JobModal } from '../ui/jobs';
import { AddedBy } from '../ui/added-by';
import { searchWords } from '../lib/similar';
import { SimilarChannels } from './Similar';
import { CompareCreators, signed } from './Compare';
import { gain, lateCheck, loadHistory, monthlyRate, type Gain, type Point } from '../lib/growth';
import { whatWorks, type Trait } from '../lib/what-works';
import { GrowthChart } from '../ui/growth-chart';
import { guessNiche, hasNumbers, median, percent, PLATFORM_LABELS, statReason, type Platform, type SortDir } from '@vl/core';
import { creatorCells, engagementOfRow, loadCreators, loadCreatorVideos, loadTopVideos, oldNumbers, postTitle, sortCreatorVideos, sourceLabel, type CreatorRow, type CreatorVideo, type CreatorSort, type TopVideo } from '../lib/creators';
import { sb } from '../lib/client';
import { useLive, must } from '../lib/data';
import { accountLabel, bestStats, formatCount, matchesSearch, outlier, parseAccountUrl, shownAsShort, timeAgo, type VideoRow } from '../lib/model';
import { accountInsights, hourRange } from '../lib/insights';
import { timeZone } from '../lib/dates';
import { canEdit, useSession } from '../lib/session';
import { Empty, Notice, PlatformBadge, SkeletonRows, Thumb, useDialog, useToast } from '../ui/kit';

type AccountRow = CreatorRow;
/** The server can read these through their official free APIs. */
const checkable = (p: Platform) => p === 'youtube' || p === 'instagram';

export function AccountsPage() {
  const { library } = useSession();
  const lib = library!;
  const edit = canEdit(lib, 'competitors');
  const toast = useToast();
  const dialog = useDialog();
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [picked, setShow] = useState<'all' | 'tracked' | 'other' | null>(null);
  const [q, setQ] = useState('');
  const [order, setOrder] = useState<'name' | 'followers' | 'growth' | 'checked'>('name');
  const [comparing, setComparing] = useState<string[] | null>(null);
  const [checking, setChecking] = useState<string[]>([]);
  const [insight, setInsight] = useState<string | null>(null);
  const [similar, setSimilar] = useState<string | null>(null);
  const [job, setJob] = useState<{ kind: JobKind; picked?: string[] } | null>(null);
  const list = useLive(() => loadCreators(lib.id), ['accounts', 'account_snapshots'], lib.id);
  const history = useLive(() => loadHistory(lib.id), ['account_snapshots'], lib.id);
  const top = useLive(() => loadTopVideos(lib.id, 5).catch(() => new Map<string, { top: TopVideo[]; low: TopVideo[] }>()), ['accounts', 'video_stats'], lib.id);

  const parsed = url.trim() ? parseAccountUrl(url) : null;

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!parsed) return;
    setBusy(true);
    const ok = await track(parsed);
    setBusy(false);
    if (ok) setUrl('');
  }
  async function track(parsed: NonNullable<ReturnType<typeof parseAccountUrl>>, name: string | null = null): Promise<boolean> {
    const { data, error } = await sb().from('accounts').upsert({ library_id: lib.id, platform: parsed.platform, handle: parsed.handle, url: parsed.url,
      platform_account_id: parsed.platform_account_id ?? null, tracked: true }, { onConflict: 'library_id,platform,handle' }).select('id').single();
    if (error) { toast(error.message, 'error'); return false; }
    toast(`Tracking ${accountLabel({ platform: parsed.platform, handle: parsed.handle, display_name: name })}`);
    void list.reload();
    if (checkable(parsed.platform)) void check(data!.id);
    return true;
  }
  /** Asks the server to read the channel or account through its official API now (totals, newest videos). */
  async function check(id: string) {
    setChecking((c) => [...c, id]);
    const { data, error } = await sb().functions.invoke('enrich-video', { body: { accountId: id } });
    setChecking((c) => c.filter((x) => x !== id));
    if (error) toast('Could not check this account right now. It will be checked in the daily run.', 'error');
    else if (data && data.ok === false && data.note) toast(String(data.note).slice(0, 160), 'error');
    else if (data?.videos) toast(`Checked: ${data.videos} videos with numbers`);
    void list.reload(); void top.reload();
  }
  async function patch(id: string, values: Partial<Pick<AccountRow, 'tracked' | 'post_limit'>>) {
    const { error } = await sb().from('accounts').update({ ...values, updated_at: new Date().toISOString() }).eq('id', id);
    if (error) return toast(error.message, 'error');
    void list.reload();
    // Tracking a creator reads its numbers now; it used to wait for the next daily run with every number empty
    const on = all.find((a) => a.id === id)?.platform;
    if (values.tracked && on && checkable(on)) void check(id);
  }
  async function remove(a: AccountRow) {
    // Posts tracking collected belong to the creator; without them they stayed behind with no creator and no way to remove them together
    const posts = () => sb().from('videos').select('id', { count: 'exact', head: true }).eq('library_id', lib.id).eq('account_id', a.id).eq('source', 'tracked');
    const { count, error: countError } = await posts();
    if (countError) return toast(countError.message, 'error');
    const text = `Videos you saved from this creator stay in the library.${count ? ` ${count === 1 ? 'The 1 post' : `The ${count} posts`} collected by tracking, with their numbers and any notes on them, will be deleted for good.` : ''}`;
    if (!(await dialog.confirm({ title: `Remove ${accountLabel(a)}?`, text, ok: 'Remove', danger: true }))) return;
    if (count) {
      const gone = await sb().from('videos').delete().eq('library_id', lib.id).eq('account_id', a.id).eq('source', 'tracked');
      if (gone.error) return toast(gone.error.message, 'error');
    }
    const { error } = await sb().from('accounts').delete().eq('id', a.id);
    if (error) toast(error.message, 'error'); else void list.reload();
  }

  const all = list.data?.rows ?? [];
  const trackedCount = all.filter((a) => a.tracked).length;
  // The ones being tracked come first; creators only saved from are one press away
  const show = picked ?? (trackedCount ? 'tracked' : 'all');
  const growth = (a: AccountRow) => gain(history.data?.get(a.id), 'followers', 30);
  const rows = all.filter((a) => (show === 'all' || a.tracked === (show === 'tracked')) && matchesSearch(`${a.handle} ${accountLabel(a)} ${a.bio ?? ''} ${a.category ?? ''}`.toLowerCase(), q))
    .sort((a, b) => order === 'followers' ? (creatorCells(b)[0]!.value ?? -1) - (creatorCells(a)[0]!.value ?? -1)
      : order === 'growth' ? (monthlyRate(growth(b)) ?? -Infinity) - (monthlyRate(growth(a)) ?? -Infinity) || 0
      : order === 'checked' ? (b.stats_checked_at ?? '').localeCompare(a.stats_checked_at ?? '') : 0);
  const late = lateCheck(all);

  return (
    <div className="page">
      <header className="page-head">
        <div><h1>Competitors</h1><p className="muted">Creators you saved from and the ones you track: followers, videos, their top and lowest videos.</p></div>
        <div className="row wrap">
          {edit && all.some((a) => a.tracked && downloadable(a)) && <button className="btn btn-secondary" onClick={() => setJob({ kind: 'refresh', picked: all.filter((a) => a.tracked && downloadable(a)).map((a) => a.url) })} title="Read the tracked TikTok and Instagram profiles again now"><RefreshCw /> Refresh TikTok &amp; Instagram</button>}
          {edit && <button className="btn btn-secondary" onClick={() => setSimilar('')} title="YouTube channels about the same thing"><Search /> Find channels</button>}
          {all.length > 1 && <button className="btn btn-secondary" onClick={() => setComparing(all.filter((a) => a.tracked).slice(0, 2).map((a) => a.id))} title="Two to four creators next to each other"><Scale /> Compare</button>}
          <button className="btn btn-secondary" onClick={() => setJob({ kind: 'creator' })} title="All videos of one or more TikTok and Instagram creators"><Download /> Download creators</button>
        </div>
      </header>
      {job && <JobModal kind={job.kind} picked={job.picked} items={all.map((a) => ({ platform: a.platform, url: a.url, label: accountLabel(a) }))} onClose={() => { setJob(null); void list.reload(); void top.reload(); }} onFinished={() => { void list.reload(); void top.reload(); }} />}

      {comparing && <CompareCreators creators={all} history={history.data ?? new Map()} libraryId={lib.id} start={comparing} onClose={() => setComparing(null)} />}
      {late && <Notice kind="info"><span className="row-between wrap"><span>The daily YouTube check has {late.last ? `not read ${late.count === 1 ? 'one channel' : `${late.count} channels`} since ${timeAgo(late.last)}` : 'not run yet'}, so numbers may be old. Whoever runs this app can see why in Cloudflare, video-library-cron, Observability.</span>
        {edit && <button className="btn btn-secondary btn-sm" disabled={checking.length > 0} onClick={() => void (async () => { for (const a of all.filter((x) => x.tracked && x.platform === 'youtube')) await check(a.id); })()}><RefreshCw /> Check now</button>}</span></Notice>}
      {similar !== null && <SimilarChannels libraryId={lib.id} words={similar} onClose={() => setSimilar(null)}
        tracked={(c) => all.some((a) => a.tracked && a.platform === 'youtube' && (a.platform_account_id === c.id || a.handle === c.id || (!!c.handle && a.handle.toLowerCase().replace(/^@/, '') === c.handle.toLowerCase().slice(1))))}
        onTrack={async (c) => { if (!(await track(parseAccountUrl(c.url)!, c.title))) throw new Error('not added'); }} />}

      {edit && (
        <form className="card stack-sm" onSubmit={add}>
          <label className="label" htmlFor="acc-url">Track a competitor</label>
          <div className="row">
            <input id="acc-url" className="input grow" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Paste a profile link: youtube.com/@name, instagram.com/name or tiktok.com/@name" />
            <button className="btn btn-primary" disabled={!parsed || busy}><Plus /> Track</button>
          </div>
          <p className="hint">
            {url.trim() && !parsed ? 'That link isn’t a creator’s profile. Open their profile and copy its link (a video’s link won’t do here).' :
              'YouTube channels and Instagram Business or Creator accounts are checked once a day through their official free APIs. TikTok has no free API: a tracked profile is read each time you open it with the extension (at most once an hour), or when you press Refresh. Creators from Douyin, Kuaishou, RedNote, Bilibili, Weibo, Facebook, X, Pinterest, Snapchat and Likee are kept without numbers.'}
          </p>
        </form>
      )}

      <div className="row wrap">
        <div className="segmented" role="tablist">
          <button role="tab" aria-selected={show === 'tracked'} onClick={() => setShow('tracked')}>Tracked ({trackedCount})</button>
          <button role="tab" aria-selected={show === 'other'} onClick={() => setShow('other')}>Not tracked ({all.length - trackedCount})</button>
          <button role="tab" aria-selected={show === 'all'} onClick={() => setShow('all')}>All ({all.length})</button>
        </div>
        {all.length > 1 && <>
          <div className="input-icon grow" style={{ minWidth: 180, maxWidth: 320 }}><Search aria-hidden /><input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search creators" aria-label="Search creators" /></div>
          <select className="select w-auto" value={order} onChange={(e) => setOrder(e.target.value as typeof order)} aria-label="Sort creators">
            <option value="name">A to Z</option><option value="followers">Most followers</option><option value="growth">Fastest growing (30 days)</option><option value="checked">Checked last</option>
          </select>
        </>}
        {list.data && !list.data.updated && <span className="small warning-text row-xs"><AlertTriangle /> Followers only: the library needs the 0.9.0 database update for videos, likes and top videos.</span>}
      </div>

      {list.error && <Notice>{list.error}</Notice>}
      {!list.data && !list.error ? <SkeletonRows rows={3} height={180} /> : list.data && rows.length === 0 ? (
        <Empty icon={<Radar />} title={q ? 'No creator matches' : show === 'tracked' ? 'No tracked competitors yet' : show === 'other' ? 'You track everyone here' : 'No creators yet'}>
          {edit ? 'Paste a profile link above, or save a TikTok or Reels video and its creator shows up here.' : 'When an editor tracks a competitor, it shows up here.'}
        </Empty>
      ) : (
        <ul className="creator-grid" aria-label="Creators">
          {rows.map((a) => (
            <CreatorCard key={a.id} a={a} points={history.data?.get(a.id)} edit={edit} checking={checking.includes(a.id)} top={top.data?.get(a.id)} insightOpen={insight === a.id} libraryId={lib.id}
              onCheck={() => check(a.id)} onPatch={(v) => patch(a.id, v)} onRemove={lib.areas ? undefined : () => remove(a)} onJob={(kind) => setJob({ kind, picked: [a.url] })} onSimilar={() => { const t = top.data?.get(a.id); setSimilar(searchWords([...(t?.top ?? []), ...(t?.low ?? [])].map((v) => v.title ?? v.caption), a.bio, a.category) || accountLabel(a).replace(/^@/, '')); }} onInsight={() => setInsight(insight === a.id ? null : a.id)} />
          ))}
        </ul>
      )}
      <p className="faint small">Numbers you see as “—” aren’t known; they are never counted as 0. YouTube numbers come from the YouTube Data API and are refreshed within 30 days.
        Totals added up and engagement are calculated by Video Library.</p>
    </div>
  );
}

/** What the creator is about: the platform's own category, or a guess from their bio and captions (shown as a guess). */
function Niche({ a, captions }: { a: AccountRow; captions: (string | null | undefined)[] }) {
  const guess = a.category ? null : guessNiche(a.bio, captions);
  if (!a.category && !guess) return null;
  return <span className="badge badge-neutral" title={a.category ? 'The category their profile shows' : 'A guess from the words in their bio and captions'}>{a.category ?? `${guess} (guess)`}</span>;
}

/** Bio, niche and link, when known. */
function About({ a, captions, full }: { a: AccountRow; captions: (string | null | undefined)[]; full?: boolean }) {
  const link = a.bio_link && /^https?:\/\//i.test(a.bio_link) ? a.bio_link : null;
  return (
    <div className="creator-about">
      <div className="row-xs wrap"><Niche a={a} captions={captions} />{link && <a className="small ellipsis" href={link} target="_blank" rel="noreferrer noopener nofollow">{link.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '')}</a>}</div>
      {a.bio && <p className={`small muted creator-bio ${full ? 'full' : ''}`} title={full ? undefined : a.bio}>{a.bio}</p>}
    </div>
  );
}

function Avatar({ a }: { a: AccountRow }) {
  const [bad, setBad] = useState(false);
  if (!a.avatar_url || bad) return null;
  return <img className="creator-avatar" src={a.avatar_url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBad(true)} />;
}

/** "+1.2K followers in 7 days", from the readings the library kept. */
function Growth({ g, what }: { g: Gain | null; what: string }) {
  if (!g) return null;
  const Icon = g.gained < 0 ? TrendingDown : TrendingUp;
  return <span className="small row-xs"><Icon aria-hidden className="inline-icon" /> <strong className="tabular">{signed(g.gained)}</strong> <span className="muted">{what} in {g.days} day{g.days === 1 ? '' : 's'}</span></span>;
}

function CreatorCard({ a, points, edit, checking, top, insightOpen, libraryId, onCheck, onPatch, onRemove, onJob, onSimilar, onInsight }: {
  a: AccountRow; points?: Point[]; edit: boolean; checking: boolean; top?: { top: TopVideo[]; low: TopVideo[] }; insightOpen: boolean; libraryId: string;
  onCheck: () => void; onPatch: (v: Partial<Pick<AccountRow, 'tracked' | 'post_limit'>>) => void; onRemove?: () => void; onJob: (kind: JobKind) => void; onSimilar: () => void; onInsight: () => void;
}) {
  const [which, setWhich] = useState<'top' | 'low'>('top');
  const cells = creatorCells(a);
  const hasStats = cells.some((c) => c.value != null);
  // Never answered by Instagram's official API (it needs its own setup): the extension reads the profile's page instead
  const viaPage = a.platform === 'instagram' && a.tracked && !a.last_checked_at && downloadable(a);
  const videos = a.videos[0]?.count ?? 0;
  const checkedAt = a.stats_checked_at ?? a.account_snapshots[0]?.taken_at ?? null;
  const src = sourceLabel(a.stats_source);
  const list = (which === 'top' ? top?.top : top?.low) ?? [];
  return (
    <li className="card creator-card">
      <div className="creator-head">
        <Avatar a={a} />
        <PlatformBadge platform={a.platform} />
        <div className="stack-xs grow" style={{ minWidth: 0 }}>
          <a className="ellipsis creator-name" href={`#/accounts/${a.id}`}><strong>{accountLabel(a)}</strong>
            {a.display_name && a.platform !== 'youtube' && !accountLabel({ ...a, display_name: null }).endsWith(' creator') && <span className="faint small"> @{a.handle}</span>}</a>
          <span className="faint small">
            {a.tracked ? 'Tracked' : 'Not tracked'}{checkedAt ? ` · checked ${timeAgo(checkedAt)}` : a.tracked && a.platform === 'youtube' ? ' · waiting for the first check' : ''}{src ? ` · from ${src}` : ''}
          </span>
          {oldNumbers(a) && <span className="small warning-text">These numbers may have changed since. Press Refresh.</span>}
        </div>
        <a className="btn btn-ghost btn-icon btn-sm" href={a.url} target="_blank" rel="noreferrer noopener" aria-label={`Open ${accountLabel(a)}’s profile`} title="Open profile"><ExternalLink /></a>
        {edit && onRemove && <button className="btn btn-ghost btn-icon btn-sm" onClick={onRemove} aria-label={`Remove ${accountLabel(a)}`} title="Remove"><Trash2 /></button>}
      </div>
      <About a={a} captions={[...(top?.top ?? []), ...(top?.low ?? [])].map((v) => v.title ?? v.caption)} />
      {a.tracked && a.last_error && <span className="small danger-text row-xs" title={a.last_error}><AlertTriangle /> <span className="ellipsis">{a.last_error}</span></span>}
      {hasStats ? (
        <dl className="stats creator-stats">
          {cells.map((c) => (
            <div key={c.label} title={c.why || (c.value != null ? c.value.toLocaleString() : undefined)}>
              <dt>{c.label}</dt><dd className="tabular">{formatCount(c.value)}</dd>{c.why && <span className="faint xsmall">{c.why}</span>}
            </div>
          ))}
        </dl>
      ) : (
        <div className="creator-nostats">
          <span className="small muted grow">{checking ? 'Reading the numbers…' : !hasNumbers(a.platform) ? `${PLATFORM_LABELS[a.platform]} numbers can’t be read here. Open the profile to see them.` : a.platform === 'tiktok' ? 'Open the profile, then press “Send stats to Competitors” in the extension.' : viaPage ? 'No numbers yet. Get stats opens the profile and reads them with the extension.' : a.tracked ? 'No numbers yet.' : 'Track this creator to see their numbers and top videos.'}</span>
          {!checkable(a.platform) ? <a className="btn btn-secondary btn-sm" href={a.url} target="_blank" rel="noreferrer noopener"><ExternalLink /> Open profile</a>
            : edit && <button className="btn btn-primary btn-sm" onClick={viaPage ? () => onJob('refresh') : a.tracked ? onCheck : () => onPatch({ tracked: true })} disabled={checking}>{checking ? <span className="spinner" /> : <RefreshCw />} {a.tracked ? 'Get stats' : 'Track and get stats'}</button>}
        </div>
      )}
      {hasStats && (gain(points, 'followers', 7) || gain(points, 'views', 7)) && <div className="row wrap"><Growth g={gain(points, 'followers', 7)} what={a.platform === 'youtube' ? 'subscribers' : 'followers'} /><Growth g={gain(points, 'views', 7)} what="views" /></div>}
      {(list.length > 0 || videos > 0) && <><div className="row-between">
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
              <a className="ellipsis grow" href={v.url} target="_blank" rel="noreferrer noopener" title={v.title ?? v.caption ?? v.url}>{postTitle(v)}</a>
              <span className="tabular small" title={v.views != null ? `${v.views.toLocaleString()} views` : undefined}><strong>{formatCount(v.views)}</strong></span>
              <span className="tabular small faint" title={v.likes != null ? `${v.likes.toLocaleString()} likes` : statReason(v.platform, 'likes')}>{formatCount(v.likes)} ♥</span>
            </li>
          ))}
        </ol>
      ) : <p className="faint small">No videos with a view count yet.</p>}</>}
      <div className="creator-foot">
        <label className="switch" title={a.tracked ? 'Tracked' : 'Not tracked'}><input type="checkbox" checked={a.tracked} disabled={!edit} onChange={(e) => onPatch({ tracked: e.target.checked })} aria-label={`Track ${accountLabel(a)}`} /><span /></label>
        <select className="select select-sm w-auto" value={a.post_limit} disabled={!edit || !a.tracked} onChange={(e) => onPatch({ post_limit: Number(e.target.value) })} aria-label="Posts checked">
          {[10, 20, 30, 50].map((n) => <option key={n} value={n}>Last {n}</option>)}
        </select>
        <span className="grow" />
        {edit && hasStats && a.tracked && a.platform === 'youtube' && <button className="btn btn-ghost btn-sm" onClick={onCheck} disabled={checking} aria-label={`Check ${accountLabel(a)} now`} title="Read the latest numbers now">{checking ? <span className="spinner" /> : <RefreshCw />} Check now</button>}
        {edit && a.tracked && downloadable(a) && <button className="btn btn-ghost btn-sm" onClick={() => onJob('refresh')} aria-label={`Refresh ${accountLabel(a)} now`} title="Open the profile and read its numbers now"><RefreshCw /> Refresh</button>}
        {downloadable(a) && <button className="btn btn-ghost btn-sm" onClick={() => onJob('creator')} aria-label={`Download ${accountLabel(a)}’s videos`} title="Download all their videos, or the newest ones"><Download /> Download</button>}
        {edit && <button className="btn btn-ghost btn-sm" onClick={onSimilar} aria-label={`Find channels similar to ${accountLabel(a)}`} title="YouTube channels about the same thing"><Search /> Similar</button>}
        {videos > 0 && <button className="btn btn-ghost btn-sm" onClick={onInsight} aria-expanded={insightOpen} title="How this creator posts and what works"><BarChart3 /> Insights <ChevronDown className={insightOpen ? 'rot-180' : ''} /></button>}
        {videos > 0 && <a className="btn btn-secondary btn-sm" href={`#/accounts/${a.id}`}>{videos === 1 ? '1 video' : `All ${videos} videos`} <ChevronRight /></a>}
      </div>
      <AddedBy lib={libraryId} by={a.added_by} at={a.added_at} />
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
  const history = useLive(() => loadHistory(lib.id), ['account_snapshots'], lib.id);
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
          <h1 className="row"><Avatar a={a} /><PlatformBadge platform={a.platform} /> <span className="ellipsis">{accountLabel(a)}</span></h1>
          <p className="muted small">{a.display_name && a.platform !== 'youtube' ? `@${a.handle} · ` : ''}{a.stats_checked_at ? `checked ${timeAgo(a.stats_checked_at)} from ${sourceLabel(a.stats_source)}` : 'no totals yet'}</p>
          <About a={a} captions={(vids.data ?? []).map((v) => v.title ?? v.caption)} full />
        </div>
        <a className="btn btn-secondary" href={a.url} target="_blank" rel="noreferrer noopener"><ExternalLink /> Open profile</a>
      </header>
      <dl className="stats stats-5 creator-stats">
        {cells.map((c) => <div key={c.label} title={c.why || undefined}><dt>{c.label}</dt><dd className="tabular">{formatCount(c.value)}</dd>{c.why && <span className="faint xsmall">{c.why}</span>}</div>)}
        <div title="Videos in this library from this creator (saved and tracked)"><dt>Known videos</dt><dd className="tabular">{vids.data?.length ?? '…'}</dd><span className="faint xsmall">in this library</span></div>
        <div title="The middle view count of the known videos: half have more, half have fewer"><dt>Typical views</dt><dd className="tabular">{formatCount(median((vids.data ?? []).flatMap((v) => (v.views != null ? [v.views] : []))))}</dd><span className="faint xsmall">middle video</span></div>
      </dl>
      <CreatorGrowth a={a} points={history.data?.get(a.id)} />
      <WhatWorks videos={vids.data} />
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
                        <span className="ellipsis">{postTitle(v)}</span>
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

/** Followers (and YouTube views) over time, with what they gained in 7 and 30 days. */
function CreatorGrowth({ a, points }: { a: AccountRow; points?: Point[] }) {
  const line = (k: 'followers' | 'views') => (points ?? []).flatMap((p) => (p[k] != null ? [{ day: p.day, value: p[k]! }] : []));
  const who = a.platform === 'youtube' ? 'subscribers' : 'followers';
  const f = line('followers'), v = line('views');
  return (
    <section className="card stack" aria-label="Growth">
      <h2 className="row section-title"><TrendingUp aria-hidden /> Growth</h2>
      {f.length < 2 && v.length < 2 ? <p className="muted small">{a.tracked ? `Shows once there are readings from two days. ${a.platform === 'tiktok' || a.platform === 'instagram' ? 'Press Refresh on their card now and then.' : 'The daily check adds one each day.'}` : 'Track this creator to see how they grow.'}</p> : <>
        <div className="row wrap">{([7, 30] as const).map((d) => { const x = gain(points, 'followers', d); return x && (d === 7 || x.days > 7) ? <Growth key={d} g={x} what={who} /> : null; })}
          {([7, 30] as const).map((d) => { const x = gain(points, 'views', d); return x && (d === 7 || x.days > 7) ? <Growth key={`v${d}`} g={x} what="views" /> : null; })}</div>
        <div className="growth-pair"><GrowthChart label={a.platform === 'youtube' ? 'Subscribers' : 'Followers'} points={f} /><GrowthChart label="Total views" points={v} /></div>
        {a.platform === 'youtube' && <p className="faint small">YouTube rounds subscriber counts, and its numbers may be kept for 30 days only.</p>}
      </>}
    </section>
  );
}

/** What their better videos have in common, next to the rest. */
function WhatWorks({ videos }: { videos: CreatorVideo[] | null }) {
  const w = useMemo(() => (videos ? whatWorks(videos, { timeZone: timeZone() }) : null), [videos]);
  if (!videos) return null;
  const list = (title: string, l: Trait[]) => l.length > 0 && <div className="stack-sm"><strong className="small">{title}</strong><ul className="traits">{l.map((t) => (
    <li key={t.group + t.label}><span className="grow">{t.label}</span><strong className="tabular">{t.times.toFixed(1)}x</strong><span className="faint small tabular">{formatCount(t.median)} against {formatCount(t.rest)} · {t.videos} videos</span></li>))}</ul></div>;
  return (
    <section className="card stack" aria-label="What works for them">
      <h2 className="row section-title"><BarChart3 aria-hidden /> What works for them</h2>
      {!w ? <p className="muted small">Needs at least 10 videos with views that have been up for 3 days or more.</p>
        : !w.better.length && !w.worse.length ? <p className="muted small">Nothing stands out in their {w.videos} {w.format === 'short' ? 'short' : 'long'} videos: openings, length and posting time all do about the same.</p>
        : <><div className="growth-pair">{list('Gets more views', w.better)}{list('Gets fewer views', w.worse)}</div>
          <p className="faint small">Middle views of the videos with it against those without, from {w.videos} {w.format === 'short' ? 'short' : 'long'} videos of the last year. A sign of what to try, not proof of why.</p></>}
    </section>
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
        <div title="From the posts this library knows. TikTok and Instagram: the ones loaded when the profile was last read."><dt>Posts a day</dt><dd className="tabular">{i.perDay === 0 ? '<0.1' : i.perDay ?? '—'}</dd><span className="faint small">{i.perWeek != null ? `${i.perWeek} a week · ` : ''}{i.posts} in 90 days</span></div>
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
