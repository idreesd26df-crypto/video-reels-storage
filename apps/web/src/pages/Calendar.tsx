import { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useLive } from '../lib/data';
import { loadItems, loadPeople, type PipelineItem } from '../lib/pipeline';
import { monthGrid } from '../lib/model';
import { canEdit, useSession } from '../lib/session';
import { Notice } from '../ui/kit';
import { ItemModal } from './ItemModal';

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export function CalendarPage() {
  const { library } = useSession();
  const lib = library!;
  const edit = canEdit(lib);
  const now = new Date();
  const [ym, setYm] = useState({ y: now.getFullYear(), m: now.getMonth() });
  const items = useLive(() => loadItems(lib.id), ['pipeline_items'], lib.id);
  const people = useLive(() => loadPeople(lib.id), [], lib.id);
  const [open, setOpen] = useState<{ item: PipelineItem | null; due?: string } | null>(null);
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const days = monthGrid(ym.y, ym.m);
  const shift = (d: number) => setYm(({ y, m }) => { const t = new Date(y, m + d, 1); return { y: t.getFullYear(), m: t.getMonth() }; });
  const undated = (items.data ?? []).filter((i) => !i.due_date && i.stage !== 'posted');

  return (
    <div className="page page-wide">
      <header className="page-head">
        <div><h1>Calendar</h1><p className="muted">Pipeline items by due date. {edit ? 'Click a day to plan something for it.' : ''}</p></div>
        <div className="row">
          <button className="btn btn-secondary btn-icon" onClick={() => shift(-1)} aria-label="Previous month"><ChevronLeft /></button>
          <h2 className="month-label">{new Date(ym.y, ym.m, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h2>
          <button className="btn btn-secondary btn-icon" onClick={() => shift(1)} aria-label="Next month"><ChevronRight /></button>
          <button className="btn btn-ghost" onClick={() => setYm({ y: now.getFullYear(), m: now.getMonth() })}>Today</button>
        </div>
      </header>
      {items.error && <Notice>{items.error}</Notice>}
      <div className="cal" role="grid">
        {WEEKDAYS.map((d) => <div key={d} className="cal-head" role="columnheader">{d}</div>)}
        {days.map((d) => {
          const list = (items.data ?? []).filter((i) => i.due_date === d.date);
          return (
            <div key={d.date} role="gridcell" className={`cal-day ${d.inMonth ? '' : 'is-out'} ${d.date === today ? 'is-today' : ''}`}
              onClick={(e) => { if (edit && e.target === e.currentTarget) setOpen({ item: null, due: d.date }); }}>
              <span className="cal-num">{Number(d.date.slice(8))}</span>
              {list.map((i) => <button key={i.id} className={`cal-item stage-${i.stage}`} onClick={() => setOpen({ item: i })} title={i.title}>{i.title}</button>)}
            </div>
          );
        })}
      </div>
      {undated.length > 0 && (
        <section className="section">
          <h3>No date yet</h3>
          <div className="row wrap">{undated.map((i) => <button key={i.id} className={`cal-item stage-${i.stage}`} onClick={() => setOpen({ item: i })}>{i.title}</button>)}</div>
        </section>
      )}
      {open && <ItemModal item={open.item} libraryId={lib.id} people={people.data ?? []} canEdit={edit} defaults={{ due_date: open.due }} onClose={() => setOpen(null)} onSaved={() => void items.reload()} />}
    </div>
  );
}
