import { useEffect, useMemo, useRef, useState } from 'react';
import { ClipboardPaste, Inbox, Sparkles, Check, ChevronDown, WifiOff, Mic, AlertCircle, Clock, RotateCcw, X, ExternalLink, Info } from 'lucide-react';
import { aiErrorMessage, orFallback, savingLine } from '@vl/core';
import { sb } from '../lib/client';
import { useLive, must } from '../lib/data';
import { canEdit, useSession } from '../lib/session';
import { isStandalone, lastChoice, readClipboard, rememberChoice } from '../lib/phone';
import { isDone, isPending, type OutboxItem } from '../lib/outbox';
import { useOutbox } from '../lib/use-outbox';
import { go } from '../lib/router';
import { Field, Notice, useToast } from '../ui/kit';
import { extractVideoLinks, linkLabel, linkPreview } from '../lib/links';
import { tagName } from '../lib/model';
import { VoiceRecorder } from './Voice';

type Tag = { kind: 'hook' | 'format' | 'product' | 'custom'; name: string };
const AUTO_PASTED = 'vl-autopasted';

/** What the box holds: the links it will save and a short label for them. */
export function describeBox(text: string): { links: string[]; truncated: boolean; label: string | null } {
  const { links, truncated } = extractVideoLinks(text);
  if (links.length > 1) return { links, truncated, label: `${links.length} video links${truncated ? ' (first 50)' : ''}` };
  if (links.length === 1) return { links, truncated, label: linkPreview(links[0]!) };
  // A bare link the multi-link reader skipped (e.g. an odd host) still gets the server's verdict
  const one = linkPreview(text);
  return { links: one ? [text.trim()] : [], truncated: false, label: one };
}

/**
 * The save screen. Save is instant: the link goes into the outbox, the box clears, and the next link can be pasted
 * at once; the outbox sends in the background and the list below shows how each save went.
 */
export function SavePage({ shared, autoPaste }: { shared?: string; autoPaste?: boolean }) {
  const { libraries, library: current, displayName, email, provider } = useSession();
  const { items, box } = useOutbox();
  const writable = (libraries ?? []).filter((l) => canEdit(l));
  const last = lastChoice();
  const [text, setText] = useState(shared ?? '');
  const [libId, setLibId] = useState(() => canEdit(current) ? current!.id : writable.find((l) => l.id === last.library_id)?.id ?? writable[0]?.id ?? '');
  const [folder, setFolder] = useState(last.library_id === libId ? last.folder_id ?? '' : '');
  const [tags, setTags] = useState<Tag[]>(last.library_id === libId ? (last.tags as Tag[] | undefined) ?? [] : []);
  const [notes, setNotes] = useState('');
  const [open, setOpen] = useState(false);
  /** The saves the last press made: the button says "Saving…" and then "Saved" for them. */
  const [lastIds, setLastIds] = useState<string[]>([]);
  const [flashOn, setFlashOn] = useState(false);
  const [error, setError] = useState('');
  const [newTag, setNewTag] = useState(''); const [newKind, setNewKind] = useState<Tag['kind']>('hook');
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const flashTimer = useRef<number | undefined>(undefined);

  const folders = useLive(async () => (libId ? must(sb().from('folders').select('id, name').eq('library_id', libId).order('name')) : []) as Promise<{ id: string; name: string }[]>, [], libId, [libId]);
  const known = useLive(async () => (libId ? must(sb().from('tags').select('kind, name').eq('library_id', libId).in('kind', ['hook', 'format', 'product']).order('name').limit(300)) : []) as Promise<Tag[]>, [], libId, [libId]);
  const found = useMemo(() => describeBox(text), [text]);
  const pressed = saveState(items, lastIds);
  // The button's word goes once the last press is settled (or after 15 s at most); a new link in the box shows Save again
  useEffect(() => {
    if (!flashOn) return;
    clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setFlashOn(false), pressed.state === 'sending' ? 15000 : pressed.state === 'failed' ? 0 : 1400);
  }, [flashOn, pressed.state]);
  const flash = flashOn && !found.links.length ? pressed.label : '';

  async function paste() {
    setError('');
    try { const t = await readClipboard(); if (t) setText(t); else setError('Nothing is copied yet. Copy the video\'s link in the app first.'); }
    catch (e) { setError((e as Error).message); }
  }
  // A home screen shortcut ("Paste link") opens this screen; the paste still needs a tap on iPhone
  useEffect(() => { if (autoPaste && !/iPhone|iPad/.test(navigator.userAgent)) void paste().catch(() => {}); }, []);
  useEffect(() => () => clearTimeout(flashTimer.current), []);

  /** On focus, fills the empty box with a copied video link, only where the browser already allows reading the clipboard. Never waits long. */
  async function autoFill() {
    if (boxRef.current?.value.trim() || !navigator.clipboard?.readText || !navigator.permissions?.query) return;
    try {
      const perm = await orFallback(navigator.permissions.query({ name: 'clipboard-read' as PermissionName }), 300, null);
      if (perm?.state !== 'granted') return;
      const t = await orFallback(navigator.clipboard.readText(), 500, '');
      const links = extractVideoLinks(t).links;
      if (!links.length) return;
      const sig = links.join(' ');
      // Not the same copied link twice, and not one that's already in the list below
      if (sessionStorage.getItem(AUTO_PASTED) === sig || links.every((l) => items.some((i) => i.link === l))) return;
      sessionStorage.setItem(AUTO_PASTED, sig);
      setText((cur) => (cur.trim() ? cur : t.slice(0, 20000)));
    } catch { /* not allowed here: the Paste button still works */ }
  }

  const toggle = (t: Tag) => setTags((cur) => (cur.some((c) => c.kind === t.kind && c.name === t.name) ? cur.filter((c) => !(c.kind === t.kind && c.name === t.name)) : [...cur, t]));

  function save() {
    setError('');
    if (!found.links.length) return setError(/https?:\/\/|\w\.\w{2,}\//i.test(text) ? 'That is not a link to one TikTok, Instagram or YouTube video. Open the video and copy its own link (creators go in Competitors).' : 'Paste a TikTok, Instagram or YouTube video link first.');
    if (!libId) return setError('You can only view your libraries. Ask the owner to make you an editor.');
    const via = isStandalone() ? 'app' : 'web';
    const details = open ? { folder_id: folder || null, notes: notes.trim() || undefined, tags } : {};
    // The row shows "Saving…" at once; the outbox sends it straight away (and keeps it if there's no connection)
    const ids = box.add(found.links.map((link) => ({
      link,
      req: { text: link, library_id: libId, saved_via: shared && shared.includes(link) ? 'share' : via, ...details },
    })));
    rememberChoice({ library_id: libId, folder_id: folder || undefined, tags });
    setText(''); setNotes('');
    setLastIds(ids); setFlashOn(true);
    boxRef.current?.focus();
  }

  if (!writable.length) return <div className="page page-narrow"><Notice kind="info">You can only view the libraries you're in, so saving is off. Ask an owner to make you an editor.</Notice></div>;

  const many = found.links.length > 1;
  return (
    <div className="page page-narrow save-page">
      <header className="page-head"><div><h1>Save a video</h1><p className="muted">Paste one link or many. Saving is instant; paste the next one right away.</p></div></header>
      <p className="saving-to save-who small">{savingLine({ libraryName: writable.find((l) => l.id === libId)?.name ?? null, name: displayName, email, provider })}</p>
      <div className="card stack">
        <Field label="Video link">
          <textarea ref={boxRef} className="textarea" rows={2} value={text} autoFocus={!shared && !('ontouchstart' in window)}
            onChange={(e) => setText(e.target.value)} onFocus={() => void autoFill()}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
              // Enter saves; Shift+Enter makes a new line; Ctrl/Cmd+Enter always saves
              if (!e.shiftKey || e.ctrlKey || e.metaKey) { e.preventDefault(); save(); }
            }}
            placeholder="Paste a link, or several (one per line)" aria-label="Video link" />
        </Field>
        <div className="row wrap">
          <button className="btn btn-secondary" onClick={paste}><ClipboardPaste /> Paste copied link</button>
          {found.label && <span className="badge badge-neutral" aria-live="polite">{found.label}</span>}
          <span className="grow" />
          <span className="faint small hide-phone"><kbd>Enter</kbd> saves · <kbd>Shift</kbd>+<kbd>Enter</kbd> new line</span>
        </div>
        {writable.length > 1 && (
          <Field label="Library">
            <select className="select" value={libId} onChange={(e) => { setLibId(e.target.value); setFolder(''); setTags([]); }}>
              {writable.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          </Field>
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
            <form className="row" onSubmit={(e) => { e.preventDefault(); const n = tagName(newTag); if (n) { toggle({ kind: newKind, name: n }); setNewTag(''); } }}>
              <select className="select w-auto" value={newKind} onChange={(e) => setNewKind(e.target.value as Tag['kind'])} aria-label="New tag type">
                <option value="hook">Hook</option><option value="format">Format</option><option value="product">Product</option>
              </select>
              <input className="input" value={newTag} onChange={(e) => setNewTag(e.target.value)} placeholder="New tag" aria-label="New tag" />
              <button className="btn btn-secondary" type="submit">Add</button>
            </form>
            <Field label="Note"><textarea className="textarea" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={5000} placeholder="Why it works, what to copy" /></Field>
          </div>
        )}
        <button className={`btn btn-primary btn-lg btn-block save-main ${flash ? 'btn-flash' : ''}`} disabled={!flash && !found.links.length} onClick={() => { if (found.links.length) save(); }} aria-live="polite">
          {flash ? <>{pressed.state === 'sending' ? <span className="spinner" aria-hidden /> : pressed.state === 'waiting' ? <Clock /> : <Check />} {flash}</> : <>{open ? <Check /> : <Inbox />} {many ? `Save ${found.links.length} videos` : open ? 'Save with details' : 'Save to Inbox'}</>}
        </button>
        {error && <Notice>{error}</Notice>}
      </div>
      <RecentSaves items={items} onRetry={(id) => box.retry(id)} onRemove={(id) => box.remove(id)} onClear={() => box.clearDone()} />
      <p className="faint small row"><WifiOff /> Saves made with no connection wait in this browser and go out by themselves when you're back online.</p>
      <p className="faint small row"><Mic /> Tip: after a save, record a voice note on why it works.</p>
    </div>
  );
}

/** What the Save button says about the last press: Saving… while it goes, then Saved (or that it waits for a connection). */
export function saveState(items: OutboxItem[], ids: string[]): { state: 'none' | 'sending' | 'done' | 'waiting' | 'failed'; label: string } {
  const mine = items.filter((i) => ids.includes(i.id));
  if (!mine.length) return { state: 'none', label: '' };
  const n = mine.length;
  if (mine.some((i) => i.status === 'sending')) return { state: 'sending', label: n > 1 ? `Saving ${n}…` : 'Saving…' };
  if (mine.some((i) => i.status === 'waiting')) return { state: 'waiting', label: 'Will send by itself' };
  if (mine.every(isDone)) return { state: 'done', label: n > 1 ? `${n} saved` : 'Saved' };
  if (mine.some(isPending)) return { state: 'sending', label: 'Saving…' };
  return { state: 'failed', label: '' };
}

/** One line of the outbox list: what it says about the save. */
export function outboxLine(i: OutboxItem): { tone: 'busy' | 'ok' | 'info' | 'wait' | 'err'; text: string } {
  switch (i.status) {
    case 'sending': return { tone: 'busy', text: 'Saving…' };
    case 'waiting': return { tone: 'wait', text: `Will retry by itself${i.error ? ` · ${i.error}` : ''}` };
    case 'saved': return { tone: 'ok', text: i.result?.message ?? 'Saved' };
    case 'exists': return { tone: 'info', text: i.result?.message ?? 'Already in the library' };
    default: return { tone: 'err', text: i.error ?? 'Saving failed' };
  }
}

/** The outbox, newest first: sending, saved, already in the library, or failed with Retry. */
export function RecentSaves({ items, onRetry, onRemove, onClear }: { items: OutboxItem[]; onRetry: (id: string) => void; onRemove: (id: string) => void; onClear: () => void }) {
  const list = useMemo(() => [...items].sort((a, b) => b.createdAt - a.createdAt).slice(0, 30), [items]);
  const newestSaved = list.find((i) => i.status === 'saved');
  if (!list.length) return null;
  const icon = { busy: <span className="spinner" aria-hidden />, ok: <Check aria-hidden />, info: <Info aria-hidden />, wait: <Clock aria-hidden />, err: <AlertCircle aria-hidden /> };
  return (
    <section className="card stack-sm recent-saves" aria-label="Recent saves">
      <div className="row-between"><h2>Recent saves</h2>{list.some(isDone) && <button className="btn btn-ghost btn-sm" onClick={onClear}>Clear finished</button>}</div>
      <ul className="outbox-list" aria-live="polite">
        {list.map((i) => {
          const line = outboxLine(i);
          return (
            <li key={i.id} className={`outbox-item tone-${line.tone}`}>
              <span className="outbox-icon">{icon[line.tone]}</span>
              <div className="grow stack-xs" style={{ minWidth: 0 }}>
                <span className="ellipsis small outbox-link" title={i.link}>{linkLabel(i.link)}</span>
                <span className="small outbox-text">{line.text}</span>
                {i.id === newestSaved?.id && i.result && (
                  <div className="row wrap" style={{ marginTop: 4 }}>
                    <SuggestTags videoId={i.result.video_id} libraryId={i.result.library_id} />
                    <VoiceRecorder libraryId={i.result.library_id} videoId={i.result.video_id} compact />
                  </div>
                )}
              </div>
              <div className="row-xs outbox-actions">
                {i.result && <button className="btn btn-ghost btn-sm" onClick={() => go(`video/${i.result!.video_id}`)}><ExternalLink /> Open</button>}
                {(i.status === 'failed' || i.status === 'waiting') && <button className="btn btn-secondary btn-sm" onClick={() => onRetry(i.id)}><RotateCcw /> {i.status === 'waiting' ? 'Retry now' : 'Retry'}</button>}
                {i.status !== 'sending' && <button className="btn btn-ghost btn-sm btn-icon" onClick={() => onRemove(i.id)} aria-label={i.status === 'waiting' ? 'Cancel this save' : 'Remove from this list'} title={i.status === 'waiting' ? 'Cancel this save' : 'Remove from this list'}><X /></button>}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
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
      if (error || !data) { toast('Tag suggestions failed', 'error'); break; }
      if (data.suggestions?.length || !/no title/.test(data.note ?? '')) { setList(data.suggestions ?? []); if (data.note) toast(aiErrorMessage(data.note, data.code), data.code === 'ai_busy' ? 'error' : 'info'); break; }
      await new Promise((r) => setTimeout(r, 1500));
      if (i === 3) { setList([]); toast('No title or caption yet, so no suggestions. Try again in a minute.'); }
    }
    setBusy(false);
  }
  async function add(t: { kind: string; name: string }) {
    const tag = await sb().from('tags').upsert({ library_id: libraryId, kind: t.kind, name: tagName(t.name) }, { onConflict: 'library_id,kind,name' }).select('id').single();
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
