import { sb } from './client';
import { useLive } from './data';
import { canManage, type Rights } from './team';

/** The number next to Work: tasks this person has to do, plus work waiting for them to approve. */
export function useWorkCount(library: (Rights & { id: string }) | null, userId: string): number {
  const id = library?.id ?? null, boss = canManage(library);
  const n = useLive(async () => {
    if (!id) return 0;
    const q = sb().from('tasks').select('id', { count: 'exact', head: true }).eq('library_id', id);
    const mine = `and(assignee_id.eq.${userId},status.in.(todo,changes))`;
    const { count, error } = await q.or(boss ? `${mine},status.eq.submitted` : mine);
    if (error) throw new Error(error.message);
    return count ?? 0;
  }, ['tasks'], id, [userId, boss]);
  return n.data ?? 0;
}
