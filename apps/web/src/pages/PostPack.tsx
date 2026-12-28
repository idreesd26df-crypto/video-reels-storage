import { useState } from 'react';
import { Copy, ExternalLink } from 'lucide-react';
import { isYouTube, POSTING, postText, readTags, scriptOf, YT_TITLE, type OwnScript } from '../lib/make';
import { POST_PLATFORMS, type PipelineItem, type PostPlatform } from '../lib/pipeline';
import type { Channel } from '../lib/channels';
import { Field, Modal, useToast } from '../ui/kit';
import { copyText } from './Assist';

/** Everything to paste when posting: one caption and hashtags, fitted to each platform, with its upload page and a "Posted" tick. */
export function PostPack({ item, canEdit, channels, onSave, onPosted, onPostedOn, onClose }: {
  item: PipelineItem; /** The idea's channels, each with its own tick */ channels: Channel[]; canEdit: boolean; onSave: (put: Pick<OwnScript, 'caption' | 'hashtags'>) => Promise<void>; onPosted: (p: PostPlatform, done: boolean) => Promise<void>; onPostedOn: (channelId: string, done: boolean) => Promise<void>; onClose: () => void;
}) {
  const toast = useToast();
  const s = scriptOf(item);
  const [caption, setCaption] = useState(s.caption || item.hook || '');
  const [tags, setTags] = useState(s.hashtags.map((t) => `#${t}`).join(' '));
  const [title, setTitle] = useState(item.title.slice(0, YT_TITLE));
  const [busy, setBusy] = useState(false);
  const list = readTags(tags);
  const changed = caption.trim() !== s.caption || list.join() !== s.hashtags.join();
  const platforms = POST_PLATFORMS.filter((p) => !item.platforms.length || item.platforms.includes(p.id));
  const copy = async (text: string, what: string) => { const ok = await copyText(text); toast(ok ? `${what} copied` : 'Copy failed: select the text instead', ok ? 'info' : 'error'); };
  const run = async (f: () => Promise<void>) => { setBusy(true); try { await f(); } catch { /* the message is already shown */ } setBusy(false); };
  return (
    <Modal title="Post it" onClose={onClose}>
      <div className="stack">
        <Field label="Caption"><textarea className="textarea" rows={3} value={caption} onChange={(e) => setCaption(e.target.value)} maxLength={5000} placeholder="What it's about, and what to do next" /></Field>
        <Field label="Hashtags" hint="With or without #"><input className="input" value={tags} onChange={(e) => setTags(e.target.value)} maxLength={600} placeholder="#kitchen #gadgets" /></Field>
        {platforms.some((p) => isYouTube(p.id)) && <Field label={`YouTube title (${title.length}/${YT_TITLE})`}><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={YT_TITLE} /></Field>}
        {canEdit && changed && <div className="row-end"><button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void run(() => onSave({ caption: caption.trim(), hashtags: list }))}>Save caption with the idea</button></div>}
        <ul className="post-list" aria-label="Platforms">
          {platforms.map((p) => {
            const r = postText(p.id, caption, list), mine = channels.filter((c) => c.platform === p.id);
            return (
              <li key={p.id} className="stack-xs">
                <div className="row-between"><strong>{p.label}</strong><span className={`small ${r.left < 0 ? 'danger-text' : 'faint'}`}>{r.left < 0 ? r.note : `${r.left.toLocaleString()} characters left`}</span></div>
                {r.left >= 0 && r.note && <span className="small faint">{r.note}</span>}
                <div className="row wrap">
                  {isYouTube(p.id) && <button className="btn btn-secondary btn-sm" onClick={() => void copy(title.trim(), 'Title')} disabled={!title.trim()}><Copy /> Title</button>}
                  <button className="btn btn-secondary btn-sm" onClick={() => void copy(r.text, isYouTube(p.id) ? 'Description' : 'Caption')} disabled={!r.text}><Copy /> {isYouTube(p.id) ? 'Description' : 'Caption'}</button>
                  <a className="btn btn-ghost btn-sm" href={POSTING[p.id].upload} target="_blank" rel="noopener noreferrer"><ExternalLink /> Open {p.label}</a>
                  {mine.length === 0 && <label className="check small"><input type="checkbox" checked={!!item.repurpose?.[p.id]} disabled={!canEdit || busy} onChange={(e) => { const done = e.target.checked; void run(() => onPosted(p.id, done)); }} /> Posted</label>}
                </div>
                {mine.length > 0 && <div className="step-list">{mine.map((c) => <label key={c.id} className="check small"><input type="checkbox" checked={!!item.work.channels?.[c.id]} disabled={!canEdit || busy} onChange={(e) => { const done = e.target.checked; void run(() => onPostedOn(c.id, done)); }} /> Posted on {c.name}</label>)}</div>}
              </li>
            );
          })}
        </ul>
      </div>
    </Modal>
  );
}
