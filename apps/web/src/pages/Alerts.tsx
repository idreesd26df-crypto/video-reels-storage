import { useEffect, useState } from 'react';
import { Bell, Flame, CheckCheck } from 'lucide-react';
import { sb } from '../lib/client';
import { useLive, must } from '../lib/data';
import { bestStats, formatCount, timeAgo, shownAsShort } from '../lib/model';
import { useSession } from '../lib/session';
import { go } from '../lib/router';
import { Empty, Notice, PlatformBadge, SkeletonRows, Thumb, useToast } from '../ui/kit';

interface AlertRow {
  id: string; ratio: number; created_at: string; read_by: string[];
  videos: { id: string; platform: 'youtube' | 'tiktok' | 'instagram'; format: 'long' | 'short'; url: string; title: string | null; caption: string | null; thumbnail_url: string | null;
    accounts: { handle: string; display_name: string | null } | null; video_stats: { views: number | null; likes: number | null; comments: number | null; taken_at: string }[] } | null;
}

export function useUnreadAlerts(libraryId: string | null, userId: string): number {
  const [n, setN] = useState(0);
  const live = useLive(async () => {
    if (!libraryId) return 0;
    const { count, error } = await sb().from('alerts').select('id', { count: 'exact', head: true }).eq('library_id', libraryId).not('read_by', 'cs', `{${userId}}`);
    if (error) throw new Error(error.message);
    return count ?? 0;
  }, ['alerts'], libraryId, [userId]);
  useEffect(() => setN(live.data ?? 0), [live.data]);
  return n;
}

export function AlertsPage() {
  const { library, userId } = useSession();
  const lib = library!;
  const toast = useToast();
  const list = useLive(async () => must(sb().from('alerts')
    .select('id, ratio, created_at, read_by, videos(id, platform, format, url, title, caption, thumbnail_url, accounts(handle, display_name), video_stats(views, likes, comments, taken_at))')
    .eq('library_id', lib.id).order('created_at', { ascending: false }).limit(200)
    .order('taken_at', { referencedTable: 'videos.video_stats', ascending: false }).limit(3, { referencedTable: 'videos.video_stats' })) as Promise<AlertRow[]>, ['alerts'], lib.id);

  const unread = (list.data ?? []).filter((a) => !a.read_by.includes(userId));
  async function markAllRead() {
    const { error } = await sb().rpc('mark_all_alerts_read', { lib: lib.id });
    // Before the v0.6 database update the one-step function isn't there: fall back to one at a time
    if (error && /mark_all_alerts_read|PGRST202|function/i.test(`${error.code} ${error.message}`)) return markRead(unread.map((a) => a.id));
    if (error) toast(error.message, 'error'); else void list.reload();
  }
  async function markRead(ids: string[]) {
    for (const id of ids) {
      const { error } = await sb().rpc('mark_alert_read', { alert: id });
      if (error) { toast(error.message, 'error'); return; }
    }
    void list.reload();
  }

  return (
    <div className="page">
      <header className="page-head">
        <div><h1>Outlier alerts</h1><p className="muted">A post gets an alert when it has at least {lib.outlier_threshold}x the usual views for that creator and format.</p></div>
        {unread.length > 0 && <button className="btn btn-secondary" onClick={() => void markAllRead()}><CheckCheck /> Mark all read</button>}
      </header>
      {list.error && <Notice>{list.error}</Notice>}
      {!list.data && !list.error && <SkeletonRows rows={4} height={72} />}
      {list.data?.length === 0 ? (
        <Empty icon={<Bell />} title="No outliers yet">
          Track a few competitors on the Competitors page. Once a creator has five or more posts of a format, any post far above their usual shows up here.
        </Empty>
      ) : (
        <ul className="alert-list">
          {list.data?.map((a) => {
            const v = a.videos;
            const isNew = !a.read_by.includes(userId);
            const s = v ? bestStats(v) : null;
            return (
              <li key={a.id} className={`alert-item card ${isNew ? 'is-new' : ''}`}>
                <button className="alert-hit" onClick={() => { if (isNew) void markRead([a.id]); if (v) go(`video/${v.id}`); }}>
                  <div className="alert-thumb">{v && <Thumb src={v.thumbnail_url} platform={v.platform} />}</div>
                  <div className="grow stack-xs">
                    <div className="row wrap">
                      <span className="badge badge-outlier"><Flame /> {Number(a.ratio)}x</span>
                      {v && <PlatformBadge platform={v.platform} short={shownAsShort(v)} />}
                      {isNew && <span className="dot-new" aria-label="Unread" />}
                    </div>
                    <p className="vcard-title">{v?.title ?? v?.caption ?? 'Video'}</p>
                    <p className="faint small">{v?.accounts ? (v.accounts.display_name ?? `@${v.accounts.handle}`) + ' · ' : ''}{formatCount(s?.views)} views · {timeAgo(a.created_at)}</p>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
