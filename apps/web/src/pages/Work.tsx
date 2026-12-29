import { useEffect, useMemo, useState } from 'react';
import { BellRing, Check, ClipboardCheck, Copy, ExternalLink, Pencil, Plus, Send, Trash2, Undo2 } from 'lucide-react';
import { formatCount } from '@vl/core';
import { sb } from '../lib/client';
import { useLive, must } from '../lib/data';
import { addDays, localDate } from '../lib/dates';
import { spokenText } from '../lib/make';
import { timeAgo } from '../lib/model';
import { alertOffer, currentPush, enablePush, isIos, isStandalone, pushSupported, serverConfig } from '../lib/phone';
import { loadPeople, type Person, type PipelineItem } from '../lib/pipeline';
import { useSession } from '../lib/session';
import { canManage, giveTasks, isLate, loadItem, loadTasks, myWork, onTime, reviewTask, submitTask, teamResults, tell, type Task } from '../lib/team';
import { kindOf, shotsText, stepLabel, stepsOf, type StepId } from '../lib/work';
import { Avatar, Empty, Field, Modal, Notice, SkeletonRows, useDialog, useToast } from '../ui/kit';
import { copyText } from './Assist';
import { day } from './BulkAdd';

const STATUS = { todo: 'To do', submitted: 'Waiting for approval', changes: 'Sent back', done: 'Approved' } as const;
type Tab = 'mine' | 'review' | 'all' | 'results';

/** What each person has to do, what they handed in, and how the team is doing. */
export function WorkPage() {
  const { library, userId } = useSession();
  const lib = library!;
  const boss = canManage(lib), whole = !lib.areas;
  const tasks = useLive(() => loadTasks(lib.id), ['tasks'], lib.id);
  const people = useLive(() => loadPeople(lib.id), ['library_members'], lib.id);
  const all = tasks.data ?? [];
  const review = all.filter((t) => t.status === 'submitted').sort((a, b) => (a.submitted_at ?? '').localeCompare(b.submitted_at ?? ''));
  const mine = myWork(all, userId);
  const [tab, setTab] = useState<Tab | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [giving, setGiving] = useState(false);
  const [f, setF] = useState({ who: '', status: 'open' });
  // Someone who runs the work lands on what waits for them
  const shown: Tab = tab ?? (boss && !mine.some((g) => g.id !== 'done') ? (review.length ? 'review' : 'all') : 'mine');
  const name = (id: string | null) => people.data?.find((p) => p.user_id === id)?.display_name ?? 'someone who left';
  const list = all.filter((t) => (!f.who || t.assignee_id === f.who) && (f.status === '' || (f.status === 'open' ? t.status !== 'done' : f.status === 'late' ? isLate(t) : t.status === f.status)));
  const task = all.find((t) => t.id === open);
  const row = (t: Task, who: boolean) => <TaskRow key={t.id} t={t} who={who ? name(t.assignee_id) : null} onOpen={() => setOpen(t.id)} />;
  const mineOpen = mine.filter((g) => g.id !== 'done' && g.id !== 'waiting').reduce((n, g) => n + g.tasks.length, 0);

  return (
    <div className="page">
      <header className="page-head"><div><h1>Work</h1><p className="muted">{boss ? 'Give out tasks, check what comes in and see how everyone is doing.' : 'Your tasks: open one, do it, and hand it in with a link.'}</p></div>
        {boss && <button className="btn btn-primary" onClick={() => setGiving(true)}><Plus /> New task</button>}</header>
      <TaskAlerts />
      {whole && (
        <div className="segmented work-tabs" role="radiogroup" aria-label="View">
          <button role="radio" aria-checked={shown === 'mine'} onClick={() => setTab('mine')}>Mine{mineOpen ? ` (${mineOpen})` : ''}</button>
          {boss && <button role="radio" aria-checked={shown === 'review'} onClick={() => setTab('review')}>To approve{review.length ? ` (${review.length})` : ''}</button>}
          <button role="radio" aria-checked={shown === 'all'} onClick={() => setTab('all')}>Everyone</button>
          {boss && <button role="radio" aria-checked={shown === 'results'} onClick={() => setTab('results')}>Results</button>}
        </div>
      )}
      {tasks.error && <Notice>{tasks.error}</Notice>}
      {!tasks.data && !tasks.error ? <SkeletonRows rows={4} height={60} /> : tasks.data && (<>
        {shown === 'mine' && (mine.length === 0 ? <Empty icon={<ClipboardCheck />} title="Nothing for you right now">{boss ? 'Give a task to someone, or to yourself, with New task or from any idea in the Pipeline.' : 'A task given to you shows here, with everything you need for it.'}</Empty>
          : mine.map((g) => <section key={g.id} className="card work-group" aria-label={g.label}><h2 className="row">{g.label} <span className="count">{g.tasks.length}</span></h2><ul>{g.tasks.map((t) => row(t, false))}</ul></section>))}
        {shown === 'review' && (review.length === 0 ? <Empty icon={<Check />} title="Nothing to approve">Work that comes in shows here, the longest waiting first.</Empty>
          : <section className="card work-group"><ul>{review.map((t) => row(t, true))}</ul></section>)}
        {shown === 'all' && (<>
          <div className="row wrap">
            <select className="select w-auto" value={f.who} onChange={(e) => setF({ ...f, who: e.target.value })} aria-label="Person"><option value="">Everyone</option>{people.data?.map((p) => <option key={p.user_id} value={p.user_id}>{p.display_name}</option>)}</select>
            <select className="select w-auto" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })} aria-label="Status"><option value="open">Not finished</option><option value="late">Late</option><option value="todo">To do</option><option value="submitted">Waiting for approval</option><option value="changes">Sent back</option><option value="done">Approved</option><option value="">All</option></select>
          </div>
          {list.length === 0 ? <Empty icon={<ClipboardCheck />} title={all.length ? 'No tasks match' : 'No tasks yet'}>{boss && !all.length ? 'Give one with New task, or select ideas in the Pipeline and press Give task.' : undefined}</Empty>
            : <section className="card work-group"><ul>{list.slice(0, 300).map((t) => row(t, true))}</ul>{list.length > 300 && <p className="small faint">The first 300 of {list.length}. Pick a person to see fewer.</p>}</section>}
        </>)}
        {shown === 'results' && <TeamResults tasks={all} name={name} libraryId={lib.id} onWho={(who) => { setF({ who, status: '' }); setTab('all'); }} />}
      </>)}
      {task && <TaskSheet key={`${task.id}-${task.status}-${task.sent_back}`} t={task} me={userId} boss={boss} people={people.data ?? []} name={name} onClose={() => setOpen(null)} onSaved={() => void tasks.reload()} />}
      {giving && <GiveTask libraryId={lib.id} items={[]} people={people.data ?? []} onClose={() => setGiving(false)} onSaved={() => void tasks.reload()} />}
    </div>
  );
}

/** Offers alerts on this device, so a new task is seen with the app closed. Gone once they are on. */
function TaskAlerts() {
  const toast = useToast();
  const [offer, setOffer] = useState<ReturnType<typeof alertOffer>>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    void Promise.all([serverConfig(), currentPush()]).then(([c, p]) => { if (live) setOffer(alertOffer({ ready: !!c.vapidPublicKey, supported: pushSupported(), ios: isIos(), installed: isStandalone(), on: p.on })); }).catch(() => {});
    return () => { live = false; };
  }, []);
  async function turnOn() {
    setBusy(true);
    try { await enablePush(false); setOffer(null); toast('Task alerts are on for this device'); } catch (e) { toast((e as Error).message, 'error'); }
    setBusy(false);
  }
  if (!offer) return null;
  return (
    <section className="card row-between wrap" aria-label="Task alerts">
      <span className="row"><BellRing aria-hidden style={{ flex: 'none' }} /> {offer === 'button' ? 'Get told about your tasks, even when the app is closed.' : 'To get told about your tasks: in Safari tap Share, then Add to Home Screen, and open the app from there.'}</span>
      {offer === 'button' && <button className="btn btn-secondary" disabled={busy} onClick={turnOn}>Turn on task alerts</button>}
    </section>
  );
}

function TaskRow({ t, who, onOpen }: { t: Task; who: string | null; onOpen: () => void }) {
  const late = isLate(t);
  return (
    <li>
      {who && <Avatar name={who} title={who} />}
      <button className="next-open" onClick={onOpen}><span className="next-title">{t.title}</span>
        <span className="small faint">{[who, t.step && stepLabel(t.step), t.status === 'submitted' && t.submitted_at ? `handed in ${timeAgo(t.submitted_at)}` : t.due && `due ${day(t.due)}`].filter(Boolean).join(' · ')}{late && <span className="danger-text"> · late</span>}</span>
        {t.status === 'changes' && t.feedback && <span className="small warning-text">{t.feedback}</span>}</button>
      <span className={`badge task-${t.status}`}>{STATUS[t.status]}</span>
    </li>
  );
}

const safe = (url: string | null | undefined) => (url && /^https?:\/\//i.test(url) ? url : null);

/** One task: what it is about, handing it in, and approving it or sending it back. */
function TaskSheet({ t, me, boss, people, name, onClose, onSaved }: { t: Task; me: string; boss: boolean; people: Person[]; name: (id: string | null) => string; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const dialog = useDialog();
  const idea = useLive(() => (t.item_id ? loadItem(t.item_id) : Promise.resolve(null)), [], null, [t.item_id]);
  const [link, setLink] = useState(t.link ?? ''); const [note, setNote] = useState(t.note ?? ''); const [say, setSay] = useState('');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const mine = t.assignee_id === me;
  const url = link.trim() && !/^https?:\/\//i.test(link.trim()) ? `https://${link.trim()}` : link.trim();
  async function run(f: () => Promise<void>, done: string, close = true) {
    setBusy(true);
    try { await f(); toast(done); onSaved(); if (close) onClose(); } catch (e) { toast((e as Error).message, 'error'); onSaved(); } finally { setBusy(false); }
  }
  async function remove() {
    if (!(await dialog.confirm({ title: 'Delete this task?', text: 'What was handed in for it goes too. This cannot be undone.', ok: 'Delete', danger: true }))) return;
    await run(async () => { await must(sb().from('tasks').delete().eq('id', t.id)); }, 'Task deleted');
  }
  if (editing) return <EditTask t={t} people={people} onClose={() => setEditing(false)} onSaved={() => { onSaved(); setEditing(false); }} />;
  return (
    <Modal title={t.title} onClose={onClose}>
      <div className="stack">
        <div className="row wrap small muted"><span className={`badge task-${t.status}`}>{STATUS[t.status]}</span>
          <span>{[mine ? null : `For ${name(t.assignee_id)}`, t.created_by && `from ${t.created_by === me ? 'you' : name(t.created_by)}`, t.step && stepLabel(t.step), t.due && `due ${day(t.due)}`].filter(Boolean).join(' · ')}{isLate(t) && <span className="danger-text"> · late</span>}</span></div>
        {t.details && <p className="prewrap">{t.details}</p>}
        {t.feedback && <Notice kind={t.status === 'changes' ? 'warning' : 'info'}><strong>{t.status === 'done' ? 'Comment' : 'What to change'}:</strong> {t.feedback}</Notice>}
        {t.item_id && (idea.data ? <IdeaBrief it={idea.data} /> : !idea.loaded && <SkeletonRows rows={2} />)}
        {(t.link || t.note) && (!mine || t.status !== 'changes') && (
          <section className="fieldset stack-sm"><span className="label">Handed in{t.submitted_at ? ` ${timeAgo(t.submitted_at)}` : ''}{!onTime(t) ? ' (late)' : ''}</span>
            {safe(t.link) && <a className="btn btn-secondary" href={safe(t.link)!} target="_blank" rel="noopener noreferrer"><ExternalLink /> Open the work</a>}
            {t.note && <p className="small prewrap">{t.note}</p>}</section>
        )}
        {mine && t.status !== 'done' && (
          <form className="fieldset stack-sm" onSubmit={(e) => { e.preventDefault(); void run(() => submitTask(t.id, url, note), 'Handed in'); }}>
            <Field label="Link to your work" hint="Upload the file to Google Drive, Dropbox or similar, let anyone with the link view it, and paste the link"><input className="input" type="text" inputMode="url" value={link} onChange={(e) => setLink(e.target.value)} maxLength={2000} placeholder="https://drive.google.com/…" /></Field>
            <Field label="Note"><textarea className="textarea" rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={4000} placeholder="Anything to know about it" /></Field>
            <div className="row-end"><button className="btn btn-primary" disabled={busy || (!link.trim() && !note.trim())}><Send /> {t.status === 'submitted' ? 'Hand in again' : 'Hand in'}</button></div>
          </form>
        )}
        {boss && t.status === 'submitted' && (
          <section className="fieldset stack-sm">
            <Field label="Comment" hint="Needed when you send it back"><textarea className="textarea" rows={2} value={say} onChange={(e) => setSay(e.target.value)} maxLength={4000} placeholder="What is good, or what to change" /></Field>
            <div className="row-end"><button className="btn btn-secondary" disabled={busy || !say.trim()} onClick={() => void run(() => reviewTask(t, false, say), 'Sent back')}><Undo2 /> Send back</button>
              <button className="btn btn-primary" disabled={busy} onClick={() => void run(() => reviewTask(t, true, say), 'Approved')}><Check /> Approve</button></div>
          </section>
        )}
        {boss && <div className="row"><button className="btn btn-ghost btn-sm" onClick={() => setEditing(true)}><Pencil /> Change task</button><button className="btn btn-ghost btn-sm danger-text" onClick={() => void remove()}><Trash2 /> Delete</button></div>}
      </div>
    </Modal>
  );
}

/** Everything about the idea a task belongs to, to read and copy. */
function IdeaBrief({ it }: { it: PipelineItem & { products: { name: string; url: string | null } | null } }) {
  const toast = useToast();
  const words = spokenText(it), shots = it.work.shots?.length ? shotsText(it.title, it.work.shots, it.work.look) : '';
  const copy = async (text: string) => toast((await copyText(text)) ? 'Copied' : 'Copy failed', 'info');
  const saved = safe(it.videos?.url), shop = safe(it.products?.url);
  return (
    <section className="fieldset stack-sm" aria-label="The idea">
      <div><strong>{it.title}</strong><p className="small faint">{[kindOf(it.kind).label, it.series, it.products?.name].filter(Boolean).join(' · ')}</p></div>
      {it.hook && <p className="small"><span className="faint">Opening line: </span>“{it.hook}”</p>}
      {it.angle && <p className="small"><span className="faint">Angle: </span>{it.angle}</p>}
      {words && <details><summary className="small">Script</summary><p className="small prewrap">{words}</p><button className="btn btn-ghost btn-sm" onClick={() => void copy(words)}><Copy /> Copy script</button></details>}
      {shots && <details><summary className="small">Shots and prompts ({it.work.shots!.length})</summary><p className="small prewrap">{shots}</p><button className="btn btn-ghost btn-sm" onClick={() => void copy(shots)}><Copy /> Copy shots</button></details>}
      {it.notes && <p className="small prewrap">{it.notes}</p>}
      {(saved || shop) && <div className="row wrap">{saved && <a className="btn btn-secondary btn-sm" href={saved} target="_blank" rel="noopener noreferrer"><ExternalLink /> Example video</a>}{shop && <a className="btn btn-secondary btn-sm" href={shop} target="_blank" rel="noopener noreferrer"><ExternalLink /> Product page</a>}</div>}
    </section>
  );
}

function EditTask({ t, people, onClose, onSaved }: { t: Task; people: Person[]; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [v, setV] = useState({ title: t.title, details: t.details ?? '', assignee_id: t.assignee_id, due: t.due ?? '' });
  return (
    <Modal title="Change task" onClose={onClose}>
      <form className="stack" onSubmit={async (e) => {
        e.preventDefault();
        const { error } = await sb().from('tasks').update({ title: v.title.trim(), details: v.details.trim() || null, assignee_id: v.assignee_id, due: v.due || null }).eq('id', t.id);
        if (error) return toast(error.message, 'error');
        if (v.assignee_id !== t.assignee_id) tell([t.id]);
        toast('Saved'); onSaved();
      }}>
        <Field label="Task"><input className="input" value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} maxLength={200} required /></Field>
        <div className="grid-2">
          <Field label="Person"><select className="select" value={v.assignee_id} onChange={(e) => setV({ ...v, assignee_id: e.target.value })}>{!people.some((p) => p.user_id === v.assignee_id) && <option value={v.assignee_id}>Someone who left</option>}{people.map((p) => <option key={p.user_id} value={p.user_id}>{p.display_name}</option>)}</select></Field>
          <Field label="Due"><input className="input" type="date" value={v.due} onChange={(e) => setV({ ...v, due: e.target.value })} /></Field>
        </div>
        <Field label="Instructions"><textarea className="textarea" rows={4} value={v.details} onChange={(e) => setV({ ...v, details: e.target.value })} maxLength={4000} /></Field>
        <div className="row-end"><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={!v.title.trim()}>Save</button></div>
      </form>
    </Modal>
  );
}

/** Gives work out: one task of its own, or one for each picked idea, to one person or shared out between several. */
export function GiveTask({ libraryId, items, people, onClose, onSaved }: { libraryId: string; items: PipelineItem[]; people: Person[]; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const today = localDate();
  const [title, setTitle] = useState(''); const [details, setDetails] = useState('');
  const [who, setWho] = useState<string[]>([]); const [step, setStep] = useState<StepId | ''>('');
  const [due, setDue] = useState(''); const [busy, setBusy] = useState(false);
  const steps = useMemo(() => { const all = new Map<StepId, string>(); for (const i of items) for (const s of stepsOf(i)) if (!s.done) all.set(s.id, s.label); return [...all]; }, [items]);
  // Only ideas that still need the step
  const targets = items.filter((i) => !step || stepsOf(i).some((s) => s.id === step && !s.done));
  const rows = items.length ? targets.map((i, n) => ({ item_id: i.id, step: step || null, title: `${step ? `${stepLabel(step)}: ` : ''}${i.title}`.slice(0, 200), assignee_id: who[n % Math.max(1, who.length)]! }))
    : who.map((id) => ({ item_id: null, step: null, title: title.trim(), assignee_id: id }));
  async function give(e: React.FormEvent) {
    e.preventDefault();
    if (!who.length || !rows.length) return;
    setBusy(true);
    try { await giveTasks(libraryId, rows.map((r) => ({ ...r, details: details.trim() || null, due: due || null }))); toast(`${rows.length} ${rows.length === 1 ? 'task' : 'tasks'} given out`); onSaved(); onClose(); }
    catch (err) { toast((err as Error).message, 'error'); } finally { setBusy(false); }
  }
  return (
    <Modal title={items.length ? `Give ${items.length === 1 ? 'a task' : `${items.length} ideas to people`}` : 'New task'} onClose={onClose}>
      <form className="stack" onSubmit={give}>
        {items.length === 0 && <Field label="Task"><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} required autoFocus placeholder="Find 20 hooks for kitchen gadgets" /></Field>}
        {items.length === 1 && <p className="small muted">{items[0]!.title}</p>}
        {items.length > 0 && <Field label="What to do"><select className="select" value={step} onChange={(e) => setStep(e.target.value as StepId | '')}><option value="">The whole idea</option>{steps.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></Field>}
        <div className="field"><span className="label">Who</span>
          <div className="row wrap">{people.map((p) => <button key={p.user_id} type="button" className="chip chip-toggle" aria-pressed={who.includes(p.user_id)} onClick={() => setWho((l) => (l.includes(p.user_id) ? l.filter((x) => x !== p.user_id) : [...l, p.user_id]))}>{p.display_name}</button>)}</div>
          {who.length > 1 && <span className="hint">{items.length ? 'The ideas are shared out in turn' : 'Each of them gets this task'}</span>}</div>
        <Field label="Due"><input className="input" type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field>
        <div className="row wrap quick-dates">{([['Today', 0], ['Tomorrow', 1], ['In 3 days', 3], ['In a week', 7]] as const).map(([l, n]) => <button key={l} type="button" className="chip chip-toggle" aria-pressed={due === addDays(today, n)} onClick={() => setDue(addDays(today, n))}>{l}</button>)}</div>
        <Field label="Instructions"><textarea className="textarea" rows={3} value={details} onChange={(e) => setDetails(e.target.value)} maxLength={4000} placeholder={items.length ? 'The script, hook, shots and links come with the idea' : 'What to deliver, in which format'} /></Field>
        {items.length > 1 && step && targets.length < items.length && <p className="small muted">{items.length - targets.length} of them don’t need this step.</p>}
        <div className="row-end"><button className="btn btn-primary" disabled={busy || !who.length || !rows.length || (!items.length && !title.trim())}>Give {rows.length > 1 ? `${rows.length} tasks` : 'task'}</button></div>
      </form>
    </Modal>
  );
}

function TeamResults({ tasks, name, libraryId, onWho }: { tasks: Task[]; name: (id: string) => string; libraryId: string; onWho: (id: string) => void }) {
  const [days, setDays] = useState(30);
  const ids = [...new Set(tasks.flatMap((t) => (t.status === 'done' && t.item_id ? [t.item_id] : [])))];
  const items = useLive(async () => {
    const out: Pick<PipelineItem, 'id' | 'work'>[] = [];
    for (let at = 0; at < ids.length; at += 100) out.push(...await must(sb().from('pipeline_items').select('id, work').in('id', ids.slice(at, at + 100))) as Pick<PipelineItem, 'id' | 'work'>[]);
    return out;
  }, [], libraryId, [ids.join()]);
  const rows = teamResults(tasks, (items.data ?? []).map((i) => ({ ...i, work: i.work ?? {} })), days ? addDays(localDate(), -days) : null);
  if (!rows.length) return <Empty icon={<ClipboardCheck />} title="No results yet">They show once tasks are given out and approved.</Empty>;
  return (
    <section className="card result-group">
      <div className="row-between wrap"><h2>How everyone is doing</h2><select className="select select-sm w-auto" value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Period"><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option><option value={0}>All time</option></select></div>
      <div className="table-scroll"><table className="result-table">
        <thead><tr><th>Person</th><th>Approved</th><th title="Of the approved tasks that had a date">On time</th><th title="How often their work was sent back">Sent back</th><th>Open now</th><th>Late now</th><th>To approve</th><th title="Views of the posted videos they worked on">Views</th><th title="Sales of the posted videos they worked on">Sales</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr key={r.id}><td><button className="next-open" onClick={() => onWho(r.id)}><span className="next-title">{name(r.id)}</span></button></td>
            <td>{r.done}</td><td>{r.onTime == null ? '–' : `${Math.round(r.onTime * 100)}%`}</td><td>{r.sentBack}</td><td>{r.open}</td><td className={r.late ? 'danger-text' : ''}>{r.late}</td><td>{r.waiting}</td><td>{r.views ? formatCount(r.views) : '–'}</td><td>{r.sales ? r.sales.toLocaleString() : '–'}</td></tr>))}</tbody>
      </table></div>
      <p className="faint small">Views and sales come from the results filled in on posted ideas. People who worked on the same video each get its full numbers.</p>
    </section>
  );
}
