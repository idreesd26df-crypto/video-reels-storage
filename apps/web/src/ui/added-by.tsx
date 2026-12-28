import { timeAgo } from '../lib/model';
import { useNames } from '../lib/team';

/** "Added by Ali · 2 days ago", small, wherever something was added. Nothing for what was there before names were kept. */
export function AddedBy({ lib, by, at, word = 'Added' }: { lib: string; by: string | null | undefined; at?: string | null; word?: string }) {
  const names = useNames(lib);
  if (!by || !names.size) return null;
  return <p className="added-by ellipsis">{word} by {names.get(by) ?? 'someone who left'}{at ? ` · ${timeAgo(at)}` : ''}</p>;
}
