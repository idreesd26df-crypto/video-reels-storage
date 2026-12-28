import { useState } from 'react';
import { ArrowDown, ArrowUp, Copy, Download, Plus, Trash2, Wand2 } from 'lucide-react';
import { sb } from '../lib/client';
import { must } from '../lib/data';
import { downloadText } from '../lib/csv';
import { editMany, type PipelineItem } from '../lib/pipeline';
import { clipPrompt, MAX_SHOTS, picturePrompt, readShots, shotsFromScript, shotsPrompt, shotsText, type Shot, type Work } from '../lib/work';
import { Field, Modal, useToast } from '../ui/kit';
import { copyText } from './Assist';

/** An idea's shots: what each picture shows, what moves and what is said, with prompts to paste into any AI picture or video tool. */
export function ShotList({ item, libraryId, product, canEdit, onSave, onOthers, onClose }: {
  item: PipelineItem; libraryId: string; product?: string | null; canEdit: boolean; onSave: (put: Pick<Work, 'look' | 'shots'>) => Promise<void>; onOthers: () => void; onClose: () => void;
}) {
  const toast = useToast();
  const [look, setLook] = useState(item.work.look ?? '');
  const [shots, setShots] = useState<Shot[]>(item.work.shots ?? []);
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState(false);
  const found = readShots(answer);
  const fromScript = shots.length ? [] : shotsFromScript(item).slice(0, MAX_SHOTS);
  const seconds = shots.reduce((n, s) => n + (s.seconds ?? 0), 0);
  const put = (i: number, v: Partial<Shot>) => setShots((l) => l.map((s, n) => (n === i ? { ...s, ...v } : s)));
  const swap = (i: number, j: number) => setShots((l) => { const n = [...l]; [n[i], n[j]] = [n[j]!, n[i]!]; return n; });
  const copy = async (text: string, what: string) => { const ok = await copyText(text); toast(ok ? `${what} copied` : 'Copy failed', ok ? 'info' : 'error'); };
  const take = (add: boolean) => { setShots((l) => [...(add ? l : []), ...found.shots].slice(0, MAX_SHOTS)); if (found.look && (!look.trim() || !add)) setLook(found.look); setAnswer(''); };
  /** Closing keeps the work: a long shot list must not be lost to a stray Escape. */
  async function close() {
    if (busy) return;
    const changed = look.trim() !== (item.work.look ?? '') || JSON.stringify(shots) !== JSON.stringify(item.work.shots ?? []);
    if (!canEdit || !changed) return onClose();
    setBusy(true);
    try { await onSave({ look: look.trim(), shots }); toast('Shots saved'); onClose(); } catch { setBusy(false); /* the message is already shown */ }
  }
  async function shareLook() {
    setBusy(true);
    try {
      const rest = (await must(sb().from('pipeline_items').select('id, version, work').eq('library_id', libraryId).eq('series', item.series!).neq('id', item.id).neq('stage', 'posted'))) as unknown as PipelineItem[];
      const failed = await editMany(rest, (o) => ({ work: { ...o.work, look: look.trim() } }));
      toast(failed ? `${failed} of ${rest.length} could not be changed; try again` : rest.length ? `The look is now in ${rest.length} more ${rest.length === 1 ? 'idea' : 'ideas'} of ${item.series}` : `No other open ideas in ${item.series} yet`, failed ? 'error' : 'info');
    } catch (e) { toast((e as Error).message, 'error'); }
    setBusy(false); onOthers();
  }
  return (
    <Modal title="Shots" onClose={() => void close()}>
      <div className="stack">
        <Field label="Look, the same in every shot" hint="Each character (age, face, hair, clothes), the place, light and camera. It goes into every prompt, so faces and style stay the same.">
          <textarea className="textarea" rows={3} value={look} onChange={(e) => setLook(e.target.value)} disabled={!canEdit} maxLength={1500} placeholder="Mia, 25, short black hair, red coat. Rainy street at night, neon light, 35mm film look" />
        </Field>
        {canEdit && item.series && look.trim() && <div><button className="btn btn-ghost btn-sm" disabled={busy} onClick={() => void shareLook()}>Use this look in all of {item.series}</button></div>}
        {canEdit && (
          <details className="script-box" open={!shots.length}>
            <summary>Write the shots with AI, free</summary>
            <ol className="small muted steps-how"><li>Copy the prompt and paste it into any AI chat (ChatGPT, Gemini, Claude).</li><li>Paste its answer below.</li></ol>
            <div className="row wrap"><button className="btn btn-secondary btn-sm" onClick={() => void copy(shotsPrompt({ ...item, work: { ...item.work, look: look.trim() } }, product), 'Prompt')}><Wand2 /> Copy the prompt</button></div>
            <textarea className="textarea" rows={3} value={answer} onChange={(e) => setAnswer(e.target.value)} aria-label="The AI's answer" placeholder="picture | movement | spoken line | seconds" />
            {answer.trim() && (found.shots.length
              ? <div className="row wrap"><button className="btn btn-primary btn-sm" onClick={() => take(false)}>{shots.length ? 'Replace the list with' : 'Use'} these {found.shots.length} shots</button>{shots.length > 0 && <button className="btn btn-secondary btn-sm" onClick={() => take(true)}>Add them to the end</button>}</div>
              : <p className="small danger-text">No shots found. Each line needs: picture | movement | spoken line | seconds</p>)}
          </details>
        )}
        {shots.length > 0 && (
          <div className="row-between wrap">
            <span className="small muted">{shots.filter((s) => s.done).length} of {shots.length} made{seconds ? ` · ${Math.round(seconds)} seconds` : ''}</span>
            <span className="row wrap"><button className="btn btn-ghost btn-sm" onClick={() => void copy(shotsText(item.title, shots, look), 'All prompts')}><Copy /> Copy all</button>
              <button className="btn btn-ghost btn-sm" onClick={() => downloadText(`${item.title}-shots.txt`, shotsText(item.title, shots, look))}><Download /> Text file</button></span>
          </div>
        )}
        <ol className="shot-list" aria-label="Shots">
          {shots.map((s, i) => (
            <li key={i} className={s.done ? 'is-done' : ''}>
              <div className="row-between">
                <label className="check"><input type="checkbox" checked={!!s.done} disabled={!canEdit} onChange={(e) => put(i, { done: e.target.checked })} /> <strong>Shot {i + 1}</strong></label>
                {canEdit && <span className="row-xs">
                  <button className="btn btn-ghost btn-icon btn-sm" disabled={i === 0} onClick={() => swap(i, i - 1)} aria-label={`Move shot ${i + 1} up`}><ArrowUp /></button>
                  <button className="btn btn-ghost btn-icon btn-sm" disabled={i === shots.length - 1} onClick={() => swap(i, i + 1)} aria-label={`Move shot ${i + 1} down`}><ArrowDown /></button>
                  <button className="btn btn-ghost btn-icon btn-sm" onClick={() => setShots((l) => l.filter((_, n) => n !== i))} aria-label={`Delete shot ${i + 1}`}><Trash2 /></button></span>}
              </div>
              <textarea className="textarea" rows={2} value={s.picture} onChange={(e) => put(i, { picture: e.target.value })} disabled={!canEdit} maxLength={600} aria-label={`Shot ${i + 1}: picture`} placeholder="What the picture shows" />
              <input className="input" value={s.motion} onChange={(e) => put(i, { motion: e.target.value })} disabled={!canEdit} maxLength={300} aria-label={`Shot ${i + 1}: movement`} placeholder="What moves, and the camera" />
              <div className="shot-say">
                <input className="input" value={s.line} onChange={(e) => put(i, { line: e.target.value })} disabled={!canEdit} maxLength={300} aria-label={`Shot ${i + 1}: spoken line`} placeholder="Spoken line, if any" />
                <input className="input" type="number" min={1} max={120} step="any" value={s.seconds ?? ''} onChange={(e) => put(i, { seconds: Number(e.target.value) > 0 ? Number(e.target.value) : null })} disabled={!canEdit} aria-label={`Shot ${i + 1}: seconds`} placeholder="sec" />
              </div>
              <div className="row wrap">
                <button className="btn btn-secondary btn-sm" disabled={!s.picture.trim()} onClick={() => void copy(picturePrompt(s, look), 'Picture prompt')}><Copy /> Picture</button>
                <button className="btn btn-secondary btn-sm" disabled={!s.motion.trim() && !s.picture.trim()} onClick={() => void copy(clipPrompt(s, look), 'Clip prompt')}><Copy /> Clip</button>
                {s.line.trim() && <button className="btn btn-secondary btn-sm" onClick={() => void copy(s.line.trim(), 'Line')}><Copy /> Voice</button>}
              </div>
            </li>
          ))}
        </ol>
        {canEdit && <div className="row wrap">
          <button className="btn btn-secondary btn-sm" disabled={shots.length >= MAX_SHOTS} onClick={() => setShots((l) => [...l, { picture: '', motion: '', line: '', seconds: null }])}><Plus /> Add a shot</button>
          {fromScript.length > 0 && <button className="btn btn-secondary btn-sm" onClick={() => setShots(fromScript)}>Start from the script ({fromScript.length})</button>}
        </div>}
        <div className="row-end"><button className="btn btn-primary" disabled={busy} onClick={() => void close()}>{canEdit ? 'Save and close' : 'Close'}</button></div>
      </div>
    </Modal>
  );
}
