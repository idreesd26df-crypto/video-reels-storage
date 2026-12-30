import { useEffect, useRef, useState } from 'react';
import { Search, Inbox, Radar, Check, ExternalLink } from 'lucide-react';
import { hasNumbers, orFallback, type CreatorStats } from '@vl/core';
import type { AccountStatus, CreatorInfo, State, TrackOutcome } from '../../lib/messages';
import { kpis, type PanelData } from '../../lib/creator-panel';
import type { SearchHit } from '../../lib/search';
import { cleanQuery } from '../../lib/search';
import { profilePage, trackLabel } from '../../lib/profile-page';
import { SOURCE } from '../../lib/built-in';
import { ago } from '../../lib/popup-text';
import { ask } from './api';
import { Notice } from './ui';

const webBase = (state: State) => (state.webAppUrl ?? SOURCE.webAppUrl)?.replace(/\/$/, '');
const glyph = (p: string) => (p === 'youtube' ? '▶' : p === 'tiktok' ? '♪' : '◎');

/** Waits until typing pauses before searching. */
function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

/** Search the default library by title, caption, notes, creator or tag; a result opens in the web app. */
export function SearchTab({ state }: { state: State }) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [cursor, setCursor] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const query = useDebounced(q, 250);
  useEffect(() => { input.current?.focus(); }, []);
  useEffect(() => {
    if (cleanQuery(query).length < 2) { setHits(null); setError(''); return; }
    let live = true;
    setBusy(true);
    ask<SearchHit[]>({ type: 'search', q: query }).then((r) => { if (live) { setHits(r); setError(''); setCursor(0); } })
      .catch((e) => { if (live) setError((e as Error).message); })
      .finally(() => { if (live) setBusy(false); });
    return () => { live = false; };
  }, [query]);
  const base = webBase(state);
  const open = (h: SearchHit) => {
    const url = base ? `${base}/#/video/${encodeURIComponent(h.id)}` : h.url;
    if (/^https?:\/\//.test(url)) void chrome.tabs.create({ url });
  };
  return (
    <div className="stack-sm">
      <div className="input-icon">
        <Search aria-hidden />
        <input ref={input} className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search titles, captions, notes, creators, tags" aria-label="Search your library"
          onKeyDown={(e) => {
            if (!hits?.length) return;
            if (e.key === 'ArrowDown') { e.preventDefault(); setCursor((c) => Math.min(c + 1, hits.length - 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setCursor((c) => Math.max(c - 1, 0)); }
            if (e.key === 'Enter') { e.preventDefault(); open(hits[cursor]!); }
          }} />
      </div>
      {error && <Notice kind="error">{error}</Notice>}
      {busy && !hits && <span className="row muted small"><span className="spinner" /> Searching…</span>}
      {hits === null && !busy && !error && <p className="faint small">Type at least 2 letters. ↑ ↓ to move, Enter to open in the library.</p>}
      {hits?.length === 0 && <p className="faint small">Nothing in your library matches "{cleanQuery(query)}".</p>}
      {hits && hits.length > 0 && (
        <ul className="alist" role="listbox" aria-label="Results">
          {hits.map((h, i) => (
            <li key={h.id} role="option" aria-selected={i === cursor}>
              <button type="button" className={`aitem ${i === cursor ? 'is-cursor' : ''}`} onClick={() => open(h)} onMouseEnter={() => setCursor(i)}>
                <div className={`preview-thumb ${h.platform}`}>{h.thumbnail_url ? <img src={h.thumbnail_url} alt="" referrerPolicy="no-referrer" /> : glyph(h.platform)}</div>
                <div className="grow stack-xs" style={{ minWidth: 0 }}>
                  <span className="small ellipsis" style={{ fontWeight: 600 }}>{h.title ?? h.url.replace(/^https:\/\/(www\.)?/, '')}</span>
                  <span className="faint small ellipsis">{[h.creator, h.tags.join(', '), h.inInbox ? 'in Inbox' : '', ago(h.at)].filter(Boolean).join(' · ')}</span>
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
      {hits && hits.length >= 20 && base && <a className="link-btn small" href={`${base}/#/library`} target="_blank" rel="noreferrer">See everything in the library <ExternalLink size={12} /></a>}
    </div>
  );
}

/** "12 waiting in your Inbox" with a link to it; hidden when the Inbox is empty or the count can't be had. */
export function InboxLink({ state }: { state: State }) {
  const [n, setN] = useState<number | null>(null);
  useEffect(() => { void ask<number | null>({ type: 'inbox-count' }).then(setN).catch(() => setN(null)); }, []);
  if (!n) return null;
  const base = webBase(state);
  return (
    <button type="button" className="inbox-link" onClick={() => { if (base) void ask({ type: 'open-web', path: '#/inbox' }); }} disabled={!base}>
      <Inbox size={16} aria-hidden /> <span className="grow"><strong>{n > 999 ? '999+' : n}</strong> waiting in your Inbox</span><span className="faint small">Sort them →</span>
    </button>
  );
}

/** On a creator's profile page: track them for outlier alerts, or see that they're already tracked. */
export function TrackCard({ url, tabId }: { url: string; tabId?: number }) {
  const p = profilePage(url);
  const [status, setStatus] = useState<AccountStatus | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<TrackOutcome | null>(null);
  useEffect(() => { if (p) void ask<AccountStatus | null>({ type: 'account-status', url }).then(setStatus).catch(() => setStatus(null)); }, [url]);
  if (!p) return null;
  return (
    <>
      {hasNumbers(p.platform) && <CreatorStatsCard url={url} tabId={tabId} platform={p.platform} handle={p.handle} />}
      <TrackSection p={p} url={url} status={status} busy={busy} setBusy={setBusy} result={result} setResult={setResult} />
    </>
  );
}

/**
 * 0.9.0: the creator's totals in the popup. TikTok and Instagram: read from the open page; YouTube: what the library
 * has from YouTube's official API. "Sort videos on the page" opens the Sort panel there.
 */
function CreatorStatsCard({ url, tabId, platform, handle }: { url: string; tabId?: number; platform: 'youtube' | 'tiktok' | 'instagram'; handle: string }) {
  const [d, setD] = useState<(PanelData & { loaded: number }) | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    (async () => {
      if (platform === 'youtube') {
        const info = await ask<CreatorInfo | null>({ type: 'creator-info', url }).catch(() => null);
        if (!live) return;
        setD({ platform, handle, feedSeen: true, items: [], loaded: info?.videos.length ?? 0, tracked: info?.tracked, accountId: info?.accountId, note: info?.note,
          stats: info?.stats ? { followers: info.stats.followers, following: null, total_likes: null, video_count: info.stats.video_count, total_views: info.stats.total_views, checked_at: info.stats.checked_at } : null });
        return;
      }
      if (tabId == null) { setD(null); return; }
      const res = await orFallback(Promise.resolve(chrome.tabs.sendMessage(tabId, { type: 'read-creator' })).catch(() => null), 2500, null) as
        { ok?: boolean; data?: { stats: CreatorStats | null; loaded: number; feedSeen: boolean; handle: string } | null } | null;
      if (!live) return;
      const r = res?.ok ? res.data : null;
      setD(r ? { platform, handle: r.handle, name: r.stats?.name, stats: r.stats, items: [], feedSeen: r.feedSeen, loaded: r.loaded } : null);
    })();
    return () => { live = false; };
  }, [url, tabId]);
  if (d === undefined) return <section className="card card-pad"><div className="skeleton" style={{ height: 52 }} /></section>;
  if (d === null) return null;
  const open = async () => {
    if (tabId == null) return;
    const r = await orFallback(Promise.resolve(chrome.tabs.sendMessage(tabId, { type: 'open-creator-panel' })).catch(() => null), 2000, null) as { ok?: boolean } | null;
    if (r?.ok) window.close();
  };
  return (
    <section className="card card-pad stack-sm" aria-label="Creator stats">
      <div className="row-between"><strong>Creator stats</strong><span className="muted small">{d.name ? `${d.name} · ` : ''}{platform === 'youtube' && !handle.startsWith('@') ? 'channel' : `@${handle.replace(/^@/, '')}`}</span></div>
      <dl className="kpis">
        {kpis(d).map((k) => <div key={k.label} className="kpi" title={k.why || undefined}><dt>{k.label}</dt><dd>{k.value}</dd>{k.why && <span className="why">{k.why}</span>}</div>)}
      </dl>
      <p className="muted small">{platform === 'youtube'
        ? (d.stats?.checked_at ? `From YouTube’s official API · ${d.loaded} videos known` : d.note ?? (d.tracked ? 'Waiting for the first check through YouTube’s official API.' : 'Track this channel to get its numbers from YouTube’s official API.'))
        : `${d.loaded} videos loaded on the page — scroll it to load more.`}</p>
      {tabId != null && <button type="button" className="btn btn-sm" onClick={open}>Sort videos on the page</button>}
    </section>
  );
}

function TrackSection({ p, url, status, busy, setBusy, result, setResult }: { p: NonNullable<ReturnType<typeof profilePage>>; url: string; status: AccountStatus | null | undefined;
  busy: boolean; setBusy: (b: boolean) => void; result: TrackOutcome | null; setResult: (r: TrackOutcome | null) => void }) {
  const tracked = status?.tracked || (result?.ok ?? false);
  return (
    <section className="card card-pad stack-sm" aria-label="Track this creator">
      <div className="row-between"><strong className="row"><Radar size={16} /> {p.platform === 'youtube' ? 'YouTube channel' : p.platform === 'tiktok' ? 'TikTok profile' : 'Instagram profile'}</strong>
        {tracked ? <span className="badge badge-success"><Check size={12} /> Tracked</span> : (
          <button type="button" className="btn btn-primary btn-sm" disabled={busy || status === undefined} onClick={async () => {
            setBusy(true);
            try { setResult(await ask<TrackOutcome>({ type: 'track-account', url })); } catch (e) { setResult({ ok: false, error: (e as Error).message }); }
            setBusy(false);
          }}>{busy ? <span className="spinner" /> : trackLabel(p)}</button>
        )}
      </div>
      <p className="muted small">{p.platform === 'tiktok' ? 'Posts and views update whenever someone in the library opens this profile with the extension.'
        : p.platform === 'instagram' ? 'Checked daily through Instagram\'s official API (Business and Creator accounts only).' : 'Checked daily through YouTube\'s official API.'} Posts far above their usual views raise an alert.</p>
      {status?.lastError && <Notice kind="warning">Last check: {status.lastError}</Notice>}
      {result && !result.ok && <Notice kind="error">{result.error}</Notice>}
      {result?.ok && <Notice kind="success">Tracking in {result.libraryName}.{result.note ? ` ${result.note}` : ''}</Notice>}
      {tracked && <button type="button" className="link-btn small" onClick={() => void ask({ type: 'open-web', path: '#/accounts' })}>Open Competitors →</button>}
    </section>
  );
}
