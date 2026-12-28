import { useState } from 'react';
import { Users, Link2, Copy, Trash2, LogOut, UserPlus } from 'lucide-react';
import { sb } from '../lib/client';
import { inviteHash } from '../lib/invite-link';
import { useLive, must } from '../lib/data';
import { loadPeople } from '../lib/pipeline';
import type { Role } from '../lib/model';
import { useSession } from '../lib/session';
import { go } from '../lib/router';
import { Avatar, Empty, Notice, useDialog, useToast } from '../ui/kit';

interface Invite { code: string; role: Role; expires_at: string; used_at: string | null }

/** The friend opens the link and signs in with Google or email (or creates an account) to join. */
export const inviteLink = (code: string) => `${location.origin}${location.pathname}${inviteHash(code)}`;

export function MembersPage() {
  const { library, userId, reloadLibraries } = useSession();
  const lib = library!;
  const owner = lib.role === 'owner';
  const toast = useToast();
  const dialog = useDialog();
  const people = useLive(() => loadPeople(lib.id), ['library_members'], lib.id);
  const invites = useLive(async () => (owner ? must(sb().from('invites').select('code, role, expires_at, used_at').eq('library_id', lib.id).is('used_by', null)
    .gt('expires_at', new Date().toISOString()).order('expires_at', { ascending: false })) as Promise<Invite[]> : []), [], lib.id);
  const [role, setRole] = useState<Role>('editor');
  const [name, setName] = useState(lib.name);

  const err = (e: { message: string } | null) => { if (e) toast(e.message, 'error'); return !!e; };

  async function changeRole(uid: string, r: Role) {
    if (!err((await sb().from('library_members').update({ role: r }).eq('library_id', lib.id).eq('user_id', uid)).error)) { toast('Role changed'); void people.reload(); }
  }
  async function removeMember(uid: string, who: string) {
    if (!(await dialog.confirm({ title: `Remove ${who}?`, text: `They lose access to ${lib.name} straight away.`, ok: 'Remove', danger: true }))) return;
    if (!err((await sb().from('library_members').delete().eq('library_id', lib.id).eq('user_id', uid)).error)) { toast(`${who} removed`); void people.reload(); }
  }
  async function createInvite() {
    const { data, error } = await sb().from('invites').insert({ library_id: lib.id, role, created_by: userId }).select('code').single();
    if (err(error)) return;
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
      <header className="page-head"><div><h1>Members</h1><p className="muted">Who can see and change {lib.name}.</p></div></header>
      {people.error && <Notice>{people.error}</Notice>}

      <div className="card table-card">
        <table className="table">
          <thead><tr><th>Person</th><th>Role</th><th /></tr></thead>
          <tbody>
            {people.data?.map((p) => (
              <tr key={p.user_id}>
                <td><div className="row"><Avatar name={p.display_name} /><strong>{p.display_name}</strong>{p.user_id === userId && <span className="faint small">(you)</span>}</div></td>
                <td>
                  {owner && p.role !== 'owner' ? (
                    <select className="select select-sm w-auto" value={p.role} onChange={(e) => changeRole(p.user_id, e.target.value as Role)} aria-label={`Role for ${p.display_name}`}>
                      <option value="editor">Editor</option><option value="viewer">Viewer</option>
                    </select>
                  ) : <span className={`badge badge-role-${p.role}`}>{p.role[0]!.toUpperCase() + p.role.slice(1)}</span>}
                </td>
                <td className="actions">{owner && p.role !== 'owner' && <button className="btn btn-ghost btn-icon btn-sm" onClick={() => removeMember(p.user_id, p.display_name)} aria-label={`Remove ${p.display_name}`}><Trash2 /></button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="faint small">Editors can save, tag, track and plan. Viewers can browse and comment. Only the owner manages members.</p>

      {owner && (
        <section className="card stack">
          <div><h2>Invite a friend</h2><p className="muted small">Make a link and send it to them yourself. They open it and sign in with Google or email, or create an account. It works once and expires in 7 days.</p></div>
          <div className="row">
            <select className="select w-auto" value={role} onChange={(e) => setRole(e.target.value as Role)} aria-label="Role for the invite"><option value="editor">As editor</option><option value="viewer">As viewer</option></select>
            <button className="btn btn-primary" onClick={createInvite}><UserPlus /> Create invite link</button>
          </div>
          {invites.data && invites.data.length > 0 ? (
            <ul className="invite-list">
              {invites.data.map((i) => (
                <li key={i.code} className="row">
                  <Link2 className="faint" aria-hidden />
                  <code className="grow ellipsis">{inviteLink(i.code)}</code>
                  <span className="badge badge-neutral">{i.role}</span>
                  <span className="faint small">expires {new Date(i.expires_at).toLocaleDateString()}</span>
                  <button className="btn btn-ghost btn-icon btn-sm" onClick={() => copy(inviteLink(i.code))} aria-label="Copy link"><Copy /></button>
                  <button className="btn btn-ghost btn-icon btn-sm" onClick={() => revoke(i.code)} aria-label="Cancel invite"><Trash2 /></button>
                </li>
              ))}
            </ul>
          ) : <p className="faint small">No open invites.</p>}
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
      {people.data?.length === 0 && <Empty icon={<Users />} title="No members" />}
    </div>
  );
}
