import { useState } from 'react';
import { Trash2, Copy, Clapperboard, FlaskConical, Send } from 'lucide-react';
import { sb } from '../lib/client';
import { useLive, must } from '../lib/data';
import { createIdea, editItem, moveItem, withAngle, POST_PLATFORMS, type ItemValues, type Person, type PipelineItem, type PostPlatform } from '../lib/pipeline';
import { asAssist, assistText } from '../lib/assist';
import { hookTests, spokenText, withScript } from '../lib/make';
import { addDays, localDate } from '../lib/dates';
import { STAGES, type Stage } from '../lib/model';
import { go } from '../lib/router';
import { Field, Modal, useDialog, useToast } from '../ui/kit';
import { AssistView, copyText } from './Assist';
import { FilmScreen } from './Film';
import { PostPack } from './PostPack';

/** Create (item = null) or edit a pipeline item: stage, date, owner, product, hook, where it gets posted (and whether it was), notes and any AI script. */
export function ItemModal({ item: given, libraryId, people, canEdit, defaults, heading, onClose, onSaved }: {
  item: PipelineItem | null; libraryId: string; people: Person[]; canEdit: boolean;
  defaults?: { stage?: Stage; due_date?: string; title?: string; hook?: string | null; angle?: string | null; video_id?: string | null; product_id?: string | null; assignee_id?: string | null };
  /** Shown as the dialog's title for a new item ("Save idea" from a video). */
  heading?: string;
  onClose: () => void; onSaved: () => void;
}) {
  const [item, setItem] = useState(given); // Film and Post it save on their own: the newest version of the idea
  const [tool, setTool] = useState<'film' | 'post' | null>(null);
  const toast = useToast();
  const dialog = useDialog();
  const products = useLive(async () => must(sb().from('products').select('id, name').eq('library_id', libraryId).order('name')) as Promise<{ id: string; name: string }[]>, [], libraryId);
  const [title, setTitle] = useState(item?.title ?? defaults?.title ?? '');
  const [due, setDue] = useState(item?.due_date ?? defaults?.due_date ?? '');
  const [stage, setStage] = useState<Stage>(item?.stage ?? defaults?.stage ?? 'saved');
  const [assignee, setAssignee] = useState(item?.assignee_id ?? defaults?.assignee_id ?? '');
  const [productId, setProductId] = useState(item?.product_id ?? defaults?.product_id ?? '');
  const [hook, setHook] = useState(item?.hook ?? defaults?.hook ?? '');
  const [angle, setAngle] = useState(item?.angle ?? defaults?.angle ?? '');
  const [notes, setNotes] = useState(item?.notes ?? '');
  const [platforms, setPlatforms] = useState<PostPlatform[]>(item?.platforms ?? []);
  const [posted, setPosted] = useState<Partial<Record<PostPlatform, boolean>>>(item?.repurpose ?? {});
  const [busy, setBusy] = useState(false);
  const script = asAssist(item?.script);
  const today = localDate();

  const togglePlatform = (p: PostPlatform) => setPlatforms((cur) => (cur.includes(p) ? cur.filter((x) => x !== p) : POST_PLATFORMS.map((x) => x.id).filter((x) => x === p || cur.includes(x))));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    try {
      // The checklist only keeps platforms the idea is still meant for
      const repurpose = Object.fromEntries(platforms.filter((p) => posted[p]).map((p) => [p, true]));
      const values = { title: title.trim().slice(0, 200), due_date: due || null, assignee_id: assignee || null, product_id: productId || null,
        hook: hook.trim().slice(0, 500) || null, ...withAngle(angle, item?.angle), notes: notes.trim().slice(0, 5000) || null, platforms, repurpose };
      if (item) {
        await editItem(item, values);
        if (stage !== item.stage) {
          const { error } = await sb().rpc('move_pipeline_item', { item: item.id, new_stage: stage, new_due: values.due_date, expected_version: item.version + 1 });
          if (error) throw new Error(error.message);
        }
      } else {
        const { error } = await sb().from('pipeline_items').insert({ library_id: libraryId, stage, video_id: defaults?.video_id ?? null, ...values });
        if (error) throw new Error(error.message);
      }
      toast(item ? 'Saved' : 'Added');
      onSaved(); onClose();
    } catch (err) { toast((err as Error).message, 'error'); onSaved(); } finally { setBusy(false); }
  }
  /** Saves only these fields now (from Film or Post it); the rest of the form stays as typed. */
  async function keep(values: ItemValues) {
    if (!item) return;
    try { await editItem(item, values); setItem({ ...item, ...values, version: item.version + 1 } as PipelineItem); onSaved(); }
    catch (err) { toast((err as Error).message, 'error'); onSaved(); throw err; }
  }
  async function markPosted(p: PostPlatform, done: boolean) {
    if (!item) return;
    const plan = item.platforms.includes(p) ? item.platforms : [...item.platforms, p];
    const repurpose = { ...item.repurpose, [p]: done };
    await keep({ platforms: plan, repurpose });
    setPlatforms(plan); setPosted(repurpose);
    if (!done || item.stage === 'posted' || !plan.every((x) => repurpose[x])) return;
    // Posted everywhere it was meant for: the card moves by itself
    try { const version = await moveItem({ id: item.id, version: item.version + 1 }, 'posted', item.due_date); setItem((i) => i && { ...i, stage: 'posted', version }); setStage('posted'); toast('Posted everywhere. Moved to Posted.'); onSaved(); }
    catch (err) { toast((err as Error).message, 'error'); }
  }
  const tests = item && canEdit ? hookTests({ title: item.title, script: item.script, hook }) : [];
  async function testHooks() {
    if (!item) return;
    setBusy(true);
    try {
      for (const t of tests) await createIdea(libraryId, { title: t.title, hook: t.hook, script: t.script as unknown as Record<string, unknown>, video_id: item.video_id, product_id: productId || null, platforms, stage: 'scripted', due_date: due || null, assignee_id: assignee || null, ...withAngle(angle) });
      toast(`Added ${tests.length} ${tests.length === 1 ? 'idea' : 'ideas'}, one for each other hook`);
    } catch (err) { toast((err as Error).message, 'error'); } finally { setBusy(false); onSaved(); }
  }
  async function remove() {
    if (!item || !(await dialog.confirm({ title: 'Delete this idea?', text: 'This cannot be undone.', ok: 'Delete', danger: true }))) return;
    const { error } = await sb().from('pipeline_items').delete().eq('id', item.id);
    if (error) toast(error.message, 'error'); else { toast('Item deleted'); onSaved(); onClose(); }
  }

  return (<>
    <Modal title={item ? 'Edit idea' : heading ?? 'New idea'} onClose={onClose}>
      <form className="stack" onSubmit={save}>
        {item && (
          <div className="row wrap make-tools">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setTool('film')} title="Read your script from the screen while you film"><Clapperboard /> Film</button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setTool('post')} title="Caption and hashtags for each platform, ready to paste"><Send /> Post it</button>
            {tests.length > 0 && <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void testHooks()} title="Adds one idea for each other hook, to post the same video with different openings"><FlaskConical /> Test {tests.length === 1 ? 'the other hook' : `the other ${tests.length} hooks`}</button>}
          </div>
        )}
        <Field label="Title"><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} disabled={!canEdit} maxLength={200} autoFocus placeholder="Remake: 3 gadgets under $20" /></Field>
        <div className="grid-2">
          <Field label="Stage">
            <select className="select" value={stage} onChange={(e) => setStage(e.target.value as Stage)} disabled={!canEdit}>{STAGES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select>
          </Field>
          <Field label="Due date"><input className="input" type="date" value={due} onChange={(e) => setDue(e.target.value)} disabled={!canEdit} /></Field>
        </div>
        {canEdit && (
          <div className="row wrap quick-dates" aria-label="Quick dates">
            <button type="button" className="chip chip-toggle" aria-pressed={due === today} onClick={() => setDue(today)}>Today</button>
            <button type="button" className="chip chip-toggle" aria-pressed={due === addDays(today, 1)} onClick={() => setDue(addDays(today, 1))}>Tomorrow</button>
            {due && <button type="button" className="chip" onClick={() => setDue(addDays(due, 1))}>+1 day</button>}
            <button type="button" className="chip" onClick={() => setDue(addDays(due || today, 7))}>+1 week</button>
            {due && <button type="button" className="chip" onClick={() => setDue('')}>No date</button>}
          </div>
        )}
        <div className="grid-2">
          <Field label="Assigned to">
            <select className="select" value={assignee} onChange={(e) => setAssignee(e.target.value)} disabled={!canEdit}>
              <option value="">Nobody</option>{people.filter((p) => p.role !== 'viewer').map((p) => <option key={p.user_id} value={p.user_id}>{p.display_name}</option>)}
            </select>
          </Field>
          <Field label="Product">
            <select className="select" value={productId} onChange={(e) => setProductId(e.target.value)} disabled={!canEdit}>
              <option value="">None</option>{products.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Angle" hint="Your take: who it's for and why they'd buy (e.g. dorm students on a budget)">
          <input className="input" value={angle} onChange={(e) => setAngle(e.target.value)} disabled={!canEdit} maxLength={500} placeholder="The angle you'll take" />
        </Field>
        <Field label="Hook"><input className="input" value={hook} onChange={(e) => setHook(e.target.value)} disabled={!canEdit} maxLength={500} placeholder="The first line people hear" /></Field>
        <fieldset className="fieldset">
          <legend className="label">Post on, and tick when it's posted (TikTok → Reels → Shorts)</legend>
          <div className="repurpose">
            {POST_PLATFORMS.map((p) => (
              <div key={p.id} className={`repurpose-item ${platforms.includes(p.id) ? 'on' : ''}`}>
                <button type="button" className="chip chip-toggle" aria-pressed={platforms.includes(p.id)} onClick={() => togglePlatform(p.id)} disabled={!canEdit}>{p.label}</button>
                {platforms.includes(p.id) && (
                  <label className="check small"><input type="checkbox" checked={!!posted[p.id]} disabled={!canEdit} onChange={(e) => setPosted((x) => ({ ...x, [p.id]: e.target.checked }))} /> Posted</label>
                )}
              </div>
            ))}
          </div>
        </fieldset>
        <Field label="Notes"><textarea className="textarea" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} disabled={!canEdit} maxLength={5000} placeholder="Shots, sounds, which creator, links" /></Field>
        {script && (
          <details className="script-box" open={!item?.notes}>
            <summary>{script.kind === 'script' ? 'AI script' : 'Creator brief'}</summary>
            <AssistView r={script} />
            <button type="button" className="btn btn-ghost btn-sm" onClick={async () => toast((await copyText(assistText(script))) ? 'Copied' : 'Copy failed', 'info')}><Copy /> Copy</button>
          </details>
        )}
        <div className="row-between sheet-actions">
          <div className="row">
            {item?.video_id && <button type="button" className="btn btn-ghost btn-sm" onClick={() => { onClose(); go(`video/${item.video_id}`); }}>Open saved video</button>}
            {item && canEdit && <button type="button" className="btn btn-ghost btn-sm danger-text" onClick={remove}><Trash2 /> Delete</button>}
          </div>
          {canEdit && <button className="btn btn-primary" disabled={busy || !title.trim()}>{item ? 'Save' : heading ? 'Save idea' : 'Add'}</button>}
        </div>
      </form>
    </Modal>
    {tool === 'film' && item && <FilmScreen title={title || item.title} text={spokenText({ ...item, hook: hook.trim() || null, notes })} canEdit={canEdit} onClose={() => setTool(null)}
      onSave={(words) => keep({ script: withScript(item, { words }) })} />}
    {tool === 'post' && item && <PostPack item={item} canEdit={canEdit} onClose={() => setTool(null)} onSave={(put) => keep({ script: withScript(item, put) })} onPosted={markPosted} />}
  </>);
}
