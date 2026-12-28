import { describe, expect, it } from 'vitest';
import { loginId, taskMessage, taskState, tellAboutTasks, type TaskRow } from './task-run.ts';
import { mayOpen } from './push-run.ts';

const ALI = '00000000-0000-0000-0000-0000000000a1', BOSS = '00000000-0000-0000-0000-0000000000b1', SAM = '00000000-0000-0000-0000-0000000000c1';
const t = (o: Partial<TaskRow> = {}): TaskRow => ({ id: 't1', library_id: 'l', title: 'Edit it', assignee_id: ALI, created_by: BOSS, status: 'todo', due: null, feedback: null, sent_back: 0, told: null, submitted_at: null, ...o });
const login = (sub: string) => `Bearer x.${btoa(JSON.stringify({ sub }))}.y`;
(globalThis as any).Deno = { env: { get: () => undefined } };

function run(tasks: TaskRow[], caller: string, o: { boss?: boolean; members?: string[] } = {}) {
  const sent: any[] = [], marked: any[] = [];
  const db: any = { select: async () => tasks, rpc: async () => o.boss ?? false };
  const service: any = { select: async (table: string) => (table === 'profiles' ? [{ display_name: 'Made Up' }] : (o.members ?? [ALI, BOSS, SAM]).map((user_id) => ({ user_id, role: user_id === SAM ? 'owner' : 'editor' }))), update: async (...a: any[]) => { marked.push(a); } };
  return tellAboutTasks(db, service, login(caller), tasks.map((x) => x.id), async (_s: any, to: string[], m: any) => { sent.push({ to: to[0], ...m }); return 1; }).then(() => ({ sent, marked }));
}

describe('alerts about tasks', () => {
  it('says who did what, once for each change', () => {
    expect(taskMessage(t({ due: '2027-01-05' }), BOSS, 'Bo')).toEqual({ to: 'assignee', title: 'Bo gave you a task', body: 'Edit it · due 2027-01-05' });
    expect(taskMessage(t({ status: 'submitted' }), ALI, 'Ali')?.to).toBe('manager');
    expect(taskMessage(t({ status: 'submitted' }), BOSS, 'Bo')).toBeNull();
    expect(taskMessage(t({ status: 'changes', feedback: 'Faster', sent_back: 1 }), BOSS, 'Bo')?.body).toBe('Edit it: Faster');
    expect(taskMessage(t({ told: taskState(t()) }), BOSS, 'Bo')).toBeNull();
    expect(taskMessage(t(), ALI, 'Ali')).toBeNull();
  });
  it('makes one alert of many tasks for a person', async () => {
    const r = await run([t(), t({ id: 't2' }), t({ id: 't3', assignee_id: SAM })], BOSS, { boss: true });
    expect(r.sent.map((s) => [s.to, s.title])).toEqual([[ALI, 'Made Up gave you 2 tasks'], [SAM, 'Made Up gave you a task']]);
    expect(r.marked[0][2]).toEqual({ told: `todo:0:${ALI}` });
  });
  it('is not a way to message people: only managers reach the person, paused people hear nothing', async () => {
    expect((await run([t()], SAM)).sent).toEqual([]);
    expect((await run([t()], BOSS, { boss: true, members: [BOSS, SAM] })).sent).toEqual([]);
    expect((await run([t({ status: 'submitted' })], ALI, { members: [ALI, SAM] })).sent[0].to).toBe(SAM); // the giver left: the owner hears it
  });
  it('reads whose login it is, and nothing from a broken one', () => { expect(loginId(login(ALI))).toBe(ALI); expect(loginId('Bearer nope')).toBeNull(); expect(loginId(login('x'))).toBeNull(); });
  it('leaves paused and closed-out members out of the other alerts', () => expect(mayOpen('library')).toBe('paused=is.false&or=(areas.is.null,areas.cs.{library})'));
});
