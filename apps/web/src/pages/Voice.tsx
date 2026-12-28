import { useEffect, useRef, useState } from 'react';
import { Mic, Square, Trash2 } from 'lucide-react';
import { sb } from '../lib/client';
import { useLive, must } from '../lib/data';
import { useSession } from '../lib/session';
import { Avatar, useDialog, useToast } from '../ui/kit';
import { timeAgo } from '../lib/model';

const TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'];
const ext = (t: string) => (t.includes('mp4') ? 'm4a' : t.includes('ogg') ? 'ogg' : 'webm');

/** Hold-free recorder: tap to start, tap to stop. Up to 2 minutes, stored privately for the library. */
export function VoiceRecorder({ libraryId, videoId, compact, onSaved }: { libraryId: string; videoId: string; compact?: boolean; onSaved?: () => void }) {
  const { userId } = useSession();
  const toast = useToast();
  const [rec, setRec] = useState<MediaRecorder | null>(null);
  const [secs, setSecs] = useState(0);
  const started = useRef(0);
  useEffect(() => { if (!rec) return; const t = setInterval(() => { const s = Math.round((Date.now() - started.current) / 1000); setSecs(s); if (s >= 120) rec.stop(); }, 250); return () => clearInterval(t); }, [rec]);

  async function start() {
    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) return toast('This browser can\'t record audio', 'error');
    let stream: MediaStream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { return toast('Microphone access was not allowed', 'error'); }
    const type = TYPES.find((t) => MediaRecorder.isTypeSupported?.(t)) ?? '';
    const r = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
    const chunks: Blob[] = [];
    r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    r.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      setRec(null);
      const seconds = Math.max(1, Math.round((Date.now() - started.current) / 1000));
      const mime = (r.mimeType || type || 'audio/webm').split(';')[0]!;
      const blob = new Blob(chunks, { type: mime });
      if (blob.size < 200) return toast('That recording was empty', 'error');
      const path = `${libraryId}/${videoId}/${crypto.randomUUID()}.${ext(mime)}`;
      const up = await sb().storage.from('voice-notes').upload(path, blob, { contentType: mime });
      if (up.error) return toast(`Upload failed: ${up.error.message}`, 'error');
      const ins = await sb().from('voice_notes').insert({ library_id: libraryId, video_id: videoId, path, seconds: Math.min(seconds, 300), user_id: userId });
      if (ins.error) { await sb().storage.from('voice-notes').remove([path]); return toast(ins.error.message, 'error'); }
      toast('Voice note saved'); onSaved?.();
    };
    started.current = Date.now(); setSecs(0); r.start(); setRec(r);
  }
  return rec
    ? <button className="btn btn-danger btn-sm" onClick={() => rec.stop()} aria-label="Stop recording"><Square /> Stop · {secs}s</button>
    : <button className="btn btn-secondary btn-sm" onClick={start} aria-label="Record a voice note"><Mic /> {compact ? 'Voice note' : 'Record a voice note'}</button>;
}

interface Note { id: string; path: string; seconds: number; transcript: string | null; created_at: string; user_id: string; profiles: { display_name: string } | null }

export function VoiceNotes({ libraryId, videoId, canRecord = true }: { libraryId: string; videoId: string; canRecord?: boolean }) {
  const { userId, library } = useSession();
  const toast = useToast();
  const dialog = useDialog();
  const notes = useLive(async () => must(sb().from('voice_notes').select('id, path, seconds, transcript, created_at, user_id, profiles(display_name)').eq('video_id', videoId).order('created_at')) as Promise<Note[]>,
    ['voice_notes'], libraryId, [videoId]);
  const [urls, setUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    const missing = (notes.data ?? []).filter((n) => !urls[n.id]);
    if (!missing.length) return;
    void sb().storage.from('voice-notes').createSignedUrls(missing.map((n) => n.path), 3600).then(({ data }) => {
      const next: Record<string, string> = {};
      data?.forEach((d, i) => { if (d.signedUrl) next[missing[i]!.id] = d.signedUrl; });
      setUrls((u) => ({ ...u, ...next }));
    });
  }, [notes.data]);
  async function remove(n: Note) {
    if (!(await dialog.confirm({ title: 'Delete this voice note?', text: 'This cannot be undone.', ok: 'Delete', danger: true }))) return;
    await sb().storage.from('voice-notes').remove([n.path]);
    const { error } = await sb().from('voice_notes').delete().eq('id', n.id);
    if (error) toast(error.message, 'error'); else void notes.reload();
  }
  return (
    <div className="stack-sm">
      {(notes.data ?? []).map((n) => (
        <div key={n.id} className="voice-note">
          <Avatar name={n.profiles?.display_name} />
          <div className="grow stack-xs">
            <span className="small"><strong>{n.profiles?.display_name ?? 'Someone'}</strong> <span className="faint">· {n.seconds}s · {timeAgo(n.created_at)}</span></span>
            {urls[n.id] ? <audio controls preload="none" src={urls[n.id]} /> : <span className="faint small">Loading…</span>}
            {n.transcript && <p className="small prewrap">{n.transcript}</p>}
          </div>
          {(n.user_id === userId || library?.role === 'owner') && <button className="btn btn-ghost btn-icon" onClick={() => remove(n)} aria-label="Delete voice note"><Trash2 /></button>}
        </div>
      ))}
      {canRecord && <div><VoiceRecorder libraryId={libraryId} videoId={videoId} onSaved={() => void notes.reload()} /></div>}
    </div>
  );
}
