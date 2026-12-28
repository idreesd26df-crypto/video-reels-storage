import { useState } from 'react';
import { Sparkles, Copy, Printer, KanbanSquare, RotateCcw } from 'lucide-react';
import { sb } from '../lib/client';
import { useLive, must } from '../lib/data';
import { askAssist, assistText, type AssistResult } from '../lib/assist';
import { createIdea, POST_PLATFORMS, type PostPlatform } from '../lib/pipeline';
import { go } from '../lib/router';
import { canEdit, useSession } from '../lib/session';
import { Field, Modal, Notice, useToast } from '../ui/kit';

const LAST = 'vl-assist-last';
type Kind = 'script' | 'brief';
interface Form { productId: string; product: string; niche: string; angle: string; platform: PostPlatform; seconds: string }

function lastForm(): Partial<Form> {
  try { return JSON.parse(localStorage.getItem(LAST) ?? '{}'); } catch { return {}; }
}

export async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

/** "Make my version" (script) or "Creator brief" for one saved video, with the server's free AI. */
export function AssistModal({ kind, videoId, videoTitle, onClose }: { kind: Kind; videoId: string; videoTitle: string; onClose: () => void }) {
  const { library } = useSession();
  const lib = library!;
  const toast = useToast();
  const products = useLive(async () => must(sb().from('products').select('id, name, winning_angle').eq('library_id', lib.id).order('name')) as Promise<{ id: string; name: string; winning_angle: string | null }[]>, [], lib.id);
  const saved = lastForm();
  const [f, setF] = useState<Form>({ productId: saved.productId ?? '', product: '', niche: saved.niche ?? '', angle: '', platform: saved.platform ?? 'tiktok', seconds: saved.seconds ?? '30' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<AssistResult | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const [savingIdea, setSavingIdea] = useState(false);
  const picked = products.data?.find((p) => p.id === f.productId) ?? null;
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));

  async function run(e?: React.FormEvent) {
    e?.preventDefault();
    setBusy(true); setError('');
    localStorage.setItem(LAST, JSON.stringify({ productId: f.productId, niche: f.niche, platform: f.platform, seconds: f.seconds }));
    try {
      const r = await askAssist(kind, videoId, {
        product: picked?.name ?? (f.product.trim() || undefined), niche: f.niche.trim() || undefined,
        angle: [f.angle.trim(), picked?.winning_angle ? `Winning angle we found: ${picked.winning_angle}` : ''].filter(Boolean).join('. ') || undefined,
        platform: f.platform, seconds: Number(f.seconds) || undefined,
      });
      setResult(r.result); setLeft(r.left);
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }

  async function toPipeline() {
    if (!result) return;
    setSavingIdea(true);
    try {
      const hook = result.kind === 'script' ? result.hooks[0] ?? null : result.hook || null;
      await createIdea(lib.id, {
        title: (result.kind === 'brief' ? result.title : `My version: ${videoTitle}`).slice(0, 200),
        video_id: videoId, hook: hook?.slice(0, 500) ?? null, script: result as unknown as Record<string, unknown>,
        product_id: picked?.id ?? null, platforms: [f.platform], stage: 'scripted',
      });
      toast('Saved to the pipeline as Scripted', 'info', { label: 'Open', run: () => go('pipeline') });
      onClose();
    } catch (err) { toast((err as Error).message, 'error'); } finally { setSavingIdea(false); }
  }

  const title = kind === 'script' ? 'Make my version' : 'Creator brief';
  return (
    <Modal title={title} onClose={onClose}>
      {!result ? (
        <form className="stack" onSubmit={run}>
          <p className="muted small">{kind === 'script'
            ? 'Writes three hook options, a beat-by-beat outline, on-screen text and a call to action in this video\'s format, for your product.'
            : 'Writes a brief you can send to a UGC creator (or follow for a faceless edit): persona, hook, shot list, b-roll, call to action and do\'s and don\'ts.'}</p>
          <Field label="Product">
            <select className="select" value={f.productId} onChange={(e) => set('productId', e.target.value)}>
              <option value="">{products.data?.length ? 'Type one below, or pick a saved product' : 'Type the product below'}</option>
              {products.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </Field>
          {!f.productId && <Field label="Or type a product" hint="Optional"><input className="input" value={f.product} onChange={(e) => set('product', e.target.value)} maxLength={120} placeholder="Mini blender bottle" /></Field>}
          <div className="grid-2">
            <Field label="Niche" hint="Optional"><input className="input" value={f.niche} onChange={(e) => set('niche', e.target.value)} maxLength={80} placeholder="Kitchen gadgets" /></Field>
            <Field label="Post on">
              <select className="select" value={f.platform} onChange={(e) => set('platform', e.target.value as PostPlatform)}>
                {POST_PLATFORMS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
            </Field>
          </div>
          <div className="grid-2">
            <Field label="Length">
              <select className="select" value={f.seconds} onChange={(e) => set('seconds', e.target.value)}>
                {['15', '30', '45', '60', '90'].map((s) => <option key={s} value={s}>{s} seconds</option>)}
              </select>
            </Field>
            <Field label="Angle or notes" hint="Optional"><input className="input" value={f.angle} onChange={(e) => set('angle', e.target.value)} maxLength={300} placeholder="Faceless, hands only, budget angle" /></Field>
          </div>
          {picked?.winning_angle && <p className="faint small">Uses this product's winning angle: {picked.winning_angle}</p>}
          {error && <Notice>{error}</Notice>}
          <div className="row-end">
            <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
            <button className="btn btn-primary" disabled={busy}>{busy ? <><span className="spinner" /> Writing…</> : <><Sparkles /> Write it</>}</button>
          </div>
          <p className="faint small">Uses the free AI on the server. Each person has a daily limit. The video's text is treated as reference, never copied.</p>
        </form>
      ) : (
        <div className="stack assist-result">
          <AssistView r={result} />
          {left != null && <p className="faint small">{left} more {kind === 'script' ? 'scripts' : 'briefs'} today.</p>}
          <div className="row wrap no-print">
            {canEdit(lib, 'pipeline') && <button className="btn btn-primary" onClick={toPipeline} disabled={savingIdea}><KanbanSquare /> Save to pipeline</button>}
            <button className="btn btn-secondary" onClick={async () => toast((await copyText(assistText(result))) ? 'Copied' : 'Copy failed: select the text instead', 'info')}><Copy /> Copy</button>
            {kind === 'brief' && <button className="btn btn-secondary" onClick={() => printText(result.kind === 'brief' ? result.title : title, assistText(result))}><Printer /> Print</button>}
            <button className="btn btn-ghost" onClick={() => setResult(null)}><RotateCcw /> Change and redo</button>
          </div>
        </div>
      )}
    </Modal>
  );
}

/** Opens a clean print view of a brief (a new window with only the text, escaped). */
/** Opens a finished HTML page (already escaped) in a new window and prints it. False when pop-ups are blocked. */
export function printHtml(html: string): boolean {
  const w = window.open('', '_blank', 'width=760,height=900');
  if (!w) return false;
  w.document.write(html);
  w.document.close();
  w.focus();
  w.print();
  return true;
}

export function printText(title: string, text: string) {
  const w = window.open('', '_blank', 'width=720,height=900');
  if (!w) return;
  const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
  w.document.write(`<!doctype html><meta charset="utf-8"><title>${esc(title)}</title><style>body{font:14px/1.55 system-ui,sans-serif;max-width:680px;margin:32px auto;padding:0 16px;color:#111}pre{white-space:pre-wrap;font:inherit}</style><pre>${esc(text)}</pre>`);
  w.document.close();
  w.focus();
  w.print();
}

const str = (v: unknown) => (typeof v === 'string' || typeof v === 'number' ? String(v) : '');
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** Shows a script or brief (also one kept on a pipeline item). */
export function AssistView({ r }: { r: AssistResult }) {
  if (r.kind === 'script') {
    return (
      <div className="stack-sm">
        <h3 className="assist-h">Hook options</h3>
        <ol className="assist-list">{arr(r.hooks).map((h, i) => <li key={i}><strong>{str(h)}</strong></li>)}</ol>
        {arr(r.beats).length > 0 && <>
          <h3 className="assist-h">Beats</h3>
          <ol className="assist-list">{arr(r.beats).map((b, i) => { const x = (b ?? {}) as Record<string, unknown>; return (
            <li key={i}><span className="chip">{str(x.label) || 'Beat'}</span> {str(x.say)}{str(x.show) && <div className="faint small">On screen: {str(x.show)}</div>}</li>
          ); })}</ol>
        </>}
        {arr(r.on_screen_text).length > 0 && <><h3 className="assist-h">Text on screen</h3><ul className="assist-list">{arr(r.on_screen_text).map((t, i) => <li key={i}>{str(t)}</li>)}</ul></>}
        {str(r.cta) && <p><strong>CTA:</strong> {str(r.cta)}</p>}
        {str(r.caption) && <p><strong>Caption:</strong> {str(r.caption)} <span className="faint">{arr(r.hashtags).map((h) => `#${str(h)}`).join(' ')}</span></p>}
      </div>
    );
  }
  return (
    <div className="stack-sm">
      <h3 className="assist-h">{str(r.title)}</h3>
      {str(r.persona) && <p><strong>Persona:</strong> {str(r.persona)}</p>}
      {str(r.hook) && <p><strong>Hook:</strong> {str(r.hook)}</p>}
      {arr(r.shots).length > 0 && <><h3 className="assist-h">Shot list</h3>
        <ol className="assist-list">{arr(r.shots).map((s, i) => { const x = (s ?? {}) as Record<string, unknown>; return (
          <li key={i}><strong>{str(x.shot)}</strong>{x.seconds ? <span className="faint"> · {str(x.seconds)}s</span> : null}{str(x.direction) && <div className="faint small">{str(x.direction)}</div>}</li>
        ); })}</ol></>}
      {arr(r.broll).length > 0 && <><h3 className="assist-h">B-roll</h3><ul className="assist-list">{arr(r.broll).map((b, i) => <li key={i}>{str(b)}</li>)}</ul></>}
      {str(r.cta) && <p><strong>CTA:</strong> {str(r.cta)}</p>}
      <div className="grid-2">
        {arr(r.dos).length > 0 && <div><h3 className="assist-h">Do</h3><ul className="assist-list">{arr(r.dos).map((d, i) => <li key={i}>{str(d)}</li>)}</ul></div>}
        {arr(r.donts).length > 0 && <div><h3 className="assist-h">Don't</h3><ul className="assist-list">{arr(r.donts).map((d, i) => <li key={i}>{str(d)}</li>)}</ul></div>}
      </div>
      {arr(r.deliverables).length > 0 && <><h3 className="assist-h">Deliver</h3><ul className="assist-list">{arr(r.deliverables).map((d, i) => <li key={i}>{str(d)}</li>)}</ul></>}
    </div>
  );
}
