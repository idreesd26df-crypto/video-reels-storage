import { useMemo, useState } from 'react';
import { DndContext, KeyboardSensor, MouseSensor, TouchSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { CalendarDays, Check, Download, ExternalLink, KanbanSquare, ListChecks, ListPlus, ListTodo, Megaphone, Plus, Search, Sparkles, Trophy, UserPlus } from 'lucide-react';
import { formatCount as compact } from '@vl/core';
import { useLive } from '../lib/data';
import { editItem, editMany, loadItems, loadPeople, moveItem, POST_PLATFORMS, repurposeProgress, type ItemValues, type Person, type PipelineItem, type PostPlatform } from '../lib/pipeline';
import { sb } from '../lib/client';
import { must } from '../lib/data';
import { downloadCsv, downloadText, pipelineCsv } from '../lib/csv';
import { isOverdue, localDate } from '../lib/dates';
import { initials, STAGES, type Stage } from '../lib/model';
import { canEdit, useSession } from '../lib/session';
import { byNext, hasResult, kindOf, KINDS, nextLabel, nextOf, ranked, roas, shotsText, stepsOf, toggleStep, type Kind, type StepId } from '../lib/work';
import { channelPlans, channelsOf, loadChannels, onChannels, planDays, shareOut, type Channel } from '../lib/channels';
import { Empty, Modal, Notice, SkeletonRows, useDialog, useToast } from '../ui/kit';
import { BulkAdd, day, PlanFields } from './BulkAdd';
import { AddChannels, ChannelPick, ChannelsView, EditChannel } from './Channels';
import { ItemModal } from './ItemModal';
import { GiveTask } from './Work';
import { canManage, useNames } from '../lib/team';

type View = 'board' | 'next' | 'channels' | 'results';
const VIEW = 'vl-pipeline-view';
const keptView = (): View => { try { const v = localStorage.getItem(VIEW); return v === 'next' || v === 'channels' || v === 'results' ? v : 'board'; } catch { return 'board'; } };
const NO_FILTER = { text: '', kind: '', series: '', who: '', channel: '', late: false };
const plural = (n: number) => `${n} idea${n === 1 ? '' : 's'}`;

export function PipelinePage() {
  const { library } = useSession();
  const lib = library!;
  const edit = canEdit(lib, 'pipeline');
  const toast = useToast();
  const dialog = useDialog();
  const items = useLive(() => loadItems(lib.id), ['pipeline_items'], lib.id);
  const people = useLive(() => loadPeople(lib.id), [], lib.id);
  const products = useLive(async () => must(sb().from('products').select('id, name').eq('library_id', lib.id)) as Promise<{ id: string; name: string }[]>, ['products'], lib.id);
  const channels = useLive(() => loadChannels(lib.id), ['channels'], lib.id);
  const mine = channels.data ?? [];
  const [channelDialog, setChannelDialog] = useState<'add' | Channel | null>(null);
  const [sharing, setSharing] = useState<{ ids: string[]; each: boolean } | null>(null);
  const [open, setOpen] = useState<{ item: PipelineItem | null; stage?: Stage } | null>(null);
  const [adding, setAdding] = useState(false);
  const [giving, setGiving] = useState(false);
  const names = useNames(lib.id);
  const [view, setView] = useState<View>(keptView);
  const [f, setF] = useState(NO_FILTER);
  const [picked, setPicked] = useState<string[] | null>(null); // null: not choosing
  const [planning, setPlanning] = useState<{ start: string; perDay: number; weekdays: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  // A finger scrolls the list and, held for a moment, drags a card
  const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 6 } }), useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }), useSensor(KeyboardSensor, { keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter'] } }));

  const all = items.data ?? [];
  const series = useMemo(() => [...new Set(all.flatMap((i) => (i.series ? [i.series] : [])))].sort((a, b) => a.localeCompare(b)), [items.data]);
  const productName = (id: string | null) => products.data?.find((p) => p.id === id)?.name;
  const late = all.filter((i) => isOverdue(i.due_date, i.stage)).length;
  const q = f.text.trim().toLowerCase();
  const shown = all.filter((i) => (!f.kind || i.kind === f.kind) && (!f.series || i.series === f.series) && (!f.channel || (f.channel === 'none' ? !channelsOf(i, mine).length : !!i.work.channels && f.channel in i.work.channels)) && (!f.who || (f.who === 'none' ? !i.assignee_id : i.assignee_id === f.who)) && (!f.late || isOverdue(i.due_date, i.stage))
    && (!q || [i.title, i.hook, i.angle, i.series, i.notes, productName(i.product_id)].some((t) => t?.toLowerCase().includes(q))));
  const filtered = !!(q || f.kind || f.series || f.who || f.channel || f.late);
  // Only what is still on the screen: a filter set after picking must not hide what a button is about to change
  const chosen = shown.filter((i) => picked?.includes(i.id));

  const show = (v: View) => { setView(v); if (v === 'results' || v === 'channels') setPicked(null); try { localStorage.setItem(VIEW, v); } catch { /* private window */ } };
  const flip = (id: string) => setPicked((p) => (p?.includes(id) ? p.filter((x) => x !== id) : [...(p ?? []), id]));

  async function onDragEnd(e: DragEndEvent) {
    const it = items.data?.find((i) => i.id === e.active.id);
    const stage = e.over?.id as Stage | undefined;
    if (!it || !stage || stage === it.stage) return;
    items.setData((list) => list?.map((i) => (i.id === it.id ? { ...i, stage } : i)) ?? null);
    try { await moveItem(it, stage, it.due_date); } catch (err) { toast((err as Error).message, 'error'); }
    void items.reload();
  }
  async function tick(it: PipelineItem, id: StepId) {
    const r = toggleStep(it, id), work = { ...it.work, done: r.done };
    items.setData((list) => list?.map((i) => (i.id === it.id ? { ...i, work, stage: r.stage } : i)) ?? null);
    try { await editItem(it, { work, stage: r.stage }); } catch (err) { toast((err as Error).message, 'error'); }
    void items.reload();
  }
  async function change(values: (it: PipelineItem, i: number) => ItemValues, done: string) {
    const list = chosen;
    setBusy(true);
    const failed = await editMany(list, values);
    setBusy(false);
    toast(failed ? `${failed} of ${plural(list.length)} could not be changed; try again` : `${plural(list.length)} ${done}`, failed ? 'error' : 'info');
    void items.reload();
  }
  async function removeChosen() {
    const list = chosen;
    if (!(await dialog.confirm({ title: `Delete ${plural(list.length)}?`, text: 'This cannot be undone.', ok: 'Delete', danger: true }))) return;
    setBusy(true);
    // In parts: the ids travel in the address, which has a length limit
    let gone = 0, problem = '';
    for (let at = 0; at < list.length && !problem; at += 100) {
      const part = list.slice(at, at + 100).map((i) => i.id);
      const { error } = await sb().from('pipeline_items').delete().in('id', part);
      if (error) problem = error.message; else gone += part.length;
    }
    setBusy(false);
    toast(problem ? `${gone} of ${plural(list.length)} deleted: ${problem}` : `${plural(gone)} deleted`, problem ? 'error' : 'info'); setPicked([]); void items.reload();
  }
  const nameSeries = async () => { const name = await dialog.ask({ title: `Series or campaign for ${plural(chosen.length)}`, label: 'Name', value: chosen[0]?.series ?? '', maxLength: 120, ok: 'Save' }); if (name) await change(() => ({ series: name }), `now in ${name}`); };
  const daysFor = (p: NonNullable<typeof planning>) => planDays(chosen.map((i) => channelsOf(i, mine).map((c) => c.id)), p);
  const withShots = chosen.filter((i) => i.work.shots?.length);

  const byStage = (s: Stage) => { const l = shown.filter((i) => i.stage === s); return s === 'posted' ? l.sort((a, b) => (b.due_date ?? '').localeCompare(a.due_date ?? '')) : l; };
  const card = (it: PipelineItem) => <Card key={it.id} item={it} by={it.added_by ? names.get(it.added_by) : undefined} people={people.data ?? []} product={productName(it.product_id)} channels={channelsOf(it, mine)} draggable={edit && !picked} picked={picked ? picked.includes(it.id) : null} onOpen={() => (picked ? flip(it.id) : setOpen({ item: it }))} />;

  return (
    <div className="page page-wide">
      <header className="page-head">
        <div><h1>Pipeline</h1><p className="muted">Everything you are making, from idea to posted. {edit && view === 'board' ? 'Drag a card to move it.' : ''}</p></div>
        <div className="row wrap">
          {!!all.length && <button className="btn btn-ghost btn-sm" onClick={() => downloadCsv(`${lib.name}-pipeline-${localDate()}.csv`, pipelineCsv(shown, people.data ?? [], products.data ?? [], mine))}><Download /> Export CSV</button>}
          {edit && <button className="btn btn-secondary" onClick={() => setAdding(true)}><ListPlus /> Add many</button>}
          {edit && <button className="btn btn-primary" onClick={() => setOpen({ item: null })}><Plus /> New idea</button>}
        </div>
      </header>
      {!items.data && !items.error && <SkeletonRows rows={3} height={90} />}
      {items.error && <Notice>{items.error}</Notice>}
      {items.data?.length === 0 && view !== 'channels' && (
        <Empty icon={<KanbanSquare />} title="The pipeline is empty">Open any saved video and press Save idea, add one here, or press Add many to paste a whole list.</Empty>
      )}
      {items.data && (all.length > 0 || mine.length > 0 || view === 'channels') && (<>
        <div className="toolbar pipe-tools">
          <div className="segmented" role="radiogroup" aria-label="View">
            <button role="radio" aria-checked={view === 'board'} onClick={() => show('board')}><KanbanSquare /> Board</button>
            <button role="radio" aria-checked={view === 'next'} onClick={() => show('next')}><ListTodo /> Next step</button>
            <button role="radio" aria-checked={view === 'channels'} onClick={() => show('channels')}><Megaphone /> Channels</button>
            <button role="radio" aria-checked={view === 'results'} onClick={() => show('results')}><Trophy /> Results</button>
          </div>
          {view !== 'channels' && (<>
          <div className="input-icon grow"><Search aria-hidden /><input className="input" type="search" value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} placeholder="Search ideas" aria-label="Search ideas" /></div>
          <select className="select w-auto" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })} aria-label="Type"><option value="">All types</option>{KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}</select>
          {series.length > 0 && <select className="select w-auto" value={f.series} onChange={(e) => setF({ ...f, series: e.target.value })} aria-label="Series or campaign"><option value="">All series</option>{series.map((s) => <option key={s} value={s}>{s}</option>)}</select>}
          {mine.length > 0 && <select className="select w-auto" value={f.channel} onChange={(e) => setF({ ...f, channel: e.target.value })} aria-label="Channel"><option value="">All channels</option><option value="none">No channel yet</option>{mine.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}
          {(people.data?.length ?? 0) > 1 && <select className="select w-auto" value={f.who} onChange={(e) => setF({ ...f, who: e.target.value })} aria-label="Person"><option value="">Everyone</option><option value="none">Nobody yet</option>{people.data!.map((p) => <option key={p.user_id} value={p.user_id}>{p.display_name}</option>)}</select>}
          {(late > 0 || f.late) && <button className="chip chip-toggle" aria-pressed={f.late} onClick={() => setF({ ...f, late: !f.late })}>Late ({late})</button>}
          {edit && view !== 'results' && <button className="btn btn-ghost btn-sm" aria-pressed={!!picked} onClick={() => setPicked(picked ? null : [])}><ListChecks /> {picked ? 'Done selecting' : 'Select'}</button>}
          </>)}
        </div>
        {picked && (
          <div className="bulk-bar card" role="region" aria-label="Change the selected ideas">
            <strong className="small">{chosen.length} selected</strong>
            <button className="btn btn-ghost btn-sm" onClick={() => setPicked(chosen.length === shown.length ? [] : shown.map((i) => i.id))}>{chosen.length === shown.length ? 'Select none' : `Select all ${shown.length}`}</button>
            {chosen.length > 0 && (<>
              <Act label="Move to" options={STAGES} busy={busy} onPick={(v) => void change(() => ({ stage: v as Stage }), 'moved')} />
              <Act label="Give to" options={[{ id: 'none', label: 'Nobody' }, ...(people.data ?? []).filter((p) => p.role !== 'viewer').map((p) => ({ id: p.user_id, label: p.display_name }))]} busy={busy} onPick={(v) => void change(() => ({ assignee_id: v === 'none' ? null : v }), 'reassigned')} />
              <Act label="Type" options={KINDS} busy={busy} onPick={(v) => void change(() => ({ kind: v as Kind }), 'changed')} />
              <Act label="Post on" options={POST_PLATFORMS} busy={busy} onPick={(v) => void change((it) => ({ platforms: POST_PLATFORMS.map((p) => p.id).filter((p) => p === (v as PostPlatform) || it.platforms.includes(p)) }), 'changed')} />
              {mine.length > 0 && <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => setSharing({ ids: [], each: true })}><Megaphone /> Channels</button>}
              {canManage(lib) && <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => setGiving(true)}><UserPlus /> Give task</button>}
              <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => setPlanning({ start: localDate(), perDay: 1, weekdays: false })}><CalendarDays /> Plan dates</button>
              <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void nameSeries()}>Series</button>
              {withShots.length > 0 && <button className="btn btn-secondary btn-sm" onClick={() => downloadText(`${lib.name}-shots-${localDate()}.txt`, withShots.map((i) => shotsText(i.title, i.work.shots!, i.work.look)).join('\n\n\n'))}><Download /> Shot lists ({withShots.length})</button>}
              {!lib.areas && <button className="btn btn-ghost btn-sm danger-text" disabled={busy} onClick={() => void removeChosen()}>Delete</button>}
            </>)}
          </div>
        )}
        {view !== 'channels' && shown.length === 0 && filtered && <Empty icon={<Search />} title="No ideas match" action={<button className="btn btn-secondary" onClick={() => setF(NO_FILTER)}>Show all</button>} />}
        {view === 'board' && shown.length > 0 && (
          <DndContext sensors={sensors} onDragEnd={onDragEnd}>
            <div className="board">
              {STAGES.map((s) => (
                <Column key={s.id} id={s.id} label={s.label} onAdd={edit ? () => setOpen({ item: null, stage: s.id }) : undefined} cards={byStage(s.id)} most={s.id === 'posted' ? 20 : 60} render={card} />
              ))}
            </div>
          </DndContext>
        )}
        {view === 'next' && shown.length > 0 && <NextSteps items={shown} edit={edit} picked={picked} onFlip={flip} onOpen={(it) => setOpen({ item: it })} onTick={(it, id) => void tick(it, id)} />}
        {view === 'channels' && (channels.error ? <Notice>{channels.error}</Notice> : !channels.data ? <SkeletonRows rows={3} /> : <ChannelsView plans={channelPlans(mine, all)} edit={edit && !lib.areas} onAdd={() => setChannelDialog('add')} onEdit={setChannelDialog} onShow={(c) => { setF({ ...NO_FILTER, channel: c.id }); show('board'); }} />)}
        {view === 'results' && shown.length > 0 && <Results items={shown} onOpen={(it) => setOpen({ item: it })} />}
      </>)}
      {planning && (
        <Modal title={`Plan dates for ${plural(chosen.length)}`} onClose={() => setPlanning(null)}>
          <form className="stack" onSubmit={(e) => { e.preventDefault(); if (!planning.start) return; const d = daysFor(planning); setPlanning(null); void change((_, i) => ({ due_date: d[i]! }), 'planned'); }}>
            <PlanFields plan={planning} set={setPlanning} each={new Set(chosen.map((i) => channelsOf(i, mine).map((c) => c.id).join())).size > 1} />
            {planning.start && chosen.length > 0 && <p className="small muted">The last one is on {day(daysFor(planning).sort().at(-1)!)}.</p>}
            <div className="row-end"><button className="btn btn-primary" disabled={!planning.start}>Plan them</button></div>
          </form>
        </Modal>
      )}
      {sharing && (
        <Modal title={`Channels for ${plural(chosen.length)}`} onClose={() => setSharing(null)}>
          <form className="stack" onSubmit={(e) => { e.preventDefault(); const sets = shareOut(chosen.length, sharing.ids, sharing.each); setSharing(null); void change((it, i) => onChannels(it, sets[i]!, mine), 'now have their channels'); }}>
            <ChannelPick channels={mine} ids={sharing.ids} each={sharing.each} set={(ids, each) => setSharing({ ids, each })} />
            <p className="small muted">This replaces the channels these ideas have now.</p>
            <div className="row-end"><button className="btn btn-primary" disabled={!sharing.ids.length}>Use {sharing.ids.length === 1 ? 'this channel' : 'these channels'}</button></div>
          </form>
        </Modal>
      )}
      {channelDialog === 'add' && <AddChannels libraryId={lib.id} have={mine} onClose={() => setChannelDialog(null)} onSaved={() => void channels.reload()} />}
      {channelDialog && channelDialog !== 'add' && <EditChannel channel={channelDialog} onClose={() => setChannelDialog(null)} onSaved={() => void channels.reload()} />}
      {giving && <GiveTask libraryId={lib.id} items={chosen} people={people.data ?? []} onClose={() => setGiving(false)} onSaved={() => setPicked(null)} />}
      {adding && <BulkAdd libraryId={lib.id} channels={mine} people={people.data ?? []} onClose={() => setAdding(false)} onSaved={() => void items.reload()} />}
      {open && <ItemModal item={open.item} libraryId={lib.id} people={people.data ?? []} canEdit={edit} defaults={{ stage: open.stage, kind: (f.kind || undefined) as Kind | undefined, series: f.series || undefined }} onClose={() => setOpen(null)} onSaved={() => void items.reload()} />}
    </div>
  );
}

/** A menu that does something to the selected ideas as soon as one is picked. */
function Act({ label, options, busy, onPick }: { label: string; options: readonly { id: string; label: string }[]; busy: boolean; onPick: (id: string) => void }) {
  return <select className="select select-sm w-auto" value="" disabled={busy} aria-label={label} onChange={(e) => onPick(e.target.value)}><option value="" disabled>{label}</option>{options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select>;
}

/** Ideas grouped by the job they need next: do all the voices, then all the edits. */
function NextSteps({ items, edit, picked, onFlip, onOpen, onTick }: { items: PipelineItem[]; edit: boolean; picked: string[] | null; onFlip: (id: string) => void; onOpen: (it: PipelineItem) => void; onTick: (it: PipelineItem, id: StepId) => void }) {
  const groups = byNext(items);
  if (!groups.length) return <Empty icon={<Check />} title="Nothing left to do">Every idea shown here is posted.</Empty>;
  return (
    <div className="next-groups">
      {groups.map((g) => (
        <section key={g.id} className="card next-group" aria-label={g.label}>
          <h2 className="row">{g.label} <span className="count">{g.items.length}</span></h2>
          <ul>
            {g.items.map((it) => (
              <li key={it.id}>
                {picked && <input type="checkbox" checked={picked.includes(it.id)} onChange={() => onFlip(it.id)} aria-label={`Select ${it.title}`} />}
                <button className="next-open" onClick={() => (picked ? onFlip(it.id) : onOpen(it))}><span className="next-title">{it.title}</span>
                  <span className="small faint">{[kindOf(it.kind).label, it.series, it.due_date && day(it.due_date)].filter(Boolean).join(' · ')}{isOverdue(it.due_date, it.stage) && <span className="danger-text"> · late</span>}</span></button>
                {edit && !picked && g.id !== 'post' && g.id !== 'result' && <button className="btn btn-secondary btn-sm" onClick={() => onTick(it, g.id as StepId)} aria-label={`${g.label} done for ${it.title}`}><Check /> Done</button>}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

const money = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 });
const back = (n: number) => `${n.toLocaleString(undefined, { maximumFractionDigits: 1 })}×`;
/** Which posted videos did best, series by series. */
function Results({ items, onOpen }: { items: PipelineItem[]; onOpen: (it: PipelineItem) => void }) {
  const groups = ranked(items);
  const missing = items.filter((i) => i.stage === 'posted' && !hasResult(i));
  return (
    <div className="stack">
      {groups.length === 0 && <Empty icon={<Trophy />} title="No results yet">Open a posted idea and fill in its views, ad spend and sales. The best hooks and ads then show here.</Empty>}
      {groups.map((g) => (
        <section key={g.series ?? ''} className="card result-group">
          <div className="row-between wrap"><h2>{g.series ?? 'Without a series'}</h2><span className="small muted">{[g.views ? `${compact(g.views)} views` : '', g.spend ? `${money(g.spend)} spent` : '', g.sales ? `${money(g.sales)} sales` : '', g.spend ? `${back(g.sales / g.spend)} ROAS` : ''].filter(Boolean).join(' · ')}</span></div>
          <div className="table-scroll"><table className="result-table">
            <thead><tr><th>Idea</th><th>Views</th><th>Spent</th><th>Sales</th><th title="Sales for each 1 spent on ads">ROAS</th></tr></thead>
            <tbody>{g.items.map((it, n) => { const r = it.work.result!, x = roas(r); return (
              <tr key={it.id}>
                <td><button className="next-open" onClick={() => onOpen(it)}><span className="next-title">{n === 0 && g.items.length > 1 && <Trophy aria-label="Best" />}{it.title}</span>{it.hook && <span className="small faint">“{it.hook}”</span>}</button>
                  {r.link && <a className="btn btn-ghost btn-icon btn-sm" href={r.link} target="_blank" rel="noopener noreferrer" aria-label={`Open the post of ${it.title}`}><ExternalLink /></a>}</td>
                <td>{r.views != null ? compact(r.views) : '–'}</td><td>{r.spend != null ? money(r.spend) : '–'}</td><td>{r.sales != null ? money(r.sales) : '–'}</td><td>{x != null ? back(x) : '–'}</td>
              </tr>); })}</tbody>
          </table></div>
        </section>
      ))}
      {missing.length > 0 && <section className="card result-group"><h2>Posted, no results yet ({missing.length})</h2><div className="row wrap">{missing.slice(0, 40).map((it) => <button key={it.id} className="chip" onClick={() => onOpen(it)}>{it.title}</button>)}</div></section>}
    </div>
  );
}

function Column({ id, label, cards, most, render, onAdd }: { id: Stage; label: string; cards: PipelineItem[]; most: number; render: (it: PipelineItem) => React.ReactNode; onAdd?: () => void }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  const [full, setFull] = useState(false);
  return (
    <section ref={setNodeRef} className={`column ${isOver ? 'is-over' : ''}`} aria-label={label}>
      <header className="column-head"><span className={`stage-dot stage-${id}`} /><h2>{label}</h2><span className="count">{cards.length}</span>
        {onAdd && <button className="btn btn-ghost btn-icon btn-sm" onClick={onAdd} aria-label={`Add to ${label}`}><Plus /></button>}</header>
      <div className="column-body">{(full ? cards : cards.slice(0, most)).map(render)}
        {!full && cards.length > most && <button className="btn btn-ghost btn-sm" onClick={() => setFull(true)}>Show all {cards.length}</button>}</div>
    </section>
  );
}

function Card({ item, by, people, product, channels, draggable, picked, onOpen }: { item: PipelineItem; by?: string; people: Person[]; product?: string; channels: Channel[]; draggable: boolean; picked: boolean | null; onOpen: () => void }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: item.id, disabled: !draggable });
  const who = people.find((p) => p.user_id === item.assignee_id);
  // Local date, not UTC: in Australia the UTC date is still yesterday every morning
  const overdue = isOverdue(item.due_date, item.stage);
  const plan = repurposeProgress(item);
  const steps = stepsOf(item), next = nextOf(item), r = item.work.result, x = roas(r);
  return (
    <article ref={setNodeRef} className={`kcard ${isDragging ? 'is-dragging' : ''} ${picked ? 'is-picked' : ''}`} style={transform ? { transform: `translate(${transform.x}px, ${transform.y}px)` } : undefined}
      {...attributes} {...listeners} {...(picked === null ? {} : { role: 'checkbox', 'aria-checked': picked, 'aria-disabled': false, tabIndex: 0 })} onClick={onOpen} onKeyDown={(e) => { if (e.key === 'Enter' || (picked !== null && e.key === ' ')) { e.preventDefault(); onOpen(); return; } listeners?.onKeyDown?.(e); }}>
      {(item.kind !== 'content' || item.series) && <p className="kcard-kind small faint ellipsis">{[item.kind !== 'content' && kindOf(item.kind).label, item.series].filter(Boolean).join(' · ')}</p>}
      <p className="kcard-title">{item.title}</p>
      {product && <p className="small faint ellipsis">{product}</p>}
      {channels.length > 0 && <p className="small faint ellipsis">On {channels.slice(0, 2).map((c) => c.name).join(', ')}{channels.length > 2 ? ` and ${channels.length - 2} more` : ''}</p>}
      {item.angle && <p className="kcard-angle small">{item.angle}</p>}
      {item.hook && <p className="kcard-hook small">“{item.hook}”</p>}
      {(plan.total > 0 || item.script) && (
        <div className="row wrap kcard-tags">
          {item.platforms.map((p) => <span key={p} className={`chip ${item.repurpose?.[p] ? 'chip-done' : ''}`} title={item.repurpose?.[p] ? 'Posted' : 'Not posted yet'}>{POST_PLATFORMS.find((o) => o.id === p)?.label ?? p}{item.repurpose?.[p] ? ' ✓' : ''}</span>)}
          {item.script && <span className="chip chip-ai" title="Has an AI script or brief"><Sparkles /> {String((item.script as { kind?: string }).kind) === 'brief' ? 'Brief' : 'Script'}</span>}
        </div>
      )}
      {item.stage !== 'posted' && next && <div className="kcard-next small"><span className="kcard-bar" aria-hidden><span style={{ width: `${(steps.filter((s) => s.done).length / steps.length) * 100}%` }} /></span><span className="faint">Next: {nextLabel(next)}</span></div>}
      {hasResult(item) && <p className="small muted">{[r?.views != null ? `${compact(r.views)} views` : '', r?.sales != null ? `${money(r.sales)} sales` : '', x != null ? `${back(x)} ROAS` : ''].filter(Boolean).join(' · ')}</p>}
      <div className="row-between small">
        {item.due_date ? <span className={`row-xs ${overdue ? 'danger-text' : 'faint'}`}><CalendarDays /> {new Date(item.due_date + 'T00:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span> : <span />}
        {by && <span className="added-by ellipsis" title={`Added by ${by}`}>by {by}</span>}
        {who && <span className="avatar avatar-sm" title={who.display_name}>{initials(who.display_name)}</span>}
      </div>
    </article>
  );
}
