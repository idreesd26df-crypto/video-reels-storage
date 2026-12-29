import { PLATFORM_LABELS, type Platform } from '@vl/core';
import { useMemo, useState } from 'react';
import { Flame, Eye, Trophy, Users, Tag as TagIcon } from 'lucide-react';
import { sb } from '../lib/client';
import { useLive, must } from '../lib/data';
import { accountLabel, bestStats, formatCount, LIBRARY_SELECT, outlier, videoTitle, weeklyDigest, type VideoRow } from '../lib/model';
import { useSession } from '../lib/session';
import { go } from '../lib/router';
import { Empty, Notice, Thumb } from '../ui/kit';

/** This week in the library: the biggest outliers and most viewed saves, who saved most, which hooks and formats came up. */
export function DigestPage() {
  const { library } = useSession();
  const lib = library!;
  const [days, setDays] = useState(7);
  const since = useMemo(() => new Date(Date.now() - 90 * 86400_000).toISOString(), []);
  const videos = useLive(async () => must(sb().from('videos').select(LIBRARY_SELECT).eq('library_id', lib.id).eq('source', 'saved').gte('created_at', since).order('created_at', { ascending: false })
    .order('taken_at', { referencedTable: 'video_stats', ascending: false }).limit(5, { referencedTable: 'video_stats' }).limit(2000)) as Promise<VideoRow[]>,
    ['videos', 'alerts', 'video_stats', 'video_tags'], lib.id);
  const d = useMemo(() => (videos.data ? weeklyDigest(videos.data, Date.now(), days) : null), [videos.data, days]);
  const plat = (p: string) => PLATFORM_LABELS[p as Platform] ?? p;

  return (
    <div className="page">
      <header className="page-head">
        <div><h1>{days === 7 ? 'This week' : `Last ${days} days`}</h1><p className="muted">{d ? `${d.saved} saved in ${lib.name}${Object.keys(d.platforms).length ? ` · ${Object.entries(d.platforms).map(([p, n]) => `${n} ${plat(p)}`).join(', ')}` : ''}` : 'Loading…'}</p></div>
        <div className="segmented" role="radiogroup" aria-label="Period">
          {[7, 30, 90].map((n) => <button key={n} role="radio" aria-checked={days === n} onClick={() => setDays(n)}>{n === 7 ? 'Week' : `${n} days`}</button>)}
        </div>
      </header>
      {videos.error && <Notice>{videos.error}</Notice>}
      {d && d.saved === 0 && <Empty icon={<Trophy />} title="Nothing saved in this period" action={<button className="btn btn-primary" onClick={() => go('save')}>Save a video</button>}>Saves from everyone in {lib.name} show up here with the biggest outliers first.</Empty>}
      {d && d.saved > 0 && (
        <div className="digest">
          <section className="card stack-sm">
            <h2 className="row section-title"><Flame /> Biggest outliers</h2>
            {d.topOutliers.length ? <DigestList rows={d.topOutliers} metric={(v) => `${outlier(v)}x usual`} /> : <p className="faint small">No saves above a creator's usual views yet. Outliers show once creators are tracked.</p>}
          </section>
          <section className="card stack-sm">
            <h2 className="row section-title"><Eye /> Most viewed</h2>
            {d.mostViewed.length ? <DigestList rows={d.mostViewed} metric={(v) => `${formatCount(bestStats(v).views)} views`} /> : <p className="faint small">No view counts yet.</p>}
          </section>
          <section className="card stack-sm">
            <h2 className="row section-title"><Users /> Who saved most</h2>
            <ol className="rank">{d.savers.map((s) => <li key={s.name}><span className="grow ellipsis">{s.name}</span><strong className="tabular">{s.count}</strong></li>)}</ol>
          </section>
          <section className="card stack-sm">
            <h2 className="row section-title"><TagIcon /> Hooks and formats that came up</h2>
            {d.tags.length ? <div className="row wrap">{d.tags.map((t) => <span key={t.name} className="chip">{t.name} · {t.count}</span>)}</div> : <p className="faint small">No tags on this period's saves yet.</p>}
          </section>
        </div>
      )}
    </div>
  );
}

function DigestList({ rows, metric }: { rows: VideoRow[]; metric: (v: VideoRow) => string }) {
  return (
    <ol className="digest-list">
      {rows.map((v, i) => (
        <li key={v.id}>
          <button className="link-btn digest-row" onClick={() => go(`video/${v.id}`)}>
            <span className="digest-n tabular">{i + 1}</span>
            <span className="alert-thumb"><Thumb src={v.thumbnail_url} platform={v.platform} /></span>
            <span className="grow stack-xs" style={{ minWidth: 0, textAlign: 'left' }}>
              <span className="ellipsis" style={{ fontWeight: 600, color: 'var(--text)' }}>{videoTitle(v)}</span>
              <span className="faint small ellipsis">{v.accounts ? accountLabel({ platform: v.platform, handle: v.accounts.handle, display_name: v.accounts.display_name }) : ''}{v.profiles?.display_name ? ` · saved by ${v.profiles.display_name}` : ''}</span>
            </span>
            <strong className="small tabular digest-metric">{metric(v)}</strong>
          </button>
        </li>
      ))}
    </ol>
  );
}
