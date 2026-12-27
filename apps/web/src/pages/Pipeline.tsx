import { useState } from 'react';
import { DndContext, PointerSensor, KeyboardSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { Plus, CalendarDays, KanbanSquare, Download, Sparkles } from 'lucide-react';
import { useLive } from '../lib/data';
import { loadItems, loadPeople, moveItem, POST_PLATFORMS, repurposeProgress, type Person, type PipelineItem } from '../lib/pipeline';
import { sb } from '../lib/client';
import { must } from '../lib/data';
import { downloadCsv, pipelineCsv } from '../lib/csv';
import { isOverdue, localDate } from '../lib/dates';
import { initials, STAGES, type Stage } from '../lib/model';
import { canEdit, useSession } from '../lib/session';
import { Empty, Notice, SkeletonRows, useToast } from '../ui/kit';
import { ItemModal } from './ItemModal';

export function PipelinePage() {
  const { library } = useSession();
  const lib = library!;
  const edit = canEdit(lib);
  const toast = useToast();
  const items = useLive(() => loadItems(lib.id), ['pipeline_items'], lib.id);
  const people = useLive(() => loadPeople(lib.id), [], lib.id);
  const products = useLive(async () => must(sb().from('products').select('id, name').eq('library_id', lib.id)) as Promise<{ id: string; name: string }[]>, ['products'], lib.id);
  const [open, setOpen] = useState<{ item: PipelineItem | null; stage?: Stage } | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter'] } }));

  async function onDragEnd(e: DragEndEvent) {
    const it = items.data?.find((i) => i.id === e.active.id);
    const stage = e.over?.id as Stage | undefined;
    if (!it || !stage || stage === it.stage) return;
    items.setData((list) => list?.map((i) => (i.id === it.id ? { ...i, stage } : i)) ?? null);
    try { await moveItem(it, stage, it.due_date); } catch (err) { toast((err as Error).message, 'error'); }
    void items.reload();
  }

  const byStage = (s: Stage) => (items.data ?? []).filter((i) => i.stage === s);

  return (
    <div className="page page-wide">
      <header className="page-head">
        <div><h1>Pipeline</h1><p className="muted">Ideas you plan to make: idea, scripted, filmed, posted. {edit ? 'Drag a card to move it.' : ''}</p></div>
        <div className="row wrap">
          {!!items.data?.length && <button className="btn btn-ghost btn-sm" onClick={() => downloadCsv(`${lib.name}-pipeline-${localDate()}.csv`, pipelineCsv(items.data!, people.data ?? [], products.data ?? []))}><Download /> Export CSV</button>}
          {edit && <button className="btn btn-primary" onClick={() => setOpen({ item: null })}><Plus /> New idea</button>}
        </div>
      </header>
      {!items.data && !items.error && <SkeletonRows rows={3} height={90} />}
      {items.error && <Notice>{items.error}</Notice>}
      {items.data?.length === 0 && (
        <Empty icon={<KanbanSquare />} title="The pipeline is empty">Open any saved video and press Add to pipeline, or add an item here.</Empty>
      )}
      {items.data && items.data.length > 0 && (
        <DndContext sensors={sensors} onDragEnd={onDragEnd}>
          <div className="board">
            {STAGES.map((s) => (
              <Column key={s.id} id={s.id} label={s.label} count={byStage(s.id).length} onAdd={edit ? () => setOpen({ item: null, stage: s.id }) : undefined}>
                {byStage(s.id).map((it) => <Card key={it.id} item={it} people={people.data ?? []} draggable={edit} onOpen={() => setOpen({ item: it })} />)}
              </Column>
            ))}
          </div>
        </DndContext>
      )}
      {open && <ItemModal item={open.item} libraryId={lib.id} people={people.data ?? []} canEdit={edit} defaults={{ stage: open.stage }} onClose={() => setOpen(null)} onSaved={() => void items.reload()} />}
    </div>
  );
}

function Column({ id, label, count, onAdd, children }: { id: Stage; label: string; count: number; onAdd?: () => void; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <section ref={setNodeRef} className={`column ${isOver ? 'is-over' : ''}`} aria-label={label}>
      <header className="column-head"><span className={`stage-dot stage-${id}`} /><h2>{label}</h2><span className="count">{count}</span>
        {onAdd && <button className="btn btn-ghost btn-icon btn-sm" onClick={onAdd} aria-label={`Add to ${label}`}><Plus /></button>}</header>
      <div className="column-body">{children}</div>
    </section>
  );
}

function Card({ item, people, draggable, onOpen }: { item: PipelineItem; people: Person[]; draggable: boolean; onOpen: () => void }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: item.id, disabled: !draggable });
  const who = people.find((p) => p.user_id === item.assignee_id);
  // Local date, not UTC: in Australia the UTC date is still yesterday every morning
  const overdue = isOverdue(item.due_date, item.stage);
  const plan = repurposeProgress(item);
  return (
    <article ref={setNodeRef} className={`kcard ${isDragging ? 'is-dragging' : ''}`} style={transform ? { transform: `translate(${transform.x}px, ${transform.y}px)` } : undefined}
      {...attributes} {...listeners} onClick={onOpen} onKeyDown={(e) => { if (e.key === 'Enter') onOpen(); listeners?.onKeyDown?.(e); }}>
      <p className="kcard-title">{item.title}</p>
      {item.angle && <p className="kcard-angle small">{item.angle}</p>}
      {item.hook && <p className="kcard-hook small">“{item.hook}”</p>}
      {(plan.total > 0 || item.script) && (
        <div className="row wrap kcard-tags">
          {item.platforms.map((p) => <span key={p} className={`chip ${item.repurpose?.[p] ? 'chip-done' : ''}`} title={item.repurpose?.[p] ? 'Posted' : 'Not posted yet'}>{POST_PLATFORMS.find((x) => x.id === p)?.label ?? p}{item.repurpose?.[p] ? ' ✓' : ''}</span>)}
          {item.script && <span className="chip chip-ai" title="Has an AI script or brief"><Sparkles /> {String((item.script as { kind?: string }).kind) === 'brief' ? 'Brief' : 'Script'}</span>}
        </div>
      )}
      <div className="row-between small">
        {item.due_date ? <span className={`row-xs ${overdue ? 'danger-text' : 'faint'}`}><CalendarDays /> {new Date(item.due_date + 'T00:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span> : <span />}
        {who && <span className="avatar avatar-sm" title={who.display_name}>{initials(who.display_name)}</span>}
      </div>
    </article>
  );
}
