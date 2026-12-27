import { useEffect, useState } from 'react';
import { sb } from './client';
import { useLive } from './data';

/** Unread outlier alerts for the sidebar and tab bar count (kept out of the Alerts page so the shell doesn't load it). */
export function useUnreadAlerts(libraryId: string | null, userId: string): number {
  const [n, setN] = useState(0);
  const live = useLive(async () => {
    if (!libraryId) return 0;
    const { count, error } = await sb().from('alerts').select('id', { count: 'exact', head: true }).eq('library_id', libraryId).not('read_by', 'cs', `{${userId}}`);
    if (error) throw new Error(error.message);
    return count ?? 0;
  }, ['alerts'], libraryId, [userId]);
  useEffect(() => setN(live.data ?? 0), [live.data]);
  return n;
}
