import { useEffect, useRef, useState } from 'react';
import { X, ExternalLink } from 'lucide-react';
import { sb } from '../lib/client';
import { useLive, must } from '../lib/data';
import { useSession } from '../lib/session';
import { accountLabel, bestStats, formatCount, videoTitle, VIDEO_SELECT, type VideoRow } from '../lib/model';
import { embedUrl } from '../lib/phone';
import { go, isId } from '../lib/router';
import { Empty, Notice, Spinner, Thumb } from '../ui/kit';
import { GraduationCap } from 'lucide-react';

/** Full-screen vertical scroll through a folder (or a tag), hook and notes on top, to study formats like a feed. */
export function StudyPage({ folderId }: { folderId?: string }) {
  const { library } = useSession();
  const lib = library!;
  const [scope, setScope] = useState(folderId ?? '');
  const folders = useLive(async () => must(sb().from('folders').select('id, name').eq('library_id', lib.id).order('name')) as Promise<{ id: string; name: string }[]>, [], lib.id);
  // Escape leaves, unless a folder is being picked
  useEffect(() => {
    const on = (e: KeyboardEvent) => { if (e.key === 'Escape' && !(e.target instanceof HTMLSelectElement)) go('library'); };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, []);
  const videos = useLive(async () => {
    if (scope && !isId(scope)) return [];
    // Only each video's latest few readings (it used to download every view count ever taken for 200 videos)
    let q = sb().from('videos').select(VIDEO_SELECT).eq('library_id', lib.id).eq('source', 'saved').is('archived_at', null).order('created_at', { ascending: false })
      .order('taken_at', { referencedTable: 'video_stats', ascending: false }).limit(3, { referencedTable: 'video_stats' }).limit(200);
    if (scope) q = q.eq('folder_id', scope);
    return must(q) as Promise<VideoRow[]>;
  }, [], lib.id, [scope]);
  return (
    <div className="study">
      <div className="study-bar row">
        <button className="btn btn-ghost btn-icon study-close" onClick={() => go('library')} aria-label="Leave study mode"><X /></button>
        <select className="select select-sm w-auto" value={scope} onChange={(e) => setScope(e.target.value)} aria-label="Folder to study">
          <option value="">All saved videos</option>{folders.data?.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
      </div>
      {videos.error ? <div className="study-empty"><Notice>{videos.error}</Notice></div> : !videos.data && <div className="study-empty"><Spinner label="Loading videos" /></div>}
      {videos.data && !videos.data.length && <div className="study-empty"><Empty icon={<GraduationCap />} title="Nothing to study here">Save a few videos to this folder first.</Empty></div>}
      <div className="study-feed">{videos.data?.map((v) => <StudyItem key={v.id} v={v} />)}</div>
    </div>
  );
}

function StudyItem({ v }: { v: VideoRow }) {
  const ref = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(!!e?.isIntersecting && e.intersectionRatio > 0.6), { threshold: [0, 0.6, 1] });
    io.observe(el); return () => io.disconnect();
  }, []);
  const src = embedUrl(v);
  const hooks = v.video_tags.flatMap((t) => (t.tags && t.tags.kind !== 'custom' ? [t.tags] : []));
  const s = bestStats(v);
  return (
    <section ref={ref} className="study-item" aria-label={videoTitle(v)}>
      <div className="study-media">
        {visible && src ? <iframe src={src} title={v.title ?? 'Video'} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" loading="lazy" />
          : <Thumb src={v.thumbnail_url} platform={v.platform} />}
      </div>
      <div className="study-overlay stack-sm">
        <div className="row wrap">{hooks.map((t) => <span key={t.id} className={`chip ${t.kind === 'hook' ? 'chip-accent' : ''}`}>{t.kind}: {t.name}</span>)}</div>
        <strong>{videoTitle(v)}</strong>
        <span className="small">{v.accounts ? accountLabel({ platform: v.platform, ...v.accounts }) : ''}{s.views != null ? ` · ${formatCount(s.views)} views` : ''}</span>
        {v.notes && <p className="small prewrap study-notes">{v.notes}</p>}
        <a className="btn btn-secondary btn-sm" href={v.url} target="_blank" rel="noreferrer noopener"><ExternalLink /> Open in the app</a>
      </div>
    </section>
  );
}
