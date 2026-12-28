import { useMemo, useState } from 'react';
import { Quote, Search, Copy, KanbanSquare, Flame, ExternalLink, Wand2, Download, FileText, Printer, Sparkles, X, CheckSquare } from 'lucide-react';
import { sb } from '../lib/client';
import { useLive } from '../lib/data';
import { accountLabel, formatCount, LIBRARY_SELECT, type VideoRow, shownAsShort } from '../lib/model';
import { collectHooks, filterHooks, hookTypeStats, type HookEntry, type HookFilter, type HookSource } from '../lib/hooks';
import { swipeCsv, swipeHtml, swipeMarkdown, swipeText } from '../lib/swipe';
import { addVideoTag, askTagSuggestions, type TagSuggestion } from '../lib/tags';
import { createIdea } from '../lib/pipeline';
import { downloadCsv, downloadText, toCsv } from '../lib/csv';
import { localDate } from '../lib/dates';
import { canEdit, useSession } from '../lib/session';
import { go } from '../lib/router';
import { Empty, Modal, Notice, PlatformBadge, SkeletonRows, useToast } from '../ui/kit';
import { AssistModal, copyText, printHtml } from './Assist';

/** Where each hook came from, said plainly: an AI breakdown someone kept, the caption's opening line, or the video's title. */
const SOURCE: Record<HookSource, string> = { breakdown: 'AI breakdown', caption: 'Caption opening line', title: 'Video title' };

/** Every hook the team saved, ranked by how the video did, with one-click copy and "use this hook". */
export function HooksPage() {
  const { library } = useSession();
  const lib = library!;
  const edit = canEdit(lib);
  const toast = useToast();
  const videos = useLive(async () => {
    const { data, error } = await sb().from('videos').select(LIBRARY_SELECT).eq('library_id', lib.id).eq('source', 'saved').is('archived_at', null)
      .order('created_at', { ascending: false }).order('taken_at', { referencedTable: 'video_stats', ascending: false }).limit(5, { referencedTable: 'video_stats' }).limit(2000);
    if (error) throw new Error(error.message);
    return (data ?? []) as unknown as VideoRow[];
  }, ['videos', 'breakdowns', 'video_tags', 'video_stats', 'alerts'], lib.id);
  const [f, setF] = useState<HookFilter>({ q: '', hookTag: '', format: '', platform: '', source: '', sort: 'views' });
  const [assistFor, setAssistFor] = useState<VideoRow | null>(null);
  /** Hooks ticked for the swipe file (by key); none ticked means "everything shown". */
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [swipeOpen, setSwipeOpen] = useState(false);
  /** Hook-type suggestions per video, from the free AI (asked only when someone presses Suggest type). */
  const [typeTips, setTypeTips] = useState<Record<string, TagSuggestion[] | 'busy'>>({});
  const set = <K extends keyof HookFilter>(k: K, v: HookFilter[K]) => setF((x) => ({ ...x, [k]: v }));

  const all = useMemo(() => (videos.data ? collectHooks(videos.data) : []), [videos.data]);
  const types = useMemo(() => (videos.data ? hookTypeStats(videos.data) : []), [videos.data]);
  const formats = useMemo(() => [...new Set(all.flatMap((h) => h.formatTags))].sort(), [all]);
  const shown = useMemo(() => filterHooks(all, f), [all, f]);
  const filtered = !!(f.q || f.hookTag || f.format || f.platform || f.source);
  const chosen = useMemo(() => (picked.size ? all.filter((h) => picked.has(h.key)) : shown), [all, shown, picked]);
  const toggle = (key: string) => setPicked((cur) => { const n = new Set(cur); if (n.has(key)) n.delete(key); else n.add(key); return n; });

  /** Asks the free AI for this video's hook type (counts against the person's daily limit; one call per press). */
  async function suggestType(h: HookEntry): Promise<boolean> {
    setTypeTips((t) => ({ ...t, [h.video.id]: 'busy' }));
    const r = await askTagSuggestions(h.video.id);
    const hooks = r.suggestions.filter((s) => s.kind === 'hook');
    setTypeTips((t) => ({ ...t, [h.video.id]: hooks }));
    if (r.note) toast(r.note, r.limited ? 'error' : 'info');
    else if (!hooks.length) toast('The AI found no hook type for this one');
    return !r.limited;
  }
  async function addType(h: HookEntry, name: string) {
    const err = await addVideoTag(lib.id, h.video.id, { kind: 'hook', name });
    if (err) return toast(err, 'error');
    setTypeTips((t) => { const n = { ...t }; delete n[h.video.id]; return n; });
    toast(`Hook type “${name}” added`);
    void videos.reload();
  }
  /** Suggest types for up to 10 ticked hooks that have none, one after another, stopping at the daily limit. */
  async function suggestPicked() {
    const todo = chosen.filter((h) => !h.hookTags.length && !typeTips[h.video.id]).slice(0, 10);
    for (const h of todo) if (!(await suggestType(h))) break;
  }

  async function use(text: string, v: VideoRow) {
    try {
      await createIdea(lib.id, { title: text.slice(0, 120), hook: text.slice(0, 500), video_id: v.id });
      toast('Added to the pipeline with this hook', 'info', { label: 'Open', run: () => go('pipeline') });
    } catch (e) { toast((e as Error).message, 'error'); }
  }

  return (
    <div className="page">
      <header className="page-head">
        <div><h1>Hooks</h1><p className="muted">Opening lines from every saved video, best performers first. Copy one, or turn it into your next idea.</p></div>
        {shown.length > 0 && (
          <div className="row wrap">
            <button className="btn btn-ghost btn-sm hide-phone" onClick={() => downloadCsv(`${lib.name}-hooks-${localDate()}.csv`, toCsv(['Hook', 'From', 'Views', 'Outlier (x usual)', 'Hook types', 'Formats', 'Platform', 'Link'],
              shown.map((h) => [h.text, SOURCE[h.source], h.views, h.outlier, h.hookTags.join('; '), h.formatTags.join('; '), h.video.platform, h.video.url])))}><Download /> Export CSV</button>
            <button className="btn btn-secondary btn-sm" onClick={() => setSwipeOpen(true)}><FileText /> Swipe file</button>
          </div>
        )}
      </header>

      {types.length > 0 && (
        <section className="card hook-types" aria-label="Hook types">
          <div className="row-between"><h2 className="section-title">Hook types that work</h2><span className="faint small">middle views per video</span></div>
          <div className="row wrap">
            {types.slice(0, 16).map((t) => (
              <button key={t.name} className="chip chip-toggle" aria-pressed={f.hookTag === t.name} onClick={() => set('hookTag', f.hookTag === t.name ? '' : t.name)}
                title={`${t.videos} videos${t.outliers ? `, ${t.outliers} outliers` : ''}`}>
                {t.name} <strong className="tabular">{formatCount(t.medianViews)}</strong>{t.outliers > 0 && <Flame aria-label="has outliers" />}
              </button>
            ))}
          </div>
        </section>
      )}

      <section className="toolbar" aria-label="Filters">
        <div className="input-icon grow" style={{ minWidth: 200 }}>
          <Search aria-hidden />
          <input className="input" type="search" placeholder="Search hooks" value={f.q} onChange={(e) => set('q', e.target.value)} aria-label="Search hooks" />
        </div>
        {formats.length > 0 && (
          <select className="select w-auto" value={f.format} onChange={(e) => set('format', e.target.value)} aria-label="Format">
            <option value="">All formats</option>{formats.map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
        )}
        <select className="select w-auto" value={f.platform} onChange={(e) => set('platform', e.target.value)} aria-label="Platform">
          <option value="">All platforms</option><option value="youtube">YouTube</option><option value="tiktok">TikTok</option><option value="instagram">Instagram</option>
        </select>
        <select className="select w-auto" value={f.source} onChange={(e) => set('source', e.target.value as HookFilter['source'])} aria-label="Where the hook came from">
          <option value="">All sources</option><option value="breakdown">AI breakdowns only</option><option value="caption">Caption opening lines</option><option value="title">Video titles</option>
        </select>
        <select className="select w-auto" value={f.sort} onChange={(e) => set('sort', e.target.value as HookFilter['sort'])} aria-label="Sort">
          <option value="views">Most views</option><option value="outlier">Biggest outliers</option><option value="newest">Newest saves</option>
        </select>
      </section>

      {videos.error && <Notice>{videos.error}</Notice>}
      {!videos.data ? <SkeletonRows rows={6} height={72} /> : all.length === 0 ? (
        <Empty icon={<Quote />} title="No hooks yet" action={<button className="btn btn-primary" onClick={() => go('library')}>Open the library</button>}>
          Hooks come from AI breakdowns (open a video and press Break it down), the opening line of Shorts, TikTok and Reels captions, and long video titles. Links, credits and "subscribe" lines are left out.
        </Empty>
      ) : shown.length === 0 ? (
        <Empty icon={<Search />} title="No hooks match" action={filtered ? <button className="btn btn-secondary" onClick={() => setF({ q: '', hookTag: '', format: '', platform: '', source: '', sort: f.sort })}>Clear filters</button> : undefined} />
      ) : (
        <>
          <div className="row-between wrap">
            <p className="faint small">{shown.length} hook{shown.length === 1 ? '' : 's'}{picked.size ? ` · ${picked.size} ticked for the swipe file` : ''}</p>
            <button className="btn btn-ghost btn-sm" onClick={() => setPicked(picked.size ? new Set() : new Set(shown.slice(0, 300).map((h) => h.key)))}>
              <CheckSquare /> {picked.size ? 'Clear ticks' : 'Tick all shown'}
            </button>
          </div>
          <ul className="hook-list">
            {shown.slice(0, 300).map((h) => {
              const v = h.video;
              const who = v.accounts ? accountLabel({ platform: v.platform, handle: v.accounts.handle, display_name: v.accounts.display_name }) : null;
              return (
                <li key={h.key} className={`hook-item card ${picked.has(h.key) ? 'hook-picked' : ''}`}>
                  <label className="hook-pick">
                    <input type="checkbox" checked={picked.has(h.key)} onChange={() => toggle(h.key)} aria-label={`Add to the swipe file: ${h.text.slice(0, 60)}`} />
                    <p className="hook-text">{h.text}</p>
                  </label>
                  <div className="row wrap small hook-meta">
                    <PlatformBadge platform={v.platform} short={shownAsShort(v)} />
                    <span className="tabular"><strong>{formatCount(h.views)}</strong> views</span>
                    {h.outlier != null && <span className="badge badge-outlier"><Flame /> {h.outlier}x</span>}
                    <span className="faint">{SOURCE[h.source]}{who ? ` · ${who}` : ''}</span>
                    {h.hookTags.slice(0, 3).map((t) => <span key={t} className="chip">{t}</span>)}
                    {edit && !h.hookTags.length && (() => {
                      const tips = typeTips[v.id];
                      if (tips === 'busy') return <span className="row-xs faint"><span className="spinner" /> Asking the AI…</span>;
                      if (tips?.length) return tips.map((t) => <button key={t.name} className="chip chip-ai" onClick={() => void addType(h, t.name)} title="Add this hook type"><Sparkles /> {t.name}</button>);
                      if (tips) return null;
                      return <button className="chip chip-toggle" onClick={() => void suggestType(h)} title="Ask the free AI which hook type this is (counts toward your daily AI limit)"><Sparkles /> Suggest type</button>;
                    })()}
                  </div>
                  <div className="row wrap hook-actions">
                    <button className="btn btn-secondary btn-sm" onClick={async () => toast((await copyText(h.text)) ? 'Hook copied' : 'Copy failed', 'info')}><Copy /> Copy</button>
                    {canEdit(lib, 'pipeline') && <button className="btn btn-secondary btn-sm" onClick={() => void use(h.text, v)}><KanbanSquare /> Use this hook</button>}
                    <button className="btn btn-ghost btn-sm" onClick={() => setAssistFor(v)}><Wand2 /> Make my version</button>
                    <button className="btn btn-ghost btn-sm" onClick={() => go(`video/${v.id}`)}>Open video</button>
                    <a className="btn btn-ghost btn-sm btn-icon" href={v.url} target="_blank" rel="noreferrer noopener" aria-label="Watch the original" title="Watch the original"><ExternalLink /></a>
                  </div>
                </li>
              );
            })}
          </ul>
          {shown.length > 300 && <p className="faint small center">Showing the top 300. Narrow it with search or filters.</p>}
        </>
      )}
      {picked.size > 0 && (
        <div className="pick-bar card" role="region" aria-label="Ticked hooks">
          <strong className="small">{picked.size} ticked</strong>
          <button className="btn btn-primary btn-sm" onClick={() => setSwipeOpen(true)}><FileText /> Swipe file</button>
          <button className="btn btn-secondary btn-sm" onClick={async () => toast((await copyText(swipeText(chosen))) ? `${chosen.length} hooks copied` : 'Copy failed', 'info')}><Copy /> Copy all</button>
          {edit && chosen.some((h) => !h.hookTags.length) && <button className="btn btn-ghost btn-sm" onClick={() => void suggestPicked()} title="Up to 10 at a time; each counts toward your daily AI limit"><Sparkles /> Suggest types</button>}
          <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setPicked(new Set())} aria-label="Clear ticks"><X /></button>
        </div>
      )}
      {swipeOpen && <SwipeModal title={`${lib.name}: hooks`} hooks={chosen} ticked={picked.size > 0} onClose={() => setSwipeOpen(false)} />}
      {assistFor && <AssistModal kind="script" videoId={assistFor.id} videoTitle={(assistFor.title ?? assistFor.caption ?? 'saved video').slice(0, 80)} onClose={() => setAssistFor(null)} />}
    </div>
  );
}

/** Export the ticked hooks (or every hook shown) grouped by hook type: copy, Markdown, CSV or a printable page. */
function SwipeModal({ title, hooks, ticked, onClose }: { title: string; hooks: HookEntry[]; ticked: boolean; onClose: () => void }) {
  const toast = useToast();
  const date = localDate();
  const file = `${title}-${date}`;
  const types = new Set(hooks.map((h) => h.hookTags[0] ?? '')).size;
  return (
    <Modal title="Swipe file" onClose={onClose}>
      <p className="muted small">{hooks.length} hook{hooks.length === 1 ? '' : 's'} ({ticked ? 'the ones you ticked' : 'everything shown'}), grouped by hook type ({types} group{types === 1 ? '' : 's'}), best first.</p>
      <div className="swipefile-actions">
        <button className="btn btn-primary btn-lg" onClick={async () => toast((await copyText(swipeText(hooks))) ? 'Copied: paste it into your notes or script' : 'Copy failed', 'info')}><Copy /> Copy all</button>
        <button className="btn btn-secondary btn-lg" onClick={() => downloadText(`${file}.md`, swipeMarkdown(title, hooks, date), 'text/markdown')}><FileText /> Markdown (.md)</button>
        <button className="btn btn-secondary btn-lg" onClick={() => downloadCsv(`${file}.csv`, swipeCsv(hooks))}><Download /> Spreadsheet (.csv)</button>
        <button className="btn btn-secondary btn-lg" onClick={() => { if (!printHtml(swipeHtml(title, hooks, date))) toast('Allow pop-ups for this site to print', 'error'); }}><Printer /> Print or save as PDF</button>
      </div>
    </Modal>
  );
}
