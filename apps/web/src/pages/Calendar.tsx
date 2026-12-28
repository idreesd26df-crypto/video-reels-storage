import { useMemo, useState } from 'react';
import { DndContext, PointerSensor, KeyboardSensor, TouchSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { CalendarArrowDown, ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { downloadText } from '../lib/csv';
import { calendarFile } from '../lib/make';
import { useLive } from '../lib/data';
import { loadItems, loadPeople, moveItem, POST_PLATFORMS, type PipelineItem } from '../lib/pipeline';
import { localDate } from '../lib/dates';
import { monthGrid } from '../lib/model';
import { canEdit, useSession } from '../lib/session';
import { Notice, useToast } from '../ui/kit';
import { ItemModal } from './ItemModal';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const SHORT: Record<string, string> = Object.fromEntries(POST_PLATFORMS.map((p) => [p.id, p.label[0]!]));

/** The posting plan by day. Drag an item to another day to reschedule it; the "No date yet" row is a drop target too. */
export function CalendarPage() {
  const { library } = useSession();
  const lib = library!;
  const edit = canEdit(lib, 'pipeline');
  const toast = useToast();
  const now = new Date();
  const [ym, setYm] = useState({ y: now.getFullYear(), m: now.getMonth() });
  const items = useLive(() => loadItems(lib.id), ['pipeline_items'], lib.id);
  const people = useLive(() => loadPeople(lib.id), [], lib.id);
  const [open, setOpen] = useState<{ item: PipelineItem | null; due?: string } | null>(null);
  const [platform, setPlatform] = useState('');
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }), useSensor(KeyboardSensor, { keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter'] } }));
  const today = localDate(now);
  const days = monthGrid(ym.y, ym.m);
  const shift = (d: number) => setYm(({ y, m }) => { const t = new Date(y, m + d, 1); return { y: t.getFullYear(), m: t.getMonth() }; });
  const all = useMemo(() => (items.data ?? []).filter((i) => !platform || i.platforms?.includes(platform as never)), [items.data, platform]);
  const undated = useMemo(() => all.filter((i) => !i.due_date && i.stage !== 'posted'), [all]);
  // Items by day, grouped once (each of the 42 day cells used to scan the whole list)
  const byDay = useMemo(() => {
    const m = new Map<string, PipelineItem[]>();
    for (const i of all) if (i.due_date) m.set(i.due_date, [...(m.get(i.due_date) ?? []), i]);
    return m;
  }, [all]);
  const monthKey = `${ym.y}-${String(ym.m + 1).padStart(2, '0')}`;

  async function onDragEnd(e: DragEndEvent) {
    const it = items.data?.find((i) => i.id === e.active.id);
    const target = e.over?.id ? String(e.over.id) : null;
    if (!it || !target) return;
    const due = target === 'undated' ? null : target;
    if (due === it.due_date) return;
    items.setData((list) => list?.map((i) => (i.id === it.id ? { ...i, due_date: due } : i)) ?? null);
    try {
      const version = await moveItem(it, it.stage, due);
      toast(due ? `Moved to ${new Date(due + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}` : 'Date removed', 'info', {
        label: 'Undo', run: async () => { try { await moveItem({ id: it.id, version }, it.stage, it.due_date); } catch (err) { toast((err as Error).message, 'error'); } void items.reload(); },
      });
    } catch (err) { toast((err as Error).message, 'error'); }
    void items.reload();
  }

  return (
    <div className="page page-wide">
      <header className="page-head">
        <div><h1>Calendar</h1><p className="muted">Your posting plan. {edit ? 'Drag an item to another day to move it, or press + on a day to plan something.' : ''}</p></div>
        <div className="row wrap">
          <select className="select select-sm w-auto" value={platform} onChange={(e) => setPlatform(e.target.value)} aria-label="Show platform">
            <option value="">All platforms</option>{POST_PLATFORMS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
          <div className="row cal-nav"><button className="btn btn-secondary btn-icon" onClick={() => shift(-1)} aria-label="Previous month"><ChevronLeft /></button>
          <h2 className="month-label">{new Date(ym.y, ym.m, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h2>
          <button className="btn btn-secondary btn-icon" onClick={() => shift(1)} aria-label="Next month"><ChevronRight /></button></div>
          <button className="btn btn-ghost" onClick={() => setYm({ y: now.getFullYear(), m: now.getMonth() })}>Today</button>
          {all.some((i) => i.due_date) && <button className="btn btn-ghost" onClick={() => downloadText('video-library-plan.ics', calendarFile(all, `${lib.name} plan`), 'text/calendar')} title="Every planned day as a file for your phone's, Google's or Outlook's calendar"><CalendarArrowDown /> To my calendar</button>}
        </div>
      </header>
      {items.error && <Notice>{items.error}</Notice>}
      <DndContext sensors={sensors} onDragEnd={onDragEnd}>
        <div className="cal-scroll">
          <div className="cal" role="grid" aria-busy={!items.data}>
            {WEEKDAYS.map((d) => <div key={d} className="cal-head" role="columnheader">{d}</div>)}
            {days.map((d) => (
              <Day key={d.date} date={d.date} inMonth={d.inMonth} today={d.date === today} onAdd={edit ? () => setOpen({ item: null, due: d.date }) : undefined}>
                {(byDay.get(d.date) ?? []).map((i) => <CalItem key={i.id} item={i} draggable={edit} onOpen={() => setOpen({ item: i })} />)}
              </Day>
            ))}
          </div>
        </div>
        <Agenda items={all.filter((i) => i.due_date?.slice(0, 7) === monthKey)} today={today} onOpen={(i) => setOpen({ item: i })} />
        <Undated active={undated.length > 0 || edit}>
          {undated.map((i) => <CalItem key={i.id} item={i} draggable={edit} onOpen={() => setOpen({ item: i })} />)}
        </Undated>
      </DndContext>
      {open && <ItemModal item={open.item} libraryId={lib.id} people={people.data ?? []} canEdit={edit} defaults={{ due_date: open.due }} onClose={() => setOpen(null)} onSaved={() => void items.reload()} />}
    </div>
  );
}

function Day({ date, inMonth, today, onAdd, children }: { date: string; inMonth: boolean; today: boolean; onAdd?: () => void; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: date });
  const label = new Date(date + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  return (
    <div ref={setNodeRef} role="gridcell" aria-label={label} className={`cal-day ${inMonth ? '' : 'is-out'} ${today ? 'is-today' : ''} ${isOver ? 'is-over' : ''}`}>
      <div className="cal-day-head">
        <span className="cal-num">{Number(date.slice(8))}</span>
        {onAdd && <button className="cal-add" onClick={onAdd} aria-label={`Plan something for ${label}`}><Plus /></button>}
      </div>
      {children}
    </div>
  );
}

/** Phones: the month as a list by day, since seven columns don't fit a narrow screen. */
function Agenda({ items, today, onOpen }: { items: PipelineItem[]; today: string; onOpen: (i: PipelineItem) => void }) {
  const days = [...new Set(items.map((i) => i.due_date!))].sort();
  return (
    <section className="section cal-agenda show-phone" aria-label="This month as a list">
      <h3>This month</h3>
      {days.length === 0 ? <p className="faint small">Nothing planned this month.</p> : (
        <ul className="agenda-list">
          {days.map((d) => (
            <li key={d}>
              <span className={`agenda-date ${d === today ? 'is-today' : ''} ${d < today ? 'faint' : ''}`}>{new Date(d + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}</span>
              <div className="stack-xs">{items.filter((i) => i.due_date === d).map((i) => <button key={i.id} className={`cal-item stage-${i.stage}`} onClick={() => onOpen(i)}>{i.title}</button>)}</div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Undated({ active, children }: { active: boolean; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: 'undated' });
  if (!active) return null;
  return (
    <section ref={setNodeRef} className={`section cal-undated ${isOver ? 'is-over' : ''}`}>
      <h3>No date yet</h3>
      <div className="row wrap">{children}</div>
    </section>
  );
}

function CalItem({ item, draggable, onOpen }: { item: PipelineItem; draggable: boolean; onOpen: () => void }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: item.id, disabled: !draggable });
  return (
    <button ref={setNodeRef} className={`cal-item stage-${item.stage} ${isDragging ? 'is-dragging' : ''}`} title={item.title}
      style={transform ? { transform: `translate(${transform.x}px, ${transform.y}px)`, zIndex: 20, position: 'relative' } : undefined}
      {...attributes} {...listeners} onClick={onOpen}>
      {item.platforms?.length > 0 && <span className="cal-plats" aria-hidden>{item.platforms.map((p) => <span key={p} className={item.repurpose?.[p] ? 'done' : ''}>{SHORT[p]}</span>)}</span>}
      {item.title}
    </button>
  );
}
