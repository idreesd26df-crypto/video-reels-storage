// 0.13.0 Alerts about tasks. Who hears what is worked out here from the task itself; the app only names the tasks.
import { appLink, pushToUsers } from './push-run.ts';
import type { Rest } from './rest.ts';

export interface TaskRow { id: string; library_id: string; title: string; assignee_id: string; created_by: string | null; status: string; due: string | null; feedback: string | null; sent_back: number; told: string | null; submitted_at: string | null }
/** One alert for each state of a task: given out, handed in (each time), sent back (each time), approved. */
export const taskState = (t: Pick<TaskRow, 'status' | 'sent_back' | 'assignee_id'>) => `${t.status}:${t.sent_back}:${t.assignee_id}`;

/** The alert a task's state calls for, when `caller` is the one whose step made it; null: nothing to tell. */
export function taskMessage(t: TaskRow, caller: string, name: string): { to: 'assignee' | 'manager'; title: string; body: string } | null {
  if (t.told === taskState(t)) return null;
  if (t.status === 'submitted') return t.assignee_id === caller ? { to: 'manager', title: `${name} handed in work`, body: t.title } : null;
  if (t.assignee_id === caller) return null; // one's own task
  if (t.status === 'todo') return { to: 'assignee', title: `${name} gave you a task`, body: t.due ? `${t.title} · due ${t.due}` : t.title };
  if (t.status === 'changes') return { to: 'assignee', title: 'Sent back with changes', body: `${t.title}: ${t.feedback ?? ''}`.slice(0, 180) };
  return { to: 'assignee', title: 'Your work was approved', body: t.title };
}

/** Whose login this is. Only read after the database accepted the login, which checks its signature. */
export function loginId(auth: string): string | null {
  try {
    const part = auth.replace(/^Bearer\s+/i, '').split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/');
    const sub = JSON.parse(atob(part.padEnd(Math.ceil(part.length / 4) * 4, '='))).sub;
    return typeof sub === 'string' && /^[0-9a-f-]{36}$/i.test(sub) ? sub : null;
  } catch { return null; }
}

/** Sends the alerts due for these tasks. Many given to one person at once make one alert. */
export async function tellAboutTasks(db: Rest, service: Rest, auth: string, ids: string[], push = pushToUsers): Promise<number> {
  const caller = loginId(auth);
  if (!ids.length || !caller) return 0;
  // Read with the caller's own login, so only tasks they may see count
  const tasks: TaskRow[] = await db.select('tasks', `id=in.(${ids.join(',')})&select=id,library_id,title,assignee_id,created_by,status,due,feedback,sent_back,told,submitted_at`);
  if (!tasks.length) return 0;
  const lib = tasks[0]!.library_id;
  const mayApprove = await db.rpc('can_manage', { lib }).catch(() => false) === true;
  const [who] = await service.select('profiles', `id=eq.${caller}&select=display_name`);
  const active: { user_id: string; role: string }[] = await service.select('library_members', `library_id=eq.${lib}&paused=is.false&select=user_id,role`);
  const out = new Map<string, { user: string; title: string; bodies: string[] }>();
  const told = new Map<string, string[]>();
  for (const t of tasks) {
    if (t.library_id !== lib) continue;
    const m = taskMessage(t, caller, who?.display_name ?? 'Someone');
    if (!m || (m.to === 'assignee' && !mayApprove)) continue;
    told.set(taskState(t), [...(told.get(taskState(t)) ?? []), t.id]);
    // Handed-in work goes to whoever gave the task, or to the owner when they have left
    const giver = active.find((p) => p.user_id === t.created_by) ?? active.find((p) => p.role === 'owner');
    const user = m.to === 'assignee' ? active.find((p) => p.user_id === t.assignee_id)?.user_id : giver?.user_id;
    if (!user || user === caller) continue;
    const k = `${user}|${m.title}`; const slot = out.get(k) ?? { user, title: m.title, bodies: [] };
    slot.bodies.push(m.body); out.set(k, slot);
  }
  // Marked first, so pressing twice never tells twice
  for (const [state, list] of told) await service.update('tasks', `id=in.(${list.join(',')})`, { told: state });
  let sent = 0;
  for (const o of out.values()) {
    sent += await push(service, [o.user], { title: o.bodies.length > 1 ? o.title.replace('a task', `${o.bodies.length} tasks`) : o.title,
      body: o.bodies.length > 1 ? `${o.bodies[0]} and ${o.bodies.length - 1} more` : o.bodies[0]!, url: appLink('#/work'), tag: `task-${tasks[0]!.id}` });
  }
  return sent;
}
