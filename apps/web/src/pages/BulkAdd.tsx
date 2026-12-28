import { useState } from 'react';
import { Wand2 } from 'lucide-react';
import { must, useLive } from '../lib/data';
import { sb } from '../lib/client';
import { localDate } from '../lib/dates';
import { createIdeas, loadSeries, POST_PLATFORMS, type Person, type PostPlatform } from '../lib/pipeline';
import { episodes, ideasPrompt, KINDS, lines, MAX_BULK, readIdeas, variations, type Kind } from '../lib/work';
import { onChannels, planDays, shareOut, type Channel } from '../lib/channels';
import { Field, Modal, useToast } from '../ui/kit';
import { copyText } from './Assist';
import { ChannelPick } from './Channels';

type Way = 'list' | 'episodes' | 'test';
const WAYS: { id: Way; label: string }[] = [{ id: 'list', label: 'A list' }, { id: 'episodes', label: 'Episodes' }, { id: 'test', label: 'Ad versions' }];
const EACH = 'each'; // share the ideas between everyone
export const day = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });

/** The first posting day, how many a day, and whether weekends count. */
export function PlanFields({ plan, set, each }: { /** Each channel gets this many a day */ each?: boolean; plan: { start: string; perDay: number; weekdays: boolean }; set: (p: { start: string; perDay: number; weekdays: boolean }) => void }) {
  return (<>
    <div className="grid-2">
      <Field label="First day"><input className="input" type="date" value={plan.start} onChange={(e) => set({ ...plan, start: e.target.value })} /></Field>
      <Field label={each ? 'Videos a day, on each channel' : 'Videos a day'}><input className="input" type="number" min={1} max={50} value={plan.perDay} onChange={(e) => set({ ...plan, perDay: Math.min(50, Math.max(1, Math.round(Number(e.target.value)) || 1)) })} /></Field>
    </div>
    <label className="check small"><input type="checkbox" checked={plan.weekdays} onChange={(e) => set({ ...plan, weekdays: e.target.checked })} /> Monday to Friday only</label>
  </>);
}

/** Many ideas in one go: a pasted list, the episodes of a series, or every hook with every angle for a product. */
export function BulkAdd({ libraryId, people, channels, onClose, onSaved }: { libraryId: string; people: Person[]; channels: Channel[]; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const products = useLive(async () => must(sb().from('products').select('id, name, winning_angle').eq('library_id', libraryId).order('name')) as Promise<{ id: string; name: string; winning_angle: string | null }[]>, [], libraryId);
  const seriesNames = useLive(() => loadSeries(libraryId), [], libraryId);
  const [way, setWay] = useState<Way>('list');
  const [kind, setKind] = useState<Kind>('content');
  const [series, setSeries] = useState('');
  const [productId, setProductId] = useState('');
  const [list, setList] = useState('');
  const [about, setAbout] = useState('');
  const [from, setFrom] = useState(1);
  const [count, setCount] = useState(10);
  const [hooks, setHooks] = useState('');
  const [angles, setAngles] = useState('');
  const [platforms, setPlatforms] = useState<PostPlatform[]>([]);
  const [goes, setGoes] = useState<{ ids: string[]; each: boolean }>({ ids: [], each: true });
  const [who, setWho] = useState('');
  const [plan, setPlan] = useState({ start: '', perDay: 1, weekdays: false });
  const [busy, setBusy] = useState(false);
  const product = products.data?.find((p) => p.id === productId);
  const makers = people.filter((p) => p.role !== 'viewer');

  const ideas = way === 'list' ? readIdeas(list) : way === 'episodes' ? (series.trim() ? episodes(series, from, count) : []) : variations(series.trim() || product?.name || '', lines(hooks), lines(angles));
  const sets = shareOut(Math.min(ideas.length, MAX_BULK), goes.ids, goes.each);
  const dates = plan.start ? planDays(sets, plan) : [], inOrder = [...dates].sort();
  const pick = (w: Way) => { setWay(w); if (w === 'episodes') setKind('film'); if (w === 'test') setKind('ad'); };

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!ideas.length || ideas.length > MAX_BULK) return;
    setBusy(true);
    try {
      await createIdeas(libraryId, ideas.map((i, n) => ({ title: i.title, hook: i.hook, angle: i.angle ?? null, kind, series: series.trim().slice(0, 120) || null, product_id: productId || null, ...onChannels({ work: {}, platforms, repurpose: {} }, sets[n]!, channels), stage: 'saved' as const,
        due_date: dates[n] ?? null, assignee_id: who === EACH ? makers[n % makers.length]!.user_id : who || null })));
      toast(`${ideas.length} ${ideas.length === 1 ? 'idea' : 'ideas'} added`); onSaved(); onClose();
    } catch (err) { toast((err as Error).message, 'error'); setBusy(false); }
  }
  return (
    <Modal title="Add many ideas" onClose={onClose}>
      <form className="stack" onSubmit={add}>
        <div className="segmented" role="radiogroup" aria-label="How">{WAYS.map((w) => <button key={w.id} type="button" role="radio" aria-checked={way === w.id} onClick={() => pick(w.id)}>{w.label}</button>)}</div>
        <div className="grid-2">
          <Field label="Type"><select className="select" value={kind} onChange={(e) => setKind(e.target.value as Kind)}>{KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}</select></Field>
          <Field label={way === 'episodes' ? 'Series name' : 'Series or campaign'}><input className="input" list="vl-series-bulk" value={series} onChange={(e) => setSeries(e.target.value)} maxLength={120} required={way === 'episodes'} /></Field>
          <datalist id="vl-series-bulk">{seriesNames.data?.map((s) => <option key={s} value={s} />)}</datalist>
        </div>
        {way !== 'episodes' && <Field label="Product"><select className="select" value={productId} onChange={(e) => setProductId(e.target.value)}><option value="">None</option>{products.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>}
        {way === 'list' && (<>
          <Field label="Ideas, one on each line" hint="Add the first line people hear after a |, if you have it: title | hook"><textarea className="textarea" rows={6} value={list} onChange={(e) => setList(e.target.value)} placeholder={'3 gadgets under $20 | Stop overpaying for these\nDesk setup in 60 seconds'} /></Field>
          <details className="script-box">
            <summary>Get a list from AI, free</summary>
            <Field label="What about"><input className="input" value={about} onChange={(e) => setAbout(e.target.value)} maxLength={300} placeholder={product?.name ?? 'Kitchen gadgets for small flats'} /></Field>
            <div className="row wrap"><button type="button" className="btn btn-secondary btn-sm" onClick={async () => toast((await copyText(ideasPrompt(kind, [about.trim() || series.trim(), product?.name, product?.winning_angle].filter(Boolean).join('. '), 20))) ? 'Prompt copied. Paste it into any AI chat, then paste its answer here.' : 'Copy failed')}><Wand2 /> Copy a prompt for 20 ideas</button></div>
          </details>
        </>)}
        {way === 'episodes' && <div className="grid-2">
          <Field label="From episode"><input className="input" type="number" min={1} max={9999} value={from} onChange={(e) => setFrom(Math.max(1, Math.round(Number(e.target.value)) || 1))} /></Field>
          <Field label="How many"><input className="input" type="number" min={1} max={MAX_BULK} value={count} onChange={(e) => setCount(Math.min(MAX_BULK, Math.max(1, Math.round(Number(e.target.value)) || 1)))} /></Field>
        </div>}
        {way === 'test' && (<>
          <Field label="Hooks, one on each line"><textarea className="textarea" rows={4} value={hooks} onChange={(e) => setHooks(e.target.value)} placeholder={'Stop buying bottled water\nI was wrong about this mug'} /></Field>
          <Field label="Angles, one on each line (optional)" hint="Every hook is paired with every angle"><textarea className="textarea" rows={2} value={angles} onChange={(e) => setAngles(e.target.value)} placeholder={'Students on a budget\nGift for a parent'} /></Field>
        </>)}
        <ChannelPick channels={channels} ids={goes.ids} each={goes.each} set={(ids, each) => setGoes({ ids, each })} />
        <fieldset className="fieldset"><legend className="label">Post on</legend>
          <div className="row wrap">{POST_PLATFORMS.map((p) => <button key={p.id} type="button" className="chip chip-toggle" aria-pressed={platforms.includes(p.id)} onClick={() => setPlatforms((c) => (c.includes(p.id) ? c.filter((x) => x !== p.id) : [...c, p.id]))}>{p.label}</button>)}</div>
        </fieldset>
        <Field label="Assigned to"><select className="select" value={who} onChange={(e) => setWho(e.target.value)}><option value="">Nobody</option>{makers.length > 1 && <option value={EACH}>Share between everyone</option>}{makers.map((p) => <option key={p.user_id} value={p.user_id}>{p.display_name}</option>)}</select></Field>
        <PlanFields plan={plan} set={setPlan} each={goes.each && goes.ids.length > 1} />
        <div className="row-between sheet-actions">
          <span className={`small ${ideas.length > MAX_BULK ? 'danger-text' : 'muted'}`} role="status">{ideas.length > MAX_BULK ? `${ideas.length} ideas: at most ${MAX_BULK} at once` : !ideas.length ? 'No ideas yet' : dates.length ? `${day(inOrder[0]!)} to ${day(inOrder.at(-1)!)}` : 'Without dates'}</span>
          <button className="btn btn-primary" disabled={busy || !ideas.length || ideas.length > MAX_BULK}>Add {ideas.length || ''} {ideas.length === 1 ? 'idea' : 'ideas'}</button>
        </div>
      </form>
    </Modal>
  );
}
