import { VoiceNotes } from './Voice';
import { useEffect, useRef, useState } from 'react';
import { ExternalLink, Sparkles, Trash2, Send, CalendarPlus, X, Plus, Flame, RefreshCw, Wand2, ClipboardList, Copy, Lightbulb, Download } from 'lucide-react';
import { downloadable } from '../lib/extension';
import { JobModal } from '../ui/jobs';
import { aiErrorMessage, type Breakdown } from '@vl/core';
import { sb } from '../lib/client';
import { useLive, must } from '../lib/data';
import { breakdown as runAi } from '../lib/ai';
import { accountLabel, bestStats, formatCount, outlier, timeAgo, VIDEO_SELECT, type VideoRow, shownAsShort } from '../lib/model';
import { canEdit, useSession } from '../lib/session';
import { Avatar, Drawer, Empty, Notice, PlatformBadge, SkeletonRows, Spinner, Thumb, useDialog, useToast } from '../ui/kit';
import { refreshDetails, refreshMessage } from '../lib/assist';
import { createIdea, loadPeople } from '../lib/pipeline';
import { hookCandidate } from '../lib/hooks';
import { ItemModal } from './ItemModal';
import { PasteProduct } from './PasteProduct';
import { go, isId } from '../lib/router';
import { AssistModal, copyText } from './Assist';

type Full = VideoRow & { transcript: string | null; library_id: string };
interface BreakdownRow { hook: string | null; structure: string | null; cta: string | null; why_it_worked: string | null; provider: string; updated_at: string }
interface CommentRow { id: string; body: string; created_at: string; user_id: string; profiles: { display_name: string } | null }

export function VideoDrawer({ videoId, onClose, onChanged }: { videoId: string; onClose: () => void; onChanged: () => void }) {
  const { library, libraries, userId, setLibraryId } = useSession();
  const lib = library!;
  const edit = canEdit(lib), plan = canEdit(lib, 'pipeline'), sell = canEdit(lib, 'products');
  const toast = useToast();
  const dialog = useDialog();

  const video = useLive(async () => (!isId(videoId) ? null : must(sb().from('videos').select(`${VIDEO_SELECT}, transcript, library_id`).eq('id', videoId).maybeSingle())) as Promise<Full | null>,
    ['videos', 'video_tags', 'video_products', 'video_stats'], lib.id, [videoId]);
  const bd = useLive(async () => (!isId(videoId) ? null : must(sb().from('breakdowns').select('hook, structure, cta, why_it_worked, provider, updated_at').eq('video_id', videoId).maybeSingle())) as Promise<BreakdownRow | null>,
    ['breakdowns'], lib.id, [videoId]);
  const comments = useLive(async () => (!isId(videoId) ? [] : must(sb().from('comments').select('id, body, created_at, user_id, profiles(display_name)').eq('video_id', videoId).order('created_at'))) as Promise<CommentRow[]>,
    ['comments'], lib.id, [videoId]);
  const folders = useLive(async () => must(sb().from('folders').select('id, name').eq('library_id', lib.id).order('name')) as Promise<{ id: string; name: string }[]>, [], lib.id);
  const products = useLive(async () => must(sb().from('products').select('id, name').eq('library_id', lib.id).order('name')) as Promise<{ id: string; name: string }[]>, [], lib.id);

  const v = video.data;
  const [notes, setNotes] = useState<string | null>(null);
  const [tagKind, setTagKind] = useState<'hook' | 'format' | 'product' | 'custom'>('hook');
  const [tagName, setTagName] = useState('');
  const [comment, setComment] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiDraft, setAiDraft] = useState<{ breakdown: Breakdown; provider: string } | null>(null);
  const [aiError, setAiError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [assist, setAssist] = useState<'script' | 'brief' | null>(null);
  const [ideaOpen, setIdeaOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const people = useLive(() => (ideaOpen ? loadPeople(lib.id) : Promise.resolve([])), [], lib.id, [ideaOpen]);

  const fail = (e: { message: string } | null | undefined) => { if (e) { toast(e.message, 'error'); return true; } return false; };
  const done = (msg: string) => { toast(msg); onChanged(); void video.reload(); };
  const posting = useRef(false);
  /** The last notes written to the library, so closing the panel right after a save does not write them twice. */
  const savedNotes = useRef<string | null>(null);
  // Escape, Back and the close button take the panel away before the field loses focus: typed notes are saved then
  const keepNotes = useRef<() => void>(() => undefined);
  keepNotes.current = () => { if (v && edit) void saveNotes(); };
  useEffect(() => () => keepNotes.current(), []);

  if (video.error) return <Drawer title="Video" onClose={onClose}><Notice>{video.error}</Notice></Drawer>;
  // Still on its way: "not found" is only said once the library answered (it used to show while loading)
  if (!video.loaded) return <Drawer title="Video" onClose={onClose}><div className="detail"><div className="detail-media skeleton" /><SkeletonRows rows={3} height={28} /></div><SkeletonRows rows={4} /></Drawer>;
  if (!v) return <Drawer title="Video" onClose={onClose}><Empty icon={<X />} title="Video not found">It may have been deleted, or it is in a library you are not a member of.</Empty></Drawer>;
  // In another of the member's libraries (a link from the extension or phone while this library was open): offer that library
  if (v.library_id && v.library_id !== lib.id) {
    const home = (libraries ?? []).find((l) => l.id === v.library_id);
    return (
      <Drawer title={v.title ?? v.caption?.slice(0, 60) ?? 'Video'} onClose={onClose}>
        <div className="stack">
          <div className="detail-media"><Thumb src={v.thumbnail_url} platform={v.platform} /></div>
          <Notice kind="info">This video is in <strong>{home?.name ?? 'another library'}</strong>, not in {lib.name}.</Notice>
          {home && <button type="button" className="btn btn-primary" onClick={() => setLibraryId(home.id)}>Switch to {home.name}</button>}
          <a className="btn btn-secondary" href={v.url} target="_blank" rel="noopener noreferrer"><ExternalLink /> Watch the original</a>
        </div>
      </Drawer>
    );
  }

  const s = bestStats(v);
  const o = outlier(v);
  const who = v.accounts ? accountLabel({ platform: v.platform, handle: v.accounts.handle, display_name: v.accounts.display_name }) : null;

  async function saveNotes() {
    if (notes === null || notes === (savedNotes.current ?? v!.notes ?? '')) return;
    const before = savedNotes.current;
    savedNotes.current = notes;
    if (!fail((await sb().from('videos').update({ notes: notes.slice(0, 5000) || null }).eq('id', v!.id)).error)) done('Notes saved');
    else savedNotes.current = before;
  }
  async function setFolder(id: string) {
    if (!fail((await sb().from('videos').update({ folder_id: id || null }).eq('id', v!.id)).error)) done('Folder updated');
  }
  async function addTag(kind: string, name: string, by: 'member' | 'ai' = 'member') {
    const clean = name.trim().toLowerCase().slice(0, 40);
    if (!clean) return false;
    const t = await sb().from('tags').upsert({ library_id: lib.id, kind, name: clean }, { onConflict: 'library_id,kind,name' }).select('id').single();
    if (fail(t.error)) return false;
    const r = await sb().from('video_tags').upsert({ library_id: lib.id, video_id: v!.id, tag_id: t.data!.id, added_by: by }, { onConflict: 'video_id,tag_id', ignoreDuplicates: true });
    return !fail(r.error);
  }
  async function removeTag(tagId: string) {
    if (!fail((await sb().from('video_tags').delete().eq('video_id', v!.id).eq('tag_id', tagId)).error)) done('Tag removed');
  }
  async function linkProduct(pid: string) {
    if (!pid) return;
    if (!fail((await sb().from('video_products').insert({ library_id: lib.id, video_id: v!.id, product_id: pid })).error)) done('Product linked');
  }
  async function unlinkProduct(pid: string) {
    if (!fail((await sb().from('video_products').delete().eq('video_id', v!.id).eq('product_id', pid)).error)) done('Product unlinked');
  }
  async function runBreakdown() {
    setAiBusy(true); setAiError(''); setAiDraft(null);
    try {
      const r = await runAi({ platform: v!.platform, title: v!.title, caption: v!.caption, transcript: v!.transcript,
        existingTags: v!.video_tags.flatMap((t) => (t.tags ? [{ kind: t.tags.kind, name: t.tags.name }] : [])) });
      setAiDraft(r);
    } catch (e) { setAiError(aiErrorMessage(e)); } finally { setAiBusy(false); }
  }
  async function keepBreakdown() {
    if (!aiDraft) return;
    const b = aiDraft.breakdown;
    const r = await sb().from('breakdowns').upsert({ video_id: v!.id, library_id: lib.id, hook: b.hook, structure: b.structure.join('\n'), cta: b.cta, why_it_worked: b.why_it_worked,
      provider: aiDraft.provider, created_by: userId, updated_at: new Date().toISOString() }, { onConflict: 'video_id' });
    if (fail(r.error)) return;
    for (const t of b.suggested_tags) await addTag(t.kind, t.name, 'ai');
    setAiDraft(null); void bd.reload(); done('Breakdown saved');
  }
  async function postComment() {
    const body = comment.trim();
    if (!body || posting.current) return;
    posting.current = true;
    if (!fail((await sb().from('comments').insert({ library_id: lib.id, video_id: v!.id, user_id: userId, body: body.slice(0, 2000) })).error)) { setComment(''); void comments.reload(); }
    posting.current = false;
  }
  async function deleteComment(id: string) {
    if (!fail((await sb().from('comments').delete().eq('id', id)).error)) void comments.reload();
  }
  async function addToPipeline(hook?: string | null) {
    const title = (v!.title ?? v!.caption ?? 'Remake idea').slice(0, 120);
    try {
      await createIdea(lib.id, { title, video_id: v!.id, hook: hook?.slice(0, 500) ?? null });
      toast(hook ? 'Hook added to the pipeline as a new idea' : 'Added to the pipeline as a saved idea', 'info', { label: 'Open', run: () => go('pipeline') });
    } catch (e) { toast((e as Error).message, 'error'); }
  }
  async function refresh() {
    setRefreshing(true);
    try {
      const m = refreshMessage(await refreshDetails(v!.id));
      toast(m.text, m.ok ? 'info' : 'error');
      onChanged(); void video.reload();
    } catch (e) { toast((e as Error).message, 'error'); } finally { setRefreshing(false); }
  }
  async function remove() {
    if (!(await dialog.confirm({ title: 'Delete this video?', text: 'It goes from the library for everyone. This cannot be undone.', ok: 'Delete', danger: true }))) return;
    if (!fail((await sb().from('videos').delete().eq('id', v!.id)).error)) { toast('Video deleted'); onChanged(); onClose(); }
  }

  const linked = v.video_products.flatMap((p) => (p.products ? [p.products] : []));
  const unlinked = (products.data ?? []).filter((p) => !linked.some((l) => l.id === p.id));
  const saved = bd.data;

  return (
    <Drawer title={v.title ?? v.caption?.slice(0, 60) ?? 'Video'} onClose={onClose} wide>
      <div className="detail">
        <div className="detail-media"><Thumb src={v.thumbnail_url} platform={v.platform} large={v.format} eager /></div>
        <div className="stack">
          <div className="row wrap">
            <PlatformBadge platform={v.platform} short={shownAsShort(v)} />
            {v.source === 'tracked' && <span className="badge badge-neutral">Tracked post</span>}
            {o && <span className="badge badge-outlier"><Flame /> {o}x usual views</span>}
          </div>
          {who && <p className="muted">{who}</p>}
          <dl className="stats">
            <div><dt>Views</dt><dd className="tabular">{formatCount(s.views)}</dd></div>
            <div><dt>Likes</dt><dd className="tabular">{formatCount(s.likes)}</dd></div>
            <div><dt>Comments</dt><dd className="tabular">{formatCount(s.comments)}</dd></div>
          </dl>
          <p className="faint small">{v.profiles?.display_name ? `Saved by ${v.profiles.display_name} · ` : ''}{timeAgo(v.created_at)}</p>
          <div className="row wrap">
            <a className="btn btn-secondary btn-sm" href={v.url} target="_blank" rel="noreferrer noopener"><ExternalLink /> Open original</a>
            {downloadable(v) && <button className="btn btn-secondary btn-sm" onClick={() => setSaving(true)} title="Without the watermark, in the best quality or a smaller one"><Download /> Download</button>}
            {saving && <JobModal kind="video" items={[{ platform: v.platform, url: v.url, label: v.title ?? 'Video' }]} onClose={() => setSaving(false)} />}
            {plan && <button className="btn btn-primary btn-sm" onClick={() => setIdeaOpen(true)} title="Plan your own version: angle, product, who makes it and when"><Lightbulb /> Save idea</button>}
            {edit && (v.platform === 'youtube' || v.platform === 'tiktok') && (
              <button className="btn btn-secondary btn-sm" onClick={refresh} disabled={refreshing} title="Get the title, thumbnail, creator and latest views again">
                {refreshing ? <span className="spinner" /> : <RefreshCw />} Refresh details
              </button>
            )}
            {edit && (!lib.areas || v.saved_by === userId) && <button className="btn btn-ghost btn-sm danger-text" onClick={remove}><Trash2 /> Delete</button>}
          </div>
        </div>
      </div>

      {!v.title && !v.thumbnail_url && edit && (v.platform === 'youtube' || v.platform === 'tiktok') && (
        <Notice kind="info">This video has no title or picture yet. Press <strong>Refresh details</strong>, or wait for the daily check to fill them in.</Notice>
      )}

      <section className="section">
        <h3>Make it yours</h3>
        <div className="row wrap">
          <button className="btn btn-primary btn-sm" onClick={() => setAssist('script')}><Wand2 /> Make my version</button>
          <button className="btn btn-secondary btn-sm" onClick={() => setAssist('brief')}><ClipboardList /> Creator brief</button>
        </div>
        <p className="faint small">AI script (3 hooks, beats, on-screen text, CTA) or a UGC creator brief in this video's format, for your product.</p>
      </section>

      {v.caption && <section className="section"><h3>Caption</h3><p className="prewrap small">{v.caption}</p></section>}

      <section className="section">
        <h3>Tags</h3>
        <div className="row wrap">
          {v.video_tags.length === 0 && <span className="faint small">No tags yet.</span>}
          {v.video_tags.map((t) => t.tags && (
            <span key={t.tags.id} className={`chip ${t.added_by === 'ai' ? 'chip-ai' : ''}`} title={t.added_by === 'ai' ? 'Suggested by AI' : 'Added by a member'}>
              <span className="faint">{t.tags.kind}</span> {t.tags.name}
              {edit && <button className="chip-x" onClick={() => removeTag(t.tags!.id)} aria-label={`Remove tag ${t.tags.name}`}><X /></button>}
            </span>
          ))}
        </div>
        {edit && (
          <form className="row" onSubmit={async (e) => { e.preventDefault(); if (await addTag(tagKind, tagName)) { setTagName(''); done('Tag added'); } }}>
            <select className="select w-auto" value={tagKind} onChange={(e) => setTagKind(e.target.value as typeof tagKind)} aria-label="Tag kind">
              <option value="hook">Hook</option><option value="format">Format</option><option value="product">Product</option><option value="custom">Custom</option>
            </select>
            <input className="input grow" value={tagName} onChange={(e) => setTagName(e.target.value)} placeholder="Add a tag, like question hook" maxLength={40} aria-label="Tag name" />
            <button className="btn btn-secondary" disabled={!tagName.trim()}><Plus /> Add</button>
          </form>
        )}
      </section>

      <section className="section">
        <div className="row-between"><h3>AI breakdown</h3>
          {edit && <button className="btn btn-secondary btn-sm" onClick={runBreakdown} disabled={aiBusy}><Sparkles /> {saved ? 'Run again' : 'Break it down'}</button>}
        </div>
        {aiBusy && <Spinner label="Reading the video's words" />}
        {aiError && <Notice>{aiError}</Notice>}
        {aiDraft && (
          <div className="ai-draft stack-sm">
            <BreakdownView b={{ hook: aiDraft.breakdown.hook, structure: aiDraft.breakdown.structure, cta: aiDraft.breakdown.cta, why: aiDraft.breakdown.why_it_worked }} />
            {aiDraft.breakdown.suggested_tags.length > 0 && <div className="row wrap">{aiDraft.breakdown.suggested_tags.map((t) => <span key={t.kind + t.name} className="chip chip-ai">{t.kind}: {t.name}</span>)}</div>}
            <div className="row"><button className="btn btn-primary btn-sm" onClick={keepBreakdown}>Save for everyone</button><button className="btn btn-ghost btn-sm" onClick={() => setAiDraft(null)}>Discard</button>
              <span className="faint small">Made with {aiDraft.provider === 'nano' ? 'Chrome built-in AI' : aiDraft.provider === 'gemini' ? 'Gemini' : 'Ollama'}</span></div>
          </div>
        )}
        {!aiDraft && saved && <BreakdownView b={{ hook: saved.hook ?? '', structure: (saved.structure ?? '').split('\n').filter(Boolean), cta: saved.cta ?? '', why: saved.why_it_worked ?? '' }} />}
        {!aiDraft && saved?.hook && (
          <div className="row wrap">
            <button className="btn btn-ghost btn-sm" onClick={async () => toast((await copyText(saved.hook!)) ? 'Hook copied' : 'Copy failed', 'info')}><Copy /> Copy hook</button>
            {plan && <button className="btn btn-ghost btn-sm" onClick={() => void addToPipeline(saved.hook)}><CalendarPlus /> Use this hook</button>}
          </div>
        )}
        {!aiDraft && !saved && !aiBusy && <p className="faint small">{v.transcript ? 'Transcript saved. ' : ''}No breakdown yet.{edit ? ' It uses the caption, title and transcript.' : ''}</p>}
      </section>

      <section className="section grid-2">
        <div className="stack-sm">
          <h3>Folder</h3>
          <select className="select" value={v.folder_id ?? ''} onChange={(e) => setFolder(e.target.value)} disabled={!edit} aria-label="Folder">
            <option value="">No folder</option>{folders.data?.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </div>
        <div className="stack-sm">
          <h3>Products</h3>
          <div className="row wrap">{linked.length === 0 && <span className="faint small">None linked.</span>}
            {linked.map((p) => <span key={p.id} className="chip">{p.name}{sell && <button className="chip-x" onClick={() => unlinkProduct(p.id)} aria-label={`Unlink ${p.name}`}><X /></button>}</span>)}</div>
          {sell && unlinked.length > 0 && (
            <select className="select" value="" onChange={(e) => linkProduct(e.target.value)} aria-label="Link a product">
              <option value="">Link a product…</option>{unlinked.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          )}
          {sell && <PasteProduct libraryId={lib.id} videoId={v.id} compact onSaved={() => { onChanged(); void video.reload(); void products.reload(); }} />}
        </div>
      </section>

      <section className="section">
        <h3>Notes</h3>
        <textarea className="textarea" rows={3} value={notes ?? v.notes ?? ''} onChange={(e) => setNotes(e.target.value)} onBlur={saveNotes} disabled={!edit}
          placeholder={edit ? 'What to copy, what to change, which product fits' : 'No notes'} maxLength={5000} aria-label="Notes" />
      </section>

      <section className="section">
        <h3>Voice notes</h3>
        <VoiceNotes libraryId={lib.id} videoId={v.id} />
      </section>

      <section className="section">
        <h3>Comments{comments.data?.length ? ` (${comments.data.length})` : ''}</h3>
        <ul className="comments">
          {comments.data?.map((c) => (
            <li key={c.id} className="comment">
              <Avatar name={c.profiles?.display_name} />
              <div className="grow">
                <p className="small"><strong>{c.profiles?.display_name ?? 'Member'}</strong> <span className="faint">{timeAgo(c.created_at)}</span></p>
                <p className="prewrap">{c.body}</p>
              </div>
              {(c.user_id === userId || lib.role === 'owner') && <button className="btn btn-ghost btn-icon btn-sm" onClick={() => deleteComment(c.id)} aria-label="Delete comment"><Trash2 /></button>}
            </li>
          ))}
          {comments.data?.length === 0 && <li className="faint small">No comments yet. Everyone in the library can comment, viewers too.</li>}
        </ul>
        <form className="row" onSubmit={(e) => { e.preventDefault(); void postComment(); }}>
          <input className="input grow" value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Write a comment" maxLength={2000} aria-label="Comment" />
          <button className="btn btn-primary" disabled={!comment.trim()} aria-label="Post comment"><Send /></button>
        </form>
      </section>
      {ideaOpen && (
        <ItemModal item={null} libraryId={lib.id} people={people.data ?? []} canEdit={plan} heading="Save idea"
          defaults={{ stage: 'saved', video_id: v.id, assignee_id: userId, product_id: linked[0]?.id ?? null,
            title: `My version: ${(v.title ?? v.caption ?? 'saved video').replace(/\s+/g, ' ').slice(0, 100)}`,
            hook: saved?.hook ?? hookCandidate(v)?.text ?? null }}
          onClose={() => setIdeaOpen(false)}
          onSaved={() => toast('Idea saved', 'info', { label: 'Week plan', run: () => go('week') })} />
      )}
      {assist && <AssistModal kind={assist} videoId={v.id} videoTitle={(v.title ?? v.caption ?? 'saved video').slice(0, 80)} onClose={() => setAssist(null)} />}
    </Drawer>
  );
}

function BreakdownView({ b }: { b: { hook: string; structure: string[]; cta: string; why: string } }) {
  return (
    <dl className="breakdown">
      <dt>Hook</dt><dd>{b.hook}</dd>
      {b.structure.length > 0 && <><dt>Structure</dt><dd><ol>{b.structure.map((s, i) => <li key={i}>{s}</li>)}</ol></dd></>}
      {b.cta && <><dt>Call to action</dt><dd>{b.cta}</dd></>}
      <dt>Why it worked</dt><dd>{b.why}</dd>
    </dl>
  );
}
