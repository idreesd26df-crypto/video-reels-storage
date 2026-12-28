import { useState } from 'react';
import { Trash2, Copy, Clapperboard, CopyPlus, FlaskConical, Images, Send, UserPlus, X } from 'lucide-react';
import { sb } from '../lib/client';
import { useLive, must } from '../lib/data';
import { createIdea, editItem, loadSeries, moveItem, withAngle, POST_PLATFORMS, type ItemValues, type Person, type PipelineItem, type PostPlatform } from '../lib/pipeline';
import { asAssist, assistText } from '../lib/assist';
import { hookTests, spokenText, withScript } from '../lib/make';
import { another, freshShots, hasResult, isEpisode, KINDS, noPosts, stepsOf, toggleStep, type Kind, type Result, type StepId } from '../lib/work';
import { channelsOf, loadChannels, onChannels, platformLabel, postedOn } from '../lib/channels';
import { addDays, localDate } from '../lib/dates';
import { STAGES, type Stage } from '../lib/model';
import { go } from '../lib/router';
import { Field, Modal, useDialog, useToast } from '../ui/kit';
import { AssistView, copyText } from './Assist';
import { FilmScreen } from './Film';
import { PostPack } from './PostPack';
import { ShotList } from './ShotList';
import { GiveTask } from './Work';
import { AddedBy } from '../ui/added-by';
import { useSession } from '../lib/session';
import { canManage } from '../lib/team';

/** Create (item = null) or edit a pipeline item: stage, date, owner, product, its steps, hook, where it gets posted (and whether it was), how it did, notes and any AI script. */
export function ItemModal({ item: given, libraryId, people, canEdit, defaults, heading, onClose, onSaved }: {
  item: PipelineItem | null; libraryId: string; people: Person[]; canEdit: boolean;
  defaults?: { stage?: Stage; due_date?: string; title?: string; hook?: string | null; angle?: string | null; video_id?: string | null; product_id?: string | null; assignee_id?: string | null; kind?: Kind; series?: string | null };
  /** Shown as the dialog's title for a new item ("Save idea" from a video). */
  heading?: string;
  onClose: () => void; onSaved: () => void;
}) {
  const [item, setItem] = useState(given); // Film and Post it save on their own: the newest version of the idea
  const [tool, setTool] = useState<'film' | 'post' | 'shots' | 'give' | null>(null);
  const { library, userId } = useSession();
  const toast = useToast();
  const dialog = useDialog();
  const products = useLive(async () => must(sb().from('products').select('id, name').eq('library_id', libraryId).order('name')) as Promise<{ id: string; name: string }[]>, [], libraryId);
  const seriesNames = useLive(() => loadSeries(libraryId), [], libraryId);
  const channels = useLive(() => loadChannels(libraryId), [], libraryId);
  const mine = channels.data ?? [];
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
  const [kind, setKind] = useState<Kind>(item?.kind ?? defaults?.kind ?? 'content');
  const [series, setSeries] = useState(item?.series ?? defaults?.series ?? '');
  const [goes, setGoes] = useState(item?.work.channels ?? {});
  const [ticked, setTicked] = useState<StepId[]>(item?.work.done ?? []);
  const [res, setRes] = useState(() => { const r = item?.work.result; return { link: r?.link ?? '', views: String(r?.views ?? ''), spend: String(r?.spend ?? ''), sales: String(r?.sales ?? '') }; });
  const [busy, setBusy] = useState(false);
  const steps = stepsOf({ kind, stage, work: { done: ticked } });
  const script = asAssist(item?.script);
  const today = localDate();

  const onIt = channelsOf({ work: { channels: goes } }, mine);
  const going = { work: { channels: goes }, platforms, repurpose: posted };
  const setGoing = (g: Pick<PipelineItem, 'work' | 'platforms' | 'repurpose'>) => { setGoes(g.work.channels ?? {}); setPlatforms(g.platforms); setPosted(g.repurpose); };
  const togglePlatform = (p: PostPlatform) => {
    if (!platforms.includes(p)) return setPlatforms(POST_PLATFORMS.map((x) => x.id).filter((x) => x === p || platforms.includes(x)));
    const left = onChannels(going, onIt.filter((c) => c.platform !== p).map((c) => c.id), mine);
    setGoing({ ...left, platforms: left.platforms.filter((x) => x !== p) });
  };

  const num = (t: string) => { const n = Number(t.replace(/[\s,]/g, '')); return t.trim() && Number.isFinite(n) && n >= 0 ? n : undefined; };
  const link = res.link.trim();
  const badResult = (['views', 'spend', 'sales'] as const).some((k) => res[k].trim() && num(res[k]) === undefined) || (!!link && !/^https?:\/\/\S+$/i.test(link));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    if (badResult) return toast('Check the results: the link must start with https:// and the rest must be numbers', 'error');
    setBusy(true);
    try {
      // The checklist only keeps platforms the idea is still meant for
      const repurpose = Object.fromEntries(platforms.filter((p) => posted[p]).map((p) => [p, true]));
      const result: Result = JSON.parse(JSON.stringify({ link: link.slice(0, 1000) || undefined, views: num(res.views), spend: num(res.spend), sales: num(res.sales) }));
      const values = { kind, series: series.trim().slice(0, 120) || null, work: { ...item?.work, done: ticked, result, channels: goes }, title: title.trim().slice(0, 200), due_date: due || null, assignee_id: assignee || null, product_id: productId || null,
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
    await markGoing({ work: item.work, platforms: item.platforms.includes(p) ? item.platforms : [...item.platforms, p], repurpose: { ...item.repurpose, [p]: done } }, done);
  }
  async function markGoing(g: Pick<PipelineItem, 'work' | 'platforms' | 'repurpose'>, done: boolean) {
    if (!item) return;
    await keep(g);
    setGoing(g);
    if (!done || item.stage === 'posted' || !g.platforms.every((x) => g.repurpose[x])) return;
    // Posted everywhere it was meant for: the card moves by itself
    try { const version = await moveItem({ id: item.id, version: item.version + 1 }, 'posted', item.due_date); setItem((i) => i && { ...i, stage: 'posted', version }); setStage('posted'); toast('Posted everywhere. Moved to Posted.'); onSaved(); }
    catch (err) { toast((err as Error).message, 'error'); }
  }
  const tests = item && canEdit ? hookTests({ title: item.title, script: item.script, hook }) : [];
  async function testHooks() {
    if (!item) return;
    setBusy(true);
    try {
      for (const t of tests) await createIdea(libraryId, { title: t.title, hook: t.hook, script: t.script as unknown as Record<string, unknown>, video_id: item.video_id, product_id: productId || null, platforms, kind, series: series.trim() || null, work: { ...(item.work.look ? { look: item.work.look } : {}), ...freshShots(item.work), channels: noPosts(goes) }, stage: 'scripted', due_date: due || null, assignee_id: assignee || null, ...withAngle(angle) });
      toast(`Added ${tests.length} ${tests.length === 1 ? 'idea' : 'ideas'}, one for each other hook`);
    } catch (err) { toast((err as Error).message, 'error'); } finally { setBusy(false); onSaved(); }
  }
  async function makeAnother() {
    if (!item) return;
    setBusy(true);
    try {
      const same = item.series && isEpisode(item.title) ? await must(sb().from('pipeline_items').select('title').eq('library_id', libraryId).eq('series', item.series)) as { title: string }[] : [];
      const a = another(item, same.map((s) => s.title)); await createIdea(libraryId, a); toast(`Added "${a.title}"`);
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
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setTool('shots')} title="Each shot with its picture and clip prompt, for AI tools or to film from"><Images /> Shots{item.work.shots?.length ? ` (${item.work.shots.length})` : ''}</button>
            {canEdit && <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void makeAnother()} title="Adds a new idea with the same look, product and platforms"><CopyPlus /> {isEpisode(item.title) ? 'Next episode' : 'Make another'}</button>}
            {canManage(library) && <button type="button" className="btn btn-secondary btn-sm" onClick={() => setTool('give')} title="Give this idea, or one step of it, to someone"><UserPlus /> Give task</button>}
            {tests.length > 0 && <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void testHooks()} title="Adds one idea for each other hook, to post the same video with different openings"><FlaskConical /> Test {tests.length === 1 ? 'the other hook' : `the other ${tests.length} hooks`}</button>}
          </div>
        )}
        <Field label="Title"><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} disabled={!canEdit} maxLength={200} autoFocus placeholder="Remake: 3 gadgets under $20" /></Field>
        <div className="grid-2">
          <Field label="Type"><select className="select" value={kind} onChange={(e) => setKind(e.target.value as Kind)} disabled={!canEdit}>{KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}</select></Field>
          <Field label="Series or campaign"><input className="input" list="vl-series" value={series} onChange={(e) => setSeries(e.target.value)} disabled={!canEdit} maxLength={120} placeholder="None" /></Field>
          <datalist id="vl-series">{seriesNames.data?.map((s) => <option key={s} value={s} />)}</datalist>
        </div>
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
        <fieldset className="fieldset">
          <legend className="label">Steps ({steps.filter((s) => s.done).length} of {steps.length} done)</legend>
          <div className="step-list">
            {steps.map((s) => <label key={s.id} className="check small"><input type="checkbox" checked={s.done} disabled={!canEdit || stage === 'posted'}
              onChange={() => { const r = toggleStep({ kind, stage, work: { done: ticked } }, s.id); setTicked(r.done); setStage(r.stage); }} /> {s.label}</label>)}
          </div>
        </fieldset>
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
                {platforms.includes(p.id) && !onIt.some((c) => c.platform === p.id) && (
                  <label className="check small"><input type="checkbox" checked={!!posted[p.id]} disabled={!canEdit} onChange={(e) => setPosted((x) => ({ ...x, [p.id]: e.target.checked }))} /> Posted</label>
                )}
              </div>
            ))}
          </div>
          {mine.length > 0 && (<>
            {onIt.length > 0 && <div className="step-list">{onIt.map((c) => (
              <span key={c.id} className="row-xs"><label className="check small grow"><input type="checkbox" checked={!!goes[c.id]} disabled={!canEdit} onChange={(e) => setGoing(postedOn(going, c.id, e.target.checked, mine))} /> Posted on {c.name}</label>
                {canEdit && <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => setGoing(onChannels(going, onIt.filter((x) => x.id !== c.id).map((x) => x.id), mine))} aria-label={`Not on ${c.name}`}><X /></button>}</span>))}</div>}
            {canEdit && onIt.length < mine.length && <select className="select" value="" aria-label="Add a channel" onChange={(e) => setGoing(onChannels(going, [...onIt.map((c) => c.id), e.target.value], mine))}><option value="" disabled>Add a channel</option>{mine.filter((c) => !(c.id in goes)).map((c) => <option key={c.id} value={c.id}>{c.name} ({platformLabel(c.platform)})</option>)}</select>}
          </>)}
        </fieldset>
        {(stage === 'posted' || (item && hasResult(item))) && (
          <fieldset className="fieldset">
            <legend className="label">How it did</legend>
            <div className="result-fields">
              {([['views', 'Views'], ['spend', 'Ad spend'], ['sales', 'Sales']] as const).map(([k, label]) => <Field key={k} label={label}><input className="input" inputMode="decimal" value={res[k]} onChange={(e) => setRes({ ...res, [k]: e.target.value })} disabled={!canEdit} maxLength={15} /></Field>)}
            </div>
            <Field label="Link to your post"><input className="input" type="url" value={res.link} onChange={(e) => setRes({ ...res, link: e.target.value })} disabled={!canEdit} maxLength={1000} placeholder="https://" /></Field>
          </fieldset>
        )}
        <Field label="Notes"><textarea className="textarea" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} disabled={!canEdit} maxLength={5000} placeholder="Shots, sounds, which creator, links" /></Field>
        {script && (
          <details className="script-box" open={!item?.notes}>
            <summary>{script.kind === 'script' ? 'AI script' : 'Creator brief'}</summary>
            <AssistView r={script} />
            <button type="button" className="btn btn-ghost btn-sm" onClick={async () => toast((await copyText(assistText(script))) ? 'Copied' : 'Copy failed', 'info')}><Copy /> Copy</button>
          </details>
        )}
        {item && <AddedBy lib={libraryId} by={item.added_by} at={item.created_at} />}
        <div className="row-between sheet-actions">
          <div className="row">
            {item?.video_id && <button type="button" className="btn btn-ghost btn-sm" onClick={() => { onClose(); go(`video/${item.video_id}`); }}>Open saved video</button>}
            {item && canEdit && (!library?.areas || item.added_by === userId) && <button type="button" className="btn btn-ghost btn-sm danger-text" onClick={remove}><Trash2 /> Delete</button>}
          </div>
          {canEdit && <button className="btn btn-primary" disabled={busy || !title.trim()}>{item ? 'Save' : heading ? 'Save idea' : 'Add'}</button>}
        </div>
      </form>
    </Modal>
    {tool === 'film' && item && <FilmScreen title={title || item.title} text={spokenText({ ...item, hook: hook.trim() || null, notes })} canEdit={canEdit} onClose={() => setTool(null)}
      onSave={(words) => keep({ script: withScript(item, { words }) })} />}
    {tool === 'give' && item && <GiveTask libraryId={libraryId} items={[item]} people={people} onClose={() => setTool(null)} onSaved={onSaved} />}
    {tool === 'shots' && item && <ShotList item={{ ...item, title: title || item.title, kind, series: series.trim() || null, hook: hook.trim() || null, angle, notes }} libraryId={libraryId} product={products.data?.find((p) => p.id === productId)?.name} canEdit={canEdit} onClose={() => setTool(null)}
      onSave={(put) => keep({ work: { ...item.work, ...put } })} onOthers={onSaved} />}
    {tool === 'post' && item && <PostPack item={item} channels={channelsOf(item, mine)} canEdit={canEdit} onClose={() => setTool(null)} onSave={(put) => keep({ script: withScript(item, put) })} onPosted={markPosted} onPostedOn={(id, done) => markGoing(postedOn(item, id, done, mine), done)} />}
  </>);
}
