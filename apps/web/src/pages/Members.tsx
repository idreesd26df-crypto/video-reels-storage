import { useState } from 'react';
import { Users, Link2, Copy, Trash2, LogOut, UserPlus, Pause, Play, KeyRound } from 'lucide-react';
import { sb } from '../lib/client';
import { inviteHash } from '../lib/invite-link';
import { useLive, must } from '../lib/data';
import { loadChannels, type Channel } from '../lib/channels';
import { useSession } from '../lib/session';
import { ACCESS, accessLabel, accessOf, AREAS, areasText, forgetNames, levelOf, loadMembers, rightsFor, withLevel, type Access, type Level, type Member, type Rights } from '../lib/team';
import { go } from '../lib/router';
import { Avatar, Empty, Modal, Notice, useDialog, useToast } from '../ui/kit';

interface Invite extends Rights { code: string; expires_at: string; used_at: string | null }

/** The friend opens the link and signs in with Google or email (or creates an account) to join. */
export const inviteLink = (code: string) => `${location.origin}${location.pathname}${inviteHash(code)}`;

export function MembersPage() {
  const { library, userId, reloadLibraries } = useSession();
  const lib = library!;
  const owner = lib.role === 'owner';
  const toast = useToast();
  const dialog = useDialog();
  const people = useLive(() => loadMembers(lib.id), ['library_members'], lib.id);
  const invites = useLive(async () => (owner ? must(sb().from('invites').select('code, role, areas, manager, expires_at, used_at').eq('library_id', lib.id).is('used_by', null)
    .gt('expires_at', new Date().toISOString()).order('expires_at', { ascending: false })) as Promise<Invite[]> : []), [], lib.id);
  const channels = useLive(() => (owner ? loadChannels(lib.id) : Promise.resolve([])), [], lib.id);
  const [name, setName] = useState(lib.name);
  const [changing, setChanging] = useState<Member | 'invite' | null>(null);

  const err = (e: { message: string } | null) => { if (e) toast(e.message, 'error'); return !!e; };

  async function change(p: Member, values: Partial<Member>, done: string) {
    if (!err((await sb().from('library_members').update(values).eq('library_id', lib.id).eq('user_id', p.user_id)).error)) { toast(done); void people.reload(); }
  }
  async function pause(p: Member) {
    if (!p.paused && !(await dialog.confirm({ title: `Pause ${p.display_name}?`, text: 'They can’t open this library until you resume them. Their work and tasks stay.', ok: 'Pause' }))) return;
    await change(p, { paused: !p.paused }, p.paused ? `${p.display_name} is back` : `${p.display_name} is paused`);
  }
  async function removeMember(p: Member) {
    const { count } = await sb().from('tasks').select('id', { count: 'exact', head: true }).eq('library_id', lib.id).eq('assignee_id', p.user_id).neq('status', 'done');
    const open = count ? ` Their ${count === 1 ? 'open task stays' : `${count} open tasks stay`}; give ${count === 1 ? 'it' : 'them'} to someone else on Work.` : '';
    if (!(await dialog.confirm({ title: `Remove ${p.display_name}?`, text: `They lose access to ${lib.name} straight away. What they added stays.${open}`, ok: 'Remove', danger: true }))) return;
    if (!err((await sb().from('library_members').delete().eq('library_id', lib.id).eq('user_id', p.user_id)).error)) { toast(`${p.display_name} removed`); forgetNames(); void people.reload(); }
  }
  async function createInvite(r: Rights) {
    const { data, error } = await sb().from('invites').insert({ library_id: lib.id, role: r.role, areas: r.areas ?? null, manager: !!r.manager, created_by: userId }).select('code').single();
    if (err(error)) return;
    setChanging(null);
    await copy(inviteLink(data!.code));
    void invites.reload();
  }
  async function copy(text: string) {
    try { await navigator.clipboard.writeText(text); toast('Invite link copied'); } catch { await dialog.ask({ title: 'Copy this invite link', label: 'Invite link', value: text, ok: 'Done' }); }
  }
  async function revoke(code: string) {
    if (!err((await sb().from('invites').delete().eq('code', code)).error)) void invites.reload();
  }
  async function leave() {
    if (!(await dialog.confirm({ title: `Leave ${lib.name}?`, text: 'You will need a new invite to come back.', ok: 'Leave', danger: true }))) return;
    if (!err((await sb().rpc('leave_library', { lib: lib.id })).error)) { toast(`You left ${lib.name}`); await reloadLibraries(); go('library'); }
  }
  async function rename(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || name.trim() === lib.name) return;
    if (!err((await sb().from('libraries').update({ name: name.trim().slice(0, 80) }).eq('id', lib.id)).error)) { toast('Renamed'); await reloadLibraries(); }
  }
  async function deleteLibrary() {
    const typed = await dialog.ask({ title: `Delete ${lib.name}?`, text: 'This deletes the library and everything in it for every member. It cannot be undone.',
      label: `Type “${lib.name}” to confirm`, match: lib.name.trim(), ok: 'Delete library', danger: true });
    if (typed === null) return;
    if (!err((await sb().from('libraries').delete().eq('id', lib.id)).error)) { toast('Library deleted'); await reloadLibraries(); go('library'); }
  }

  return (
    <div className="page">
      <header className="page-head"><div><h1>Members</h1><p className="muted">Who works in {lib.name}, and what each person can open.</p></div>
        {owner && <button className="btn btn-primary" onClick={() => setChanging('invite')}><UserPlus /> Invite someone</button>}</header>
      {people.error && <Notice>{people.error}</Notice>}

      <ul className="card member-list" aria-label="People">
        {people.data?.map((p) => (
          <li key={p.user_id} className={p.paused ? 'is-paused' : ''}>
            <Avatar name={p.display_name} />
            <div className="grow stack-xs" style={{ minWidth: 0 }}>
              <span className="row-xs wrap"><strong>{p.display_name}</strong>{p.user_id === userId && <span className="faint small">(you)</span>}
                <span className={`badge badge-role-${p.role === 'owner' ? 'owner' : accessOf(p) === 'viewer' ? 'viewer' : 'editor'}`}>{!lib.areas || p.role === 'owner' || p.user_id === userId ? accessLabel(p) : 'Member'}</span>
                {p.paused && <span className="badge badge-neutral">Paused</span>}</span>
              {p.areas && <span className="small muted">{areasText(p.areas)}</span>}
            </div>
            {owner && p.role !== 'owner' && (
              <div className="row-xs">
                <button className="btn btn-secondary btn-sm" onClick={() => setChanging(p)} aria-label={`Change what ${p.display_name} can open`}><KeyRound /> Access</button>
                <button className="btn btn-ghost btn-icon btn-sm" onClick={() => void pause(p)} aria-label={`${p.paused ? 'Resume' : 'Pause'} ${p.display_name}`} title={p.paused ? 'Resume' : 'Pause'}>{p.paused ? <Play /> : <Pause />}</button>
                <button className="btn btn-ghost btn-icon btn-sm" onClick={() => void removeMember(p)} aria-label={`Remove ${p.display_name}`} title="Remove"><Trash2 /></button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {people.data?.length === 0 && <Empty icon={<Users />} title="No members" />}
      <p className="faint small">Only the owner manages members. The owner and managers give out tasks and approve work.</p>

      {owner && !!invites.data?.length && (
        <section className="card stack">
          <div><h2>Open invites</h2><p className="muted small">Send the link yourself. They open it and sign in with Google or email, or create an account. Each link works once and expires in 7 days.</p></div>
          <ul className="invite-list">
            {invites.data.map((i) => (
              <li key={i.code} className="row">
                <Link2 className="faint" aria-hidden />
                <code className="grow ellipsis">{inviteLink(i.code)}</code>
                <span className="badge badge-neutral" title={i.areas ? areasText(i.areas) : undefined}>{accessLabel(i)}</span>
                <span className="faint small">expires {new Date(i.expires_at).toLocaleDateString()}</span>
                <button className="btn btn-ghost btn-icon btn-sm" onClick={() => copy(inviteLink(i.code))} aria-label="Copy link"><Copy /></button>
                <button className="btn btn-ghost btn-icon btn-sm" onClick={() => revoke(i.code)} aria-label="Cancel invite"><Trash2 /></button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {owner ? (
        <section className="card stack">
          <h2>Library</h2>
          <form className="row" onSubmit={rename}>
            <input className="input grow" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} aria-label="Library name" />
            <button className="btn btn-secondary" disabled={!name.trim() || name.trim() === lib.name}>Rename</button>
          </form>
          <div className="danger-zone row-between">
            <div><strong>Delete this library</strong><p className="muted small">Removes every video, note, comment and plan for all members.</p></div>
            <button className="btn btn-danger" onClick={deleteLibrary}>Delete library</button>
          </div>
        </section>
      ) : (
        <section className="card row-between">
          <div><strong>Leave {lib.name}</strong><p className="muted small">You will stop seeing it. The owner can invite you again.</p></div>
          <button className="btn btn-secondary" onClick={leave}><LogOut /> Leave</button>
        </section>
      )}
      {changing === 'invite' && <AccessForm title="Invite someone" ok="Create invite link" channels={channels.data ?? []} onClose={() => setChanging(null)} onSave={createInvite} />}
      {changing && changing !== 'invite' && <AccessForm title={`What ${changing.display_name} can open`} ok="Save" now={changing} channels={channels.data ?? []} onClose={() => setChanging(null)}
        onSave={async (r) => { await change(changing, r, 'Access changed'); setChanging(null); }} />}
    </div>
  );
}

function AccessForm({ title, ok, now, channels, onClose, onSave }: { title: string; ok: string; now?: Rights; channels: Channel[]; onClose: () => void; onSave: (r: Rights) => Promise<void> }) {
  const was = now ? accessOf(now) : 'team';
  const [access, setAccess] = useState<Access>(was === 'owner' ? 'manager' : was);
  const [areas, setAreas] = useState<string[]>(now?.areas ?? []);
  const [busy, setBusy] = useState(false);
  const pipeline = levelOf(areas, 'pipeline') !== 'off';
  const flip = (id: string) => setAreas((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]));
  return (
    <Modal title={title} onClose={onClose}>
      <form className="stack" onSubmit={async (e) => { e.preventDefault(); setBusy(true); await onSave(rightsFor(access, areas)); setBusy(false); }}>
        <div className="access-list" role="radiogroup" aria-label="Access">
          {ACCESS.map((a) => <label key={a.id} className={`access-option ${access === a.id ? 'on' : ''}`}><input type="radio" name="access" checked={access === a.id} onChange={() => setAccess(a.id)} /><span><strong>{a.label}</strong><span className="small muted">{a.what}</span></span></label>)}
        </div>
        {access === 'team' && (
          <fieldset className="fieldset">
            <legend className="label">Parts they can open, besides their own tasks</legend>
            {AREAS.map((a) => (
              <div key={a.id} className="area-row"><span><strong className="small">{a.label}</strong><span className="small faint">{a.what}</span></span>
                <select className="select select-sm w-auto" value={levelOf(areas, a.id)} onChange={(e) => setAreas(withLevel(areas, a.id, e.target.value as Level))} aria-label={a.label}><option value="off">Off</option><option value="see">Can see</option><option value="add">Can see and add</option></select></div>
            ))}
            {channels.length > 0 && !pipeline && (<>
              <span className="label">Or only the ideas of these channels</span>
              <div className="row wrap channel-chips">{channels.map((c) => <button key={c.id} type="button" className="chip chip-toggle" aria-pressed={areas.includes(`ch:${c.id}`)} onClick={() => flip(`ch:${c.id}`)}>{c.name}</button>)}</div>
            </>)}
          </fieldset>
        )}
        <div className="row-end"><button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy}>{ok}</button></div>
      </form>
    </Modal>
  );
}
