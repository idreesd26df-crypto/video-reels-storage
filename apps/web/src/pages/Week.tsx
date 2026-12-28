import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, CalendarRange, Plus, Lightbulb } from 'lucide-react';
import { useLive } from '../lib/data';
import { loadItems, loadPeople, type PipelineItem } from '../lib/pipeline';
import { addDays, localDate } from '../lib/dates';
import { STAGES, initials, type Stage } from '../lib/model';
import { mondayOf, weekPlan, NOBODY } from '../lib/week';
import { canEdit, useSession } from '../lib/session';
import { Empty, Notice, SkeletonRows } from '../ui/kit';
import { ItemModal } from './ItemModal';

const stageLabel = (s: Stage) => STAGES.find((x) => x.id === s)?.label ?? s;
const dayName = (ymd: string, style: 'short' | 'long' = 'short') => new Date(`${ymd}T00:00:00`).toLocaleDateString(undefined, { weekday: style, day: 'numeric', month: 'short' });

/** What each person is making this week: ideas by owner and day (idea → scripted → made → posted). */
export function WeekPage() {
  const { library, userId } = useSession();
  const lib = library!;
  const edit = canEdit(lib, 'pipeline');
  const today = localDate();
  const [monday, setMonday] = useState(() => mondayOf(today));
  const items = useLive(() => loadItems(lib.id), ['pipeline_items'], lib.id);
  const people = useLive(() => loadPeople(lib.id), [], lib.id);
  const [open, setOpen] = useState<{ item: PipelineItem | null; due?: string; assignee?: string | null } | null>(null);
  const plan = useMemo(() => weekPlan(items.data ?? [], people.data ?? [], monday), [items.data, people.data, monday]);
  const isThisWeek = monday === mondayOf(today);
  const label = `${dayName(plan.days[0]!)} – ${dayName(plan.days[6]!)}`;
  const openItem = (it: PipelineItem) => setOpen({ item: it });
  return (
    <div className="page page-wide week">
      <header className="page-head">
        <div><h1>Week plan</h1><p className="muted">Who is making what, day by day. Save ideas from any video with <strong>Save idea</strong>.</p></div>
        <div className="row wrap">
          <div className="segmented" role="group" aria-label="Week">
            <button onClick={() => setMonday(addDays(monday, -7))} aria-label="Previous week"><ChevronLeft /></button>
            <button onClick={() => setMonday(mondayOf(today))} aria-checked={isThisWeek} role="switch">This week</button>
            <button onClick={() => setMonday(addDays(monday, 7))} aria-label="Next week"><ChevronRight /></button>
          </div>
          {edit && <button className="btn btn-primary" onClick={() => setOpen({ item: null, due: isThisWeek ? today : monday, assignee: userId })}><Plus /> New idea</button>}
        </div>
      </header>
      <p className="faint small" aria-live="polite">{label} · {plan.count} planned</p>
      {(items.error || people.error) && <Notice>{items.error || people.error}</Notice>}
      {!items.data || !people.data ? <SkeletonRows rows={4} height={64} /> : plan.count === 0 && plan.unscheduled.length === 0 ? (
        <Empty icon={<CalendarRange />} title="Nothing planned this week">Open a saved video and press <strong>Save idea</strong>, give it a day and an owner, and it shows here.</Empty>
      ) : (
        <>
          <div className="week-scroll" role="region" aria-label={`Week of ${label}`} tabIndex={0}>
            <div className="week-grid">
              <div className="week-head" />
              {plan.days.map((d) => <div key={d} className={`week-head ${d === today ? 'week-today' : ''}`}>{dayName(d)}</div>)}
              {plan.rows.map((r) => (
                <WeekRowCells key={r.key || 'nobody'} row={r} days={plan.days} edit={edit} onAdd={(d) => setOpen({ item: null, due: d, assignee: r.key || null })} onOpen={openItem} />
              ))}
            </div>
          </div>
          <div className="week-agenda">
            {plan.days.map((d) => {
              const list = plan.rows.flatMap((r) => (r.days[d] ?? []).map((it) => ({ it, who: r.name })));
              return (
                <section key={d} className={`card stack-sm ${list.length ? '' : 'week-empty-day'}`} style={{ padding: list.length ? 'var(--s3)' : '4px var(--s3)' }} aria-label={dayName(d, 'long')}>
                  <div className="row-between">
                    <h2 className={`small ${d === today ? 'accent-text' : ''}`}>{dayName(d, 'long')}{d === today ? ' · today' : ''}{list.length ? '' : <span className="faint" style={{ fontWeight: 400 }}> · nothing planned</span>}</h2>
                    {edit && <button className="btn btn-ghost btn-sm btn-icon" onClick={() => setOpen({ item: null, due: d, assignee: userId })} aria-label={`New idea on ${dayName(d, 'long')}`}><Plus /></button>}
                  </div>
                  {list.length === 0 ? null : list.map(({ it, who }) => (
                    <div key={it.id} className="row" style={{ alignItems: 'flex-start' }}>
                      <span className="avatar avatar-sm" title={who}>{who === NOBODY ? '?' : initials(who)}</span>
                      <div className="grow" style={{ minWidth: 0 }}><IdeaChip it={it} onOpen={() => openItem(it)} /></div>
                    </div>
                  ))}
                </section>
              );
            })}
          </div>
          {plan.unscheduled.length > 0 && (
            <section className="card stack-sm" style={{ padding: 'var(--s3) var(--s4)' }}>
              <h2 className="section-title row"><Lightbulb /> Ideas without a day ({plan.unscheduled.length})</h2>
              <div className="week-unscheduled">{plan.unscheduled.slice(0, 30).map((it) => <IdeaChip key={it.id} it={it} onOpen={() => openItem(it)} />)}</div>
            </section>
          )}
          <p className="faint small">{plan.rows.filter((r) => r.total).map((r) => `${r.name}: ${r.total} planned, ${r.posted} posted`).join(' · ')}</p>
        </>
      )}
      {open && (
        <ItemModal item={open.item} libraryId={lib.id} people={people.data ?? []} canEdit={edit}
          defaults={{ stage: 'saved', due_date: open.due, assignee_id: open.assignee ?? null }}
          onClose={() => setOpen(null)} onSaved={() => void items.reload()} />
      )}
    </div>
  );
}

function WeekRowCells({ row, days, edit, onAdd, onOpen }: { row: ReturnType<typeof weekPlan>['rows'][number]; days: string[]; edit: boolean; onAdd: (d: string) => void; onOpen: (it: PipelineItem) => void }) {
  return (
    <>
      <div className="week-person"><span className="avatar avatar-sm">{row.name === NOBODY ? '?' : initials(row.name)}</span><span className="week-name" title={row.name}>{row.name}</span></div>
      {days.map((d) => (
        <div key={d} className="week-cell">
          {(row.days[d] ?? []).map((it) => <IdeaChip key={it.id} it={it} onOpen={() => onOpen(it)} />)}
          {edit && <button className="btn btn-ghost btn-sm btn-icon week-add" onClick={() => onAdd(d)} aria-label={`New idea for ${row.name} on ${d}`}><Plus /></button>}
        </div>
      ))}
    </>
  );
}

function IdeaChip({ it, onOpen }: { it: PipelineItem; onOpen: () => void }) {
  return (
    <button className={`week-item stage-${it.stage}`} onClick={onOpen} title={`${stageLabel(it.stage)}${it.angle ? ` · ${it.angle}` : ''}`}>
      <span className="ellipsis" style={{ display: 'block', fontWeight: 600 }}>{it.title}</span>
      <span className="faint">{stageLabel(it.stage)}{it.angle ? ` · ${it.angle}` : ''}</span>
    </button>
  );
}
