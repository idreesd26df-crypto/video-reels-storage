import { useMemo, useState } from 'react';
import { formatCount, accountLabel, type VideoRow } from '../lib/model';
import { creatorCells, engagementOfRow, loadCreatorVideos, postTitle, type CreatorRow } from '../lib/creators';
import { gain, type History } from '../lib/growth';
import { accountInsights, hourRange } from '../lib/insights';
import { whatWorks } from '../lib/what-works';
import { timeZone } from '../lib/dates';
import { useLive } from '../lib/data';
import { median, percent } from '@vl/core';
import { Modal, Notice, PlatformBadge, SkeletonRows } from '../ui/kit';

const MAX = 4;
export const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${formatCount(Math.abs(n))}`;

/** Two to four creators next to each other. */
export function CompareCreators({ creators, history, libraryId, start, onClose }: { creators: CreatorRow[]; history: History; libraryId: string; start: string[]; onClose: () => void }) {
  const [ids, setIds] = useState<string[]>(start.slice(0, MAX));
  const chosen = ids.flatMap((id) => creators.find((c) => c.id === id) ?? []);
  const vids = useLive(async () => new Map(await Promise.all(ids.map(async (id) => [id, await loadCreatorVideos(id)] as const))), [], libraryId, [ids.join()]);
  const tz = timeZone();
  const facts = useMemo(() => new Map(chosen.map((a) => {
    const list = vids.data?.get(a.id);
    if (!list) return [a.id, null] as const;
    const i = accountInsights(list.map((v) => ({ published_at: v.published_at, views: v.views, format: v.format as VideoRow['format'] })), { timeZone: tz });
    const top = [...list].filter((v) => v.views != null).sort((x, y) => y.views! - x.views!)[0];
    return [a.id, { i, top, eng: median(list.flatMap((v) => { const e = engagementOfRow(v); return e == null ? [] : [e]; })), works: whatWorks(list, { timeZone: tz }), known: list.length }] as const;
  })), [vids.data, ids.join(), creators]);
  const g = (a: CreatorRow, k: 'followers' | 'views', d: number) => { const r = gain(history.get(a.id), k, d); return r ? <>{signed(r.gained)}{r.days !== d && <span className="faint small"> in {r.days} day{r.days === 1 ? '' : 's'}</span>}</> : '—'; };
  const f = (a: CreatorRow) => facts.get(a.id);
  const rows: { label: string; cell: (a: CreatorRow) => React.ReactNode }[] = [
    { label: 'Followers', cell: (a) => formatCount(creatorCells(a)[0]!.value) },
    { label: 'Followers gained, 7 days', cell: (a) => g(a, 'followers', 7) },
    { label: 'Followers gained, 30 days', cell: (a) => g(a, 'followers', 30) },
    { label: 'Views gained, 7 days', cell: (a) => (a.platform === 'youtube' ? g(a, 'views', 7) : '—') },
    { label: 'Videos in all', cell: (a) => formatCount(creatorCells(a)[1]!.value) },
    { label: 'Posts a week', cell: (a) => f(a)?.i.perWeek ?? '—' },
    { label: 'Usual views (middle video, 90 days)', cell: (a) => formatCount(f(a)?.i.medianViews ?? null) },
    { label: 'Usual views for each follower', cell: (a) => { const m = f(a)?.i.medianViews, n = creatorCells(a)[0]!.value; return m != null && n ? `${(m / n).toFixed(m / n < 0.1 ? 3 : 2)}` : '—'; } },
    { label: 'Usual engagement', cell: (a) => percent(f(a)?.eng ?? null) },
    { label: 'Best time to post', cell: (a) => { const i = f(a)?.i; return i?.bestDay || i?.bestTime ? [i.bestDay?.day, i.bestTime && hourRange(i.bestTime.from, i.bestTime.to)].filter(Boolean).join(' · ') : '—'; } },
    { label: 'What works', cell: (a) => { const w = f(a)?.works; return w?.better.length ? w.better.slice(0, 3).map((t) => <div key={t.label}>{t.label} <span className="faint small">{t.times.toFixed(1)}x</span></div>) : '—'; } },
    { label: 'Top video', cell: (a) => { const t = f(a)?.top; return t ? <a href={t.url} target="_blank" rel="noreferrer noopener" title={postTitle(t)}>{postTitle(t).slice(0, 60)} <span className="faint small">{formatCount(t.views)}</span></a> : '—'; } },
  ];
  return (
    <Modal title="Compare creators" onClose={onClose} wide>
      <div className="stack">
        <div className="row wrap" role="group" aria-label={`Pick 2 to ${MAX} creators`}>
          {creators.map((c) => <button key={c.id} type="button" className="chip chip-toggle" aria-pressed={ids.includes(c.id)} disabled={!ids.includes(c.id) && ids.length >= MAX}
            onClick={() => setIds((s) => (s.includes(c.id) ? s.filter((x) => x !== c.id) : [...s, c.id]))}>{accountLabel(c)}</button>)}
        </div>
        {vids.error && <Notice>{vids.error}</Notice>}
        {chosen.length < 2 ? <p className="muted">Pick at least two creators.</p> : (
          <div className="table-scroll"><table className="table compare-table">
            <thead><tr><th scope="col" aria-label="What" />{chosen.map((a) => <th key={a.id} scope="col"><span className="row-xs"><PlatformBadge platform={a.platform} /> {accountLabel(a)}</span></th>)}</tr></thead>
            <tbody>{rows.map((r) => <tr key={r.label}><th scope="row">{r.label}</th>{chosen.map((a) => <td key={a.id} className="tabular">{r.cell(a)}</td>)}</tr>)}</tbody>
          </table></div>
        )}
        {chosen.length >= 2 && !vids.data && !vids.error && <SkeletonRows rows={2} height={32} />}
        <p className="faint small">“—” means not known, never 0. Usual views, posts a week and what works come from the videos this library knows. Best time is in your time ({tz}).</p>
      </div>
    </Modal>
  );
}
