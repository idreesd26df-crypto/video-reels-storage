import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { sb } from '../lib/client';
import { editItem, type Person, type PipelineItem } from '../lib/pipeline';
import { STAGES, type Stage } from '../lib/model';
import { go } from '../lib/router';
import { Field, Modal, useToast } from '../ui/kit';

/** Create (item = null) or edit a pipeline item. */
export function ItemModal({ item, libraryId, people, canEdit, defaults, onClose, onSaved }: {
  item: PipelineItem | null; libraryId: string; people: Person[]; canEdit: boolean; defaults?: { stage?: Stage; due_date?: string };
  onClose: () => void; onSaved: () => void;
}) {
  const toast = useToast();
  const [title, setTitle] = useState(item?.title ?? '');
  const [due, setDue] = useState(item?.due_date ?? defaults?.due_date ?? '');
  const [stage, setStage] = useState<Stage>(item?.stage ?? defaults?.stage ?? 'saved');
  const [assignee, setAssignee] = useState(item?.assignee_id ?? '');
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    try {
      const values = { title: title.trim().slice(0, 200), due_date: due || null, assignee_id: assignee || null };
      if (item) {
        await editItem(item, values);
        if (stage !== item.stage) {
          const { error } = await sb().rpc('move_pipeline_item', { item: item.id, new_stage: stage, new_due: values.due_date, expected_version: item.version + 1 });
          if (error) throw new Error(error.message);
        }
      } else {
        const { error } = await sb().from('pipeline_items').insert({ library_id: libraryId, stage, ...values });
        if (error) throw new Error(error.message);
      }
      toast(item ? 'Saved' : 'Added');
      onSaved(); onClose();
    } catch (err) { toast((err as Error).message, 'error'); onSaved(); } finally { setBusy(false); }
  }
  async function remove() {
    if (!item || !confirm('Delete this item?')) return;
    const { error } = await sb().from('pipeline_items').delete().eq('id', item.id);
    if (error) toast(error.message, 'error'); else { onSaved(); onClose(); }
  }

  return (
    <Modal title={item ? 'Edit item' : 'New item'} onClose={onClose}>
      <form className="stack" onSubmit={save}>
        <Field label="Title"><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} disabled={!canEdit} maxLength={200} autoFocus placeholder="Remake: 3 gadgets under $20" /></Field>
        <div className="grid-2">
          <Field label="Stage">
            <select className="select" value={stage} onChange={(e) => setStage(e.target.value as Stage)} disabled={!canEdit}>{STAGES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}</select>
          </Field>
          <Field label="Due date"><input className="input" type="date" value={due} onChange={(e) => setDue(e.target.value)} disabled={!canEdit} /></Field>
        </div>
        <Field label="Assigned to">
          <select className="select" value={assignee} onChange={(e) => setAssignee(e.target.value)} disabled={!canEdit}>
            <option value="">Nobody</option>{people.filter((p) => p.role !== 'viewer').map((p) => <option key={p.user_id} value={p.user_id}>{p.display_name}</option>)}
          </select>
        </Field>
        <div className="row-between">
          <div className="row">
            {item?.video_id && <button type="button" className="btn btn-ghost btn-sm" onClick={() => { onClose(); go(`video/${item.video_id}`); }}>Open saved video</button>}
            {item && canEdit && <button type="button" className="btn btn-ghost btn-sm danger-text" onClick={remove}><Trash2 /> Delete</button>}
          </div>
          {canEdit && <button className="btn btn-primary" disabled={busy || !title.trim()}>{item ? 'Save' : 'Add'}</button>}
        </div>
      </form>
    </Modal>
  );
}
