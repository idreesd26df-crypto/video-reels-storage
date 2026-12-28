import { useState } from 'react';
import { ExternalLink, Megaphone, Pencil, Plus } from 'lucide-react';
import { sb } from '../lib/client';
import { platformLabel, readChannels, type Channel, type ChannelPlan } from '../lib/channels';
import { POST_PLATFORMS, type PostPlatform } from '../lib/pipeline';
import { Empty, Field, Modal, useDialog, useToast } from '../ui/kit';
import { day } from './BulkAdd';
import { AddedBy } from '../ui/added-by';

/** Every channel you post on: how full its next 7 days are, what is ready, and which one needs videos first. */
export function ChannelsView({ plans, edit, onAdd, onEdit, onShow }: { plans: ChannelPlan[]; edit: boolean; onAdd: () => void; onEdit: (c: Channel) => void; onShow: (c: Channel) => void }) {
  if (!plans.length) return <Empty icon={<Megaphone />} title="No channels yet" action={edit && <button className="btn btn-primary" onClick={onAdd}><Plus /> Add channels</button>}>Add the channels and accounts you post on, all at once. You then see which one is running out of videos.</Empty>;
  const need = plans.filter((p) => p.short).length, short = plans.reduce((n, p) => n + p.short, 0);
  return (
    <section className="card result-group">
      <div className="row-between wrap">
        <div><h2>{plans.length} {plans.length === 1 ? 'channel' : 'channels'}</h2><p className="small muted">{need ? `${need} ${need === 1 ? 'needs' : 'need'} ${short} more ${short === 1 ? 'video' : 'videos'} for the next 7 days. The emptiest come first.` : 'Every channel has enough planned for the next 7 days.'}</p></div>
        {edit && <button className="btn btn-secondary btn-sm" onClick={onAdd}><Plus /> Add channels</button>}
      </div>
      <div className="table-scroll"><table className="result-table channel-table">
        <thead><tr><th>Channel</th><th>Next 7 days</th><th title="Made, waiting to be posted">Ready</th><th title="Every idea not posted here yet">In work</th><th>Late</th><th>Planned until</th><th>Last posted</th><th /></tr></thead>
        <tbody>{plans.map(({ channel: c, ...p }) => (
          <tr key={c.id}>
            <td><button className="next-open" onClick={() => onShow(c)} title="Show its ideas"><span className="next-title">{c.name}</span><span className="small faint">{[platformLabel(c.platform), c.niche].filter(Boolean).join(' · ')}</span></button></td>
            <td className={p.short ? 'danger-text' : ''}>{p.week} of {c.per_week}</td><td>{p.ready}</td><td>{p.waiting}</td><td className={p.late ? 'danger-text' : ''}>{p.late}</td>
            <td>{p.until ? day(p.until) : '–'}</td><td>{p.last ? day(p.last) : '–'}</td>
            <td>{c.url && <a className="btn btn-ghost btn-icon btn-sm" href={c.url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${c.name}`}><ExternalLink /></a>}{edit && <button className="btn btn-ghost btn-icon btn-sm" onClick={() => onEdit(c)} aria-label={`Edit ${c.name}`}><Pencil /></button>}</td>
          </tr>))}</tbody>
      </table></div>
    </section>
  );
}

/** Many channels from pasted links or names. */
export function AddChannels({ libraryId, have, onClose, onSaved }: { libraryId: string; have: Channel[]; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [text, setText] = useState('');
  const [platform, setPlatform] = useState<PostPlatform>('tiktok');
  const [perWeek, setPerWeek] = useState(7);
  const [busy, setBusy] = useState(false);
  const found = readChannels(text, platform, perWeek);
  const fresh = found.filter((c) => !have.some((h) => h.platform === c.platform && h.name.toLowerCase() === c.name.toLowerCase()));
  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const { error } = await sb().from('channels').insert(fresh.map((c) => ({ library_id: libraryId, ...c })));
    setBusy(false);
    if (error) return toast(error.message, 'error');
    toast(`${fresh.length} ${fresh.length === 1 ? 'channel' : 'channels'} added`); onSaved(); onClose();
  }
  return (
    <Modal title="Add channels" onClose={onClose}>
      <form className="stack" onSubmit={add}>
        <Field label="Your channels, one on each line" hint="A profile link is enough. Or: name | link | videos a week"><textarea className="textarea" rows={6} autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder={'https://www.tiktok.com/@yourchannel\nKitchen facts | https://www.youtube.com/@kitchenfacts | 14'} /></Field>
        <div className="grid-2">
          <Field label="Platform" hint="For lines without a link; YouTube links are Shorts unless you pick YouTube"><select className="select" value={platform} onChange={(e) => setPlatform(e.target.value as PostPlatform)}>{POST_PLATFORMS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select></Field>
          <Field label="Videos a week, each"><input className="input" type="number" min={0} max={500} value={perWeek} onChange={(e) => setPerWeek(Math.min(500, Math.max(0, Math.round(Number(e.target.value)) || 0)))} /></Field>
        </div>
        {found.length > 0 && <p className="small muted" role="status">{POST_PLATFORMS.map((p) => [p.label, fresh.filter((c) => c.platform === p.id).length] as const).filter(([, n]) => n).map(([l, n]) => `${n} ${l}`).join(', ') || 'Nothing new'}{found.length > fresh.length ? ` · ${found.length - fresh.length} already here` : ''}</p>}
        <div className="row-end"><button className="btn btn-primary" disabled={busy || !fresh.length}>Add {fresh.length || ''} {fresh.length === 1 ? 'channel' : 'channels'}</button></div>
      </form>
    </Modal>
  );
}

export function EditChannel({ channel, onClose, onSaved }: { channel: Channel; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const dialog = useDialog();
  const [c, setC] = useState({ name: channel.name, platform: channel.platform, url: channel.url ?? '', niche: channel.niche ?? '', per_week: channel.per_week });
  const [busy, setBusy] = useState(false);
  const run = async (q: PromiseLike<{ error: { message: string } | null }>, done: string) => { setBusy(true); const { error } = await q; setBusy(false); if (error) return toast(error.message, 'error'); toast(done); onSaved(); onClose(); };
  const url = c.url.trim();
  return (
    <Modal title="Edit channel" onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); void run(sb().from('channels').update({ ...c, name: c.name.trim(), url: url ? (/^https?:\/\//i.test(url) ? url : `https://${url}`) : null, niche: c.niche.trim() || null }).eq('id', channel.id), 'Saved'); }}>
        <Field label="Name"><input className="input" value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} maxLength={80} required /></Field>
        <div className="grid-2">
          <Field label="Platform"><select className="select" value={c.platform} onChange={(e) => setC({ ...c, platform: e.target.value as PostPlatform })}>{POST_PLATFORMS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select></Field>
          <Field label="Videos a week"><input className="input" type="number" min={0} max={500} value={c.per_week} onChange={(e) => setC({ ...c, per_week: Math.min(500, Math.max(0, Math.round(Number(e.target.value)) || 0)) })} /></Field>
        </div>
        <Field label="Link"><input className="input" value={c.url} onChange={(e) => setC({ ...c, url: e.target.value })} maxLength={490} placeholder="https://" /></Field>
        <Field label="Niche or note"><input className="input" value={c.niche} onChange={(e) => setC({ ...c, niche: e.target.value })} maxLength={200} placeholder="Kitchen gadgets, US" /></Field>
        <AddedBy lib={channel.library_id ?? ''} by={channel.added_by} at={channel.created_at} />
        <div className="row-between sheet-actions">
          <button type="button" className="btn btn-ghost btn-sm danger-text" disabled={busy} onClick={async () => { if (await dialog.confirm({ title: `Delete "${channel.name}"?`, text: 'Its ideas stay in the pipeline, without this channel. Your real account is not touched.', ok: 'Delete', danger: true })) void run(sb().from('channels').delete().eq('id', channel.id), 'Channel deleted'); }}>Delete</button>
          <button className="btn btn-primary" disabled={busy || !c.name.trim()}>Save</button>
        </div>
      </form>
    </Modal>
  );
}

/** Which channels ideas go on, and whether each idea goes on all of them or they are shared out. */
export function ChannelPick({ channels, ids, each, set }: { channels: Channel[]; ids: string[]; each: boolean; set: (ids: string[], each: boolean) => void }) {
  if (!channels.length) return null;
  const on = POST_PLATFORMS.filter((p) => channels.some((c) => c.platform === p.id));
  return (
    <fieldset className="fieldset">
      <legend className="label">Channels{ids.length ? ` (${ids.length})` : ''}</legend>
      <div className="row wrap small">{on.map((p) => { const of = channels.filter((c) => c.platform === p.id).map((c) => c.id), full = of.every((id) => ids.includes(id));
        return <button key={p.id} type="button" className="btn btn-ghost btn-sm" onClick={() => set(full ? ids.filter((id) => !of.includes(id)) : [...new Set([...ids, ...of])], each)}>{full ? 'Clear' : 'All'} {p.label} ({of.length})</button>; })}</div>
      <div className="row wrap channel-chips">{channels.map((c) => <button key={c.id} type="button" className="chip chip-toggle" aria-pressed={ids.includes(c.id)} title={platformLabel(c.platform)} onClick={() => set(ids.includes(c.id) ? ids.filter((x) => x !== c.id) : [...ids, c.id], each)}>{c.name}</button>)}</div>
      {ids.length > 1 && <div className="segmented" role="radiogroup" aria-label="How to share them">
        <button type="button" role="radio" aria-checked={each} onClick={() => set(ids, true)}>One channel each</button>
        <button type="button" role="radio" aria-checked={!each} onClick={() => set(ids, false)}>Every video on all</button></div>}
    </fieldset>
  );
}
