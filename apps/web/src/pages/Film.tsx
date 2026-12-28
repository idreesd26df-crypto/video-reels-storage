import { useEffect, useRef, useState } from 'react';
import { FlipHorizontal2, Minus, Pause, Pencil, Play, Plus, RotateCcw, X } from 'lucide-react';
import { countWords, sayingSeconds } from '../lib/make';
import { useLayer } from '../ui/kit';

const KEEP = 'vl-film';
const kept = (): { wpm?: number; size?: number } => { try { return JSON.parse(localStorage.getItem(KEEP) ?? '{}') ?? {}; } catch { return {}; } };
const between = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** A teleprompter: the words glide past a line at the chosen speaking speed while you film, with the screen kept on. */
export function FilmScreen({ title, text: given, canEdit, onSave, onClose }: { title: string; text: string; canEdit: boolean; onSave: (text: string) => Promise<void>; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null), box = useRef<HTMLDivElement>(null), at = useRef(0);
  useLayer(ref, onClose);
  const [text, setText] = useState(given);
  const [draft, setDraft] = useState<string | null>(given ? null : '');
  const [wpm, setWpm] = useState(() => between(Number(kept().wpm) || 150, 60, 300));
  const [size, setSize] = useState(() => between(Number(kept().size) || 34, 20, 80));
  const [mirror, setMirror] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [count, setCount] = useState(0);
  const [busy, setBusy] = useState(false);
  useEffect(() => { try { localStorage.setItem(KEEP, JSON.stringify({ wpm, size })); } catch { /* private window */ } }, [wpm, size]);

  // 3, 2, 1: time to look at the camera
  useEffect(() => {
    if (!count) return;
    const t = setTimeout(() => { setCount(count - 1); if (count === 1) setPlaying(true); }, 1000);
    return () => clearTimeout(t);
  }, [count]);
  useEffect(() => {
    if (!playing) return;
    const el = box.current!;
    const end = el.scrollHeight - el.clientHeight, speed = end / Math.max(2, sayingSeconds(text, wpm)); // pixels a second
    at.current = el.scrollTop >= end - 2 ? 0 : el.scrollTop;
    let last = performance.now(), id = 0;
    const step = (now: number) => {
      // Moved by hand meanwhile: go on from there
      if (Math.abs(el.scrollTop - at.current) > 3) at.current = el.scrollTop;
      at.current = Math.min(end, at.current + speed * Math.min(0.1, (now - last) / 1000)); last = now;
      el.scrollTop = at.current;
      if (at.current >= end) setPlaying(false); else id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [playing, wpm, size, text]);
  // The phone must not go dark in the middle of a take (asked again when you come back to the page)
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null, gone = false;
    const ask = () => { if (document.visibilityState === 'visible') void (navigator as { wakeLock?: { request: (t: 'screen') => Promise<NonNullable<typeof lock>> } }).wakeLock?.request('screen').then((l) => { if (gone) void l.release(); else lock = l; }, () => undefined); };
    ask(); document.addEventListener('visibilitychange', ask);
    return () => { gone = true; document.removeEventListener('visibilitychange', ask); void lock?.release().catch(() => undefined); };
  }, []);

  const toggle = () => { if (playing || count) { setPlaying(false); setCount(0); } else setCount(3); };
  const restart = () => { setPlaying(false); setCount(0); at.current = 0; if (box.current) box.current.scrollTop = 0; };
  const seconds = sayingSeconds(text, wpm);
  async function done() {
    const next = (draft ?? '').trim();
    if (canEdit && next && next !== text) { setBusy(true); try { await onSave(next); } catch { setBusy(false); return; } setBusy(false); }
    if (next) { setText(next); setDraft(null); } else onClose();
  }
  return (
    <div className="film" role="dialog" aria-modal="true" aria-label={`Film: ${title}`} tabIndex={-1} ref={ref}
      onKeyDown={(e) => { if (draft !== null || (e.target as HTMLElement).closest('button')) return; if (e.key === ' ') { e.preventDefault(); toggle(); } if (e.key === 'ArrowRight') setWpm((w) => between(w + 10, 60, 300)); if (e.key === 'ArrowLeft') setWpm((w) => between(w - 10, 60, 300)); }}>
      <header className="film-bar"><span className="ellipsis grow">{title}</span><button className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close"><X /></button></header>
      {draft !== null ? (
        <div className="film-edit">
          <label className="label" htmlFor="film-words">What you will say</label>
          <textarea id="film-words" className="textarea grow" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={8000} autoFocus placeholder="Type or paste your script. A blank line makes a pause." />
          <div className="row-between"><span className="small">{countWords(draft)} words · about {sayingSeconds(draft, wpm)} seconds</span>
            <span className="row">{text && <button className="btn btn-ghost" onClick={() => setDraft(null)}>Cancel</button>}<button className="btn btn-primary" onClick={() => void done()} disabled={busy || !draft.trim()}>{canEdit ? 'Save and use' : 'Use it'}</button></span></div>
        </div>
      ) : (
        <>
          <div className="film-words" ref={box} onClick={toggle} style={{ fontSize: size, transform: mirror ? 'scaleX(-1)' : undefined }}><div>{text}</div></div>
          <div className="film-line" aria-hidden="true" />
          {count > 0 && <div className="film-count" role="status">{count}</div>}
          <footer className="film-bar film-tools">
            <button className="btn btn-primary" onClick={toggle}>{playing || count ? <><Pause /> Pause</> : <><Play /> Start</>}</button>
            <button className="btn btn-ghost btn-icon" onClick={restart} aria-label="Back to the top"><RotateCcw /></button>
            <span className="row-xs"><button className="btn btn-ghost btn-icon" onClick={() => setWpm(between(wpm - 10, 60, 300))} aria-label="Slower"><Minus /></button><span className="small film-num">{wpm} words/min<br />{seconds}s</span><button className="btn btn-ghost btn-icon" onClick={() => setWpm(between(wpm + 10, 60, 300))} aria-label="Faster"><Plus /></button></span>
            <span className="row-xs"><button className="btn btn-ghost btn-icon" onClick={() => setSize(between(size - 4, 20, 80))} aria-label="Smaller text">A−</button><button className="btn btn-ghost btn-icon" onClick={() => setSize(between(size + 4, 20, 80))} aria-label="Bigger text">A+</button></span>
            <button className="btn btn-ghost btn-icon" onClick={() => setMirror(!mirror)} aria-pressed={mirror} aria-label="Mirror, for a teleprompter glass"><FlipHorizontal2 /></button>
            <button className="btn btn-ghost btn-icon" onClick={() => { setPlaying(false); setCount(0); setDraft(text); }} aria-label="Edit the words"><Pencil /></button>
          </footer>
        </>
      )}
    </div>
  );
}
