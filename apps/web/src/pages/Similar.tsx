import { useState } from 'react';
import { ExternalLink, Plus, Radar, Search } from 'lucide-react';
import { formatCount } from '@vl/core';
import { sb } from '../lib/client';
import type { SimilarChannel } from '../lib/similar';
import { Empty, Modal, Notice, SkeletonRows } from '../ui/kit';

/** YouTube channels whose recent videos are about the same thing, and the same search on TikTok and Instagram. */
export function SimilarChannels({ libraryId, words, tracked, onTrack, onClose }: { libraryId: string; words: string; tracked: (c: SimilarChannel) => boolean; onTrack: (c: SimilarChannel) => Promise<void>; onClose: () => void }) {
  const [q, setQ] = useState(words);
  const [list, setList] = useState<SimilarChannel[] | null>(null);
  const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const [sort, setSort] = useState<'match' | 'small' | 'big'>('match');
  const [added, setAdded] = useState<string[]>([]);
  async function find(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError('');
    const { data, error: err } = await sb().functions.invoke('enrich-video', { body: { similar: q, libraryId } });
    setBusy(false);
    if (err || !data?.ok) return setError(data?.note ?? 'Could not search right now. Try again in a moment.');
    setList(data.channels ?? []);
  }
  const subs = (c: SimilarChannel) => c.subscribers ?? (sort === 'small' ? Infinity : -1);
  const rows = [...(list ?? [])].sort((a, b) => (sort === 'match' ? 0 : sort === 'small' ? subs(a) - subs(b) : subs(b) - subs(a)));
  const word = encodeURIComponent(q.trim());
  return (
    <Modal title="Find similar channels" onClose={onClose}>
      <div className="stack">
        <form className="row" onSubmit={find}>
          <input className="input grow" value={q} onChange={(e) => setQ(e.target.value)} maxLength={120} autoFocus aria-label="What the channels are about" placeholder="kitchen gadgets review" />
          <button className="btn btn-primary" disabled={busy || q.trim().length < 2}>{busy ? <span className="spinner" /> : <Search />} Find</button>
        </form>
        <p className="faint small">Finds YouTube channels with videos about this from the last 6 months, through YouTube’s official free search (20 searches a day each).</p>
        {q.trim().length > 1 && <div className="row wrap"><a className="btn btn-secondary btn-sm" href={`https://www.tiktok.com/search/user?q=${word}`} target="_blank" rel="noopener noreferrer"><ExternalLink /> Search on TikTok</a>
          <a className="btn btn-secondary btn-sm" href={`https://www.instagram.com/explore/search/keyword/?q=${word}`} target="_blank" rel="noopener noreferrer"><ExternalLink /> Search on Instagram</a></div>}
        {error && <Notice>{error}</Notice>}
        {busy && <SkeletonRows rows={4} />}
        {!busy && list?.length === 0 && <Empty icon={<Radar />} title="No channels found">Try fewer or simpler words.</Empty>}
        {!busy && rows.length > 0 && (<>
          <div className="row-between"><span className="small muted">{rows.length} channels</span>
            <select className="select select-sm w-auto" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Sort"><option value="match">Best match first</option><option value="small">Fewest subscribers first</option><option value="big">Most subscribers first</option></select></div>
          <ul className="similar-list">
            {rows.map((c) => (
              <li key={c.id}>
                {c.thumb ? <img className="creator-avatar" src={c.thumb} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <span className="creator-avatar" />}
                <div className="grow stack-xs" style={{ minWidth: 0 }}>
                  <a className="ellipsis" href={c.url} target="_blank" rel="noopener noreferrer"><strong>{c.title}</strong></a>
                  <span className="small muted tabular">{[c.subscribers == null ? 'subscribers hidden' : `${formatCount(c.subscribers)} subscribers`, c.videos != null && `${formatCount(c.videos)} videos`, c.views != null && `${formatCount(c.views)} views`, c.country].filter(Boolean).join(' · ')}</span>
                  {c.example && <span className="small faint ellipsis" title={c.example}>{c.matches > 1 ? `${c.matches} matching videos, like ` : ''}{c.example}</span>}
                </div>
                {tracked(c) || added.includes(c.id) ? <span className="badge badge-neutral">Tracked</span>
                  : <button className="btn btn-secondary btn-sm" onClick={async () => { setAdded((l) => [...l, c.id]); try { await onTrack(c); } catch { setAdded((l) => l.filter((x) => x !== c.id)); } }} aria-label={`Track ${c.title}`}><Plus /> Track</button>}
              </li>
            ))}
          </ul>
        </>)}
      </div>
    </Modal>
  );
}
