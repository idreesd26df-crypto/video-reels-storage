import { useEffect, useMemo, useState } from 'react';
import { ClipboardPaste, Inbox, Sparkles, Check, ChevronDown, WifiOff, Mic } from 'lucide-react';
import { sb } from '../lib/client';
import { useLive, must } from '../lib/data';
import { canEdit, useSession } from '../lib/session';
import { enqueue, lastChoice, OfflineError, readClipboard, rememberChoice, saveLink, type SaveResult } from '../lib/phone';
import { go } from '../lib/router';
import { Field, Notice, useToast } from '../ui/kit';
import { linkPreview } from '../lib/links';
import { VoiceRecorder } from './Voice';

type Tag = { kind: 'hook' | 'format' | 'product' | 'custom'; name: string };

/** The phone's save screen: paste or share a link, one tap to the Inbox, or add details first. */
export function SavePage({ shared, autoPaste }: { shared?: string; autoPaste?: boolean }) {
  const { libraries, library: current } = useSession();
  const toast = useToast();
  const writable = (libraries ?? []).filter(canEdit);
  const last = lastChoice();
  const [text, setText] = useState(shared ?? '');
  const [libId, setLibId] = useState(() => writable.find((l) => l.id === last.library_id)?.id ?? (canEdit(current) ? current!.id : writable[0]?.id ?? ''));
  const [folder, setFolder] = useState(last.library_id === libId ? last.folder_id ?? '' : '');
  const [tags, setTags] = useState<Tag[]>(last.library_id === libId ? (last.tags as Tag[] | undefined) ?? [] : []);
  const [notes, setNotes] = useState('');
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SaveResult | null>(null);
  const [error, setError] = useState('');
  const [newTag, setNewTag] = useState(''); const [newKind, setNewKind] = useState<Tag['kind']>('hook');

  const folders = useLive(async () => (libId ? must(sb().from('folders').select('id, name').eq('library_id', libId).order('name')) : []) as Promise<{ id: string; name: string }[]>, [], libId, [libId]);
  const known = useLive(async () => (libId ? must(sb().from('tags').select('kind, name').eq('library_id', libId).in('kind', ['hook', 'format', 'product']).order('name').limit(300)) : []) as Promise<Tag[]>, [], libId, [libId]);
  const preview = useMemo(() => linkPreview(text), [text]);

  async function paste() {
    setError('');
    try { const t = await readClipboard(); if (t) setText(t); else setError('Nothing is copied yet. Copy the video\'s link in the app first.'); }
    catch (e) { setError((e as Error).message); }
  }
  // A home screen shortcut ("Paste link") opens this screen; the paste still needs a tap on iPhone
  useEffect(() => { if (autoPaste && !/iPhone|iPad/.test(navigator.userAgent)) void paste().catch(() => {}); }, []);

  const toggle = (t: Tag) => setTags((cur) => (cur.some((c) => c.kind === t.kind && c.name === t.name) ? cur.filter((c) => !(c.kind === t.kind && c.name === t.name)) : [...cur, t]));

  async function save(quick: boolean) {
    setError(''); setResult(null);
    if (!preview) return setError('Paste a TikTok, Instagram or YouTube video link first.');
    if (!libId) return setError('You can only view your libraries. Ask the owner to make you an editor.');
    const req = {
      text, library_id: libId, client_id: crypto.randomUUID(), saved_via: shared && text.includes(shared.slice(0, 40)) ? 'share' : 'app',
      ...(quick ? {} : { folder_id: folder || null, notes: notes.trim() || undefined, tags }),
    };
    rememberChoice({ library_id: libId, folder_id: folder || undefined, tags });
    setBusy(true);
    try {
      const r = await saveLink(req);
      setResult(r); setText(''); setNotes('');
    } catch (e) {
      if (e instanceof OfflineError) { enqueue(req); toast('No connection. Saved on this phone; it goes to the library when you\'re back online.'); setText(''); }
      else setError((e as Error).message);
    } finally { setBusy(false); }
  }

  if (!writable.length) return <div className="page page-narrow"><Notice kind="info">You can only view the libraries you're in, so saving is off. Ask an owner to make you an editor.</Notice></div>;

  return (
    <div className="page page-narrow save-page">
      <header className="page-head"><div><h1>Save a video</h1><p className="muted">Share a video to this app, or copy its link and paste it here.</p></div></header>
      <div className="card stack">
        <Field label="Video link">
          <textarea className="textarea" rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="https://www.tiktok.com/@…/video/…" aria-label="Video link" />
        </Field>
        <div className="row wrap">
          <button className="btn btn-secondary" onClick={paste}><ClipboardPaste /> Paste copied link</button>
          {preview && <span className="badge badge-neutral" aria-live="polite">{preview}</span>}
        </div>
        {writable.length > 1 && (
          <Field label="Library">
            <select className="select" value={libId} onChange={(e) => { setLibId(e.target.value); setFolder(''); setTags([]); }}>
              {writable.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </Field>
        )}
        <button className="btn btn-primary btn-lg btn-block" disabled={busy || !preview} onClick={() => save(!open)}>
          {busy ? <span className="spinner" /> : open ? <Check /> : <Inbox />} {open ? 'Save with details' : 'Save to Inbox'}
        </button>
        {error && <Notice>{error}</Notice>}
        {result && (
          <div className="stack">
            <Notice kind={result.status === 'saved' ? 'success' : 'info'}>{result.message}</Notice>
            <div className="row wrap">
              <button className="btn btn-secondary btn-sm" onClick={() => go(`video/${result.video_id}`)}>Open it</button>
              {result.status === 'saved' && <SuggestTags videoId={result.video_id} libraryId={result.library_id} />}
              {result.status === 'saved' && <VoiceRecorder libraryId={result.library_id} videoId={result.video_id} compact />}
            </div>
          </div>
        )}
        <button className="link-btn row" onClick={() => setOpen(!open)} aria-expanded={open}><ChevronDown style={{ transform: open ? 'rotate(180deg)' : undefined }} /> {open ? 'Hide details' : 'Add folder, tags and a note'}</button>
        {open && (
          <div className="stack">
            <Field label="Folder">
              <select className="select" value={folder} onChange={(e) => setFolder(e.target.value)}>
                <option value="">Inbox (sort later)</option>{folders.data?.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select>
            </Field>
            {(['hook', 'format', 'product'] as const).map((kind) => {
              const list = [...(known.data ?? []).filter((t) => t.kind === kind), ...tags.filter((t) => t.kind === kind && !(known.data ?? []).some((k) => k.kind === kind && k.name === t.name))];
              return list.length ? (
                <div className="stack-sm" key={kind}>
                  <span className="label">{kind === 'hook' ? 'Hook' : kind === 'format' ? 'Format' : 'Product'}</span>
                  <div className="row wrap">{list.map((t) => (
                    <button key={t.name} type="button" className="chip chip-toggle" aria-pressed={tags.some((c) => c.kind === t.kind && c.name === t.name)} onClick={() => toggle(t)}>{t.name}</button>
                  ))}</div>
                </div>
              ) : null;
            })}
            <form className="row" onSubmit={(e) => { e.preventDefault(); const n = newTag.trim().slice(0, 40); if (n) { toggle({ kind: newKind, name: n }); setNewTag(''); } }}>
              <select className="select w-auto" value={newKind} onChange={(e) => setNewKind(e.target.value as Tag['kind'])} aria-label="New tag type">
                <option value="hook">Hook</option><option value="format">Format</option><option value="product">Product</option>
              </select>
              <input className="input" value={newTag} onChange={(e) => setNewTag(e.target.value)} placeholder="New tag" aria-label="New tag" />
              <button className="btn btn-secondary" type="submit">Add</button>
            </form>
            <Field label="Note"><textarea className="textarea" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={5000} placeholder="Why it works, what to copy" /></Field>
          </div>
        )}
      </div>
      <p className="faint small row"><WifiOff /> Saves made with no connection wait on this phone and go out when you're back online.</p>
      <p className="faint small row"><Mic /> Tip: hold the mic after saving to record why it works.</p>
    </div>
  );
}

/** AI tag suggestions from the server's free Gemini key; a tap adds one. */
export function SuggestTags({ videoId, libraryId }: { videoId: string; libraryId: string }) {
  const toast = useToast();
  const [list, setList] = useState<{ kind: 'hook' | 'format'; name: string; known: boolean }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState<string[]>([]);
  async function ask() {
    setBusy(true);
    // Details arrive a moment after a save; wait briefly so the AI has a title or caption to read
    for (let i = 0; i < 4; i++) {
      const { data, error } = await sb().functions.invoke('suggest-tags', { body: { videoId } });
      if (error) { toast('Tag suggestions failed', 'error'); break; }
      if (data.suggestions?.length || !/no title/.test(data.note ?? '')) { setList(data.suggestions ?? []); if (data.note) toast(data.note); break; }
      await new Promise((r) => setTimeout(r, 1500));
    }
    setBusy(false);
  }
  async function add(t: { kind: string; name: string }) {
    const tag = await sb().from('tags').upsert({ library_id: libraryId, kind: t.kind, name: t.name }, { onConflict: 'library_id,kind,name' }).select('id').single();
    if (tag.error) return toast(tag.error.message, 'error');
    const r = await sb().from('video_tags').insert({ library_id: libraryId, video_id: videoId, tag_id: tag.data.id, added_by: 'ai' });
    if (r.error && !/duplicate/.test(r.error.message)) return toast(r.error.message, 'error');
    setAdded((a) => [...a, `${t.kind}:${t.name}`]);
  }
  if (!list) return <button className="btn btn-secondary btn-sm" onClick={ask} disabled={busy}>{busy ? <span className="spinner" /> : <Sparkles />} Suggest tags</button>;
  if (!list.length) return <span className="faint small">No suggestions</span>;
  return <div className="row wrap">{list.map((t) => {
    const done = added.includes(`${t.kind}:${t.name}`);
    return <button key={`${t.kind}:${t.name}`} className={`chip chip-ai ${done ? 'chip-accent' : ''}`} onClick={() => !done && add(t)} disabled={done}>{done ? <Check /> : <Sparkles />} {t.kind}: {t.name}</button>;
  })}</div>;
}
