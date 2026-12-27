import { useEffect, useRef, useState } from 'react';
import { Search, Inbox, Radar, Check, ExternalLink } from 'lucide-react';
import type { AccountStatus, State, TrackOutcome } from '../../lib/messages';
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
export function TrackCard({ url }: { url: string }) {
  const p = profilePage(url);
  const [status, setStatus] = useState<AccountStatus | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<TrackOutcome | null>(null);
  useEffect(() => { if (p) void ask<AccountStatus | null>({ type: 'account-status', url }).then(setStatus).catch(() => setStatus(null)); }, [url]);
  if (!p) return null;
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
