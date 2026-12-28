import { useMemo, useState } from 'react';
import { Activity as ActivityIcon, Bookmark, Tag, MessageSquare, Mic } from 'lucide-react';
import { sb } from '../lib/client';
import { useLive, must } from '../lib/data';
import { useSession } from '../lib/session';
import { timeAgo, videoTitle, type VideoRow } from '../lib/model';
import { go } from '../lib/router';
import { Avatar, Empty, Notice } from '../ui/kit';

interface Row { kind: 'save' | 'tag' | 'comment' | 'voice'; user_id: string; video_id: string; at: string; detail: string | null }
const VIA: Record<string, string> = { share: 'from Share', shortcut: 'with a Shortcut', telegram: 'from Telegram', import: 'from an import', app: 'on the phone', android: 'with the Android app', web: 'on the web', extension: 'with the extension' };

/** What friends saved, tagged, commented and recorded, newest first. */
export function ActivityPage() {
  const { library } = useSession();
  const lib = library!;
  const [who, setWho] = useState('');
  const feed = useLive(async () => must(sb().from('activity').select('kind, user_id, video_id, at, detail').eq('library_id', lib.id).order('at', { ascending: false }).limit(150)) as Promise<Row[]>,
    ['videos', 'video_tags', 'comments', 'voice_notes'], lib.id);
  const people = useLive(async () => must(sb().rpc('library_people', { lib: lib.id })) as Promise<{ user_id: string; display_name: string }[]>, [], lib.id);
  const ids = useMemo(() => [...new Set((feed.data ?? []).map((r) => r.video_id))], [feed.data]);
  const titles = useLive(async () => (ids.length ? must(sb().from('videos').select('id, title, caption, platform').in('id', ids)) : []) as Promise<{ id: string; title: string | null; caption: string | null; platform: VideoRow['platform'] }[]>, [], lib.id, [ids.join(',')]);
  const name = (id: string) => people.data?.find((p) => p.user_id === id)?.display_name ?? 'Someone';
  const title = (id: string) => { const v = titles.data?.find((t) => t.id === id); return v ? videoTitle({ ...v, accounts: null }) : 'a video'; };
  const shown = (feed.data ?? []).filter((r) => !who || r.user_id === who);
  const Icon = { save: Bookmark, tag: Tag, comment: MessageSquare, voice: Mic };
  return (
    <div className="page page-narrow">
      <header className="page-head">
        <div><h1>Activity</h1><p className="muted">What everyone in {lib.name} saved, tagged and said</p></div>
        <select className="select w-auto" value={who} onChange={(e) => setWho(e.target.value)} aria-label="Person">
          <option value="">Everyone</option>{people.data?.map((p) => <option key={p.user_id} value={p.user_id}>{p.display_name}</option>)}
        </select>
      </header>
      {feed.error && <Notice>{feed.error}</Notice>}
      {feed.data && !shown.length && <Empty icon={<ActivityIcon />} title="Nothing yet">Saves, tags, comments and voice notes show up here as they happen.</Empty>}
      <ul className="activity-list card">
        {shown.map((r, i) => {
          const I = Icon[r.kind];
          const what = r.kind === 'save' ? `saved ${VIA[r.detail ?? ''] ?? ''}` : r.kind === 'tag' ? `tagged "${r.detail}"` : r.kind === 'comment' ? 'commented' : `left a ${r.detail}s voice note`;
          return (
            <li key={`${r.kind}-${r.video_id}-${r.at}-${i}`}>
              <Avatar name={name(r.user_id)} />
              <button className="link-btn grow stack-xs activity-text" onClick={() => go(`video/${r.video_id}`)}>
                <span><strong>{name(r.user_id)}</strong> {what}</span>
                <span className="ellipsis faint small">{r.kind === 'comment' && r.detail ? `"${r.detail}" on ` : ''}{title(r.video_id)}</span>
              </button>
              <span className="row-xs faint small"><I aria-hidden /> {timeAgo(r.at)}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
