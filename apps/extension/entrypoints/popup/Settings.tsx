import { useEffect, useState } from 'react';
import { LogOut, Keyboard, Library as LibraryIcon, MousePointerClick, Bell, Sparkles, Globe } from 'lucide-react';
import type { AiSettings } from '@vl/core';
import type { Library, Prefs, State } from '../../lib/messages';
import { BADGE_MODES, type BadgeMode } from '../../lib/badge';
import { commandRows, FIXED_SHORTCUTS, type ShortcutRow } from '../../lib/shortcuts';
import { ask } from './api';
import { Notice } from './ui';

/** Chrome's own shortcut list, read once (empty outside the extension, e.g. in tests). */
export function useShortcuts(): ShortcutRow[] {
  const [rows, setRows] = useState<ShortcutRow[]>([]);
  useEffect(() => {
    const cmds = (globalThis as { chrome?: typeof chrome }).chrome?.commands;
    if (!cmds?.getAll) return;
    void cmds.getAll().then((c) => setRows(commandRows(c))).catch(() => undefined);
  }, []);
  return rows;
}

/** Every shortcut the extension has: Chrome's (changeable) and the fixed ones in the popup, the page panel and the web app. */
export function ShortcutList({ compact }: { compact?: boolean }) {
  const rows = useShortcuts();
  const all = [...rows, ...(compact ? FIXED_SHORTCUTS.slice(0, 2) : FIXED_SHORTCUTS)];
  return (
    <section className="stack-sm" aria-label="Keyboard shortcuts">
      <div className="row-between"><span className="label row"><Keyboard size={14} /> Keyboard shortcuts</span>
        <button type="button" className="link-btn small" onClick={() => void chrome.tabs.create({ url: 'chrome://extensions/shortcuts' })}>Change</button></div>
      <table className="keys"><tbody>
        {all.map((r) => <tr key={r.keys + r.what}><td><kbd className={r.keys === 'Not set' ? 'unset' : ''}>{r.keys}</kbd></td><td>{r.what}{!compact && <span className="faint"> · {r.where}</span>}</td></tr>)}
      </tbody></table>
    </section>
  );
}

/**
 * Settings, kept on this computer: default library, the toolbar count, the page button's extras, the web app address,
 * free AI providers and shortcuts. Used in the popup's Settings tab and on the extension's options page (`full`).
 */
export function SettingsForm({ state, onChange, full }: { state: State; onChange: () => void; full?: boolean }) {
  const [ai, setAi] = useState<AiSettings | null>(null);
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [libs, setLibs] = useState<Library[] | null>(null);
  const [web, setWeb] = useState(state.webAppUrl ?? '');
  const [msg, setMsg] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void ask<AiSettings>({ type: 'get-ai' }).then(setAi).catch(() => undefined);
    void ask<Prefs>({ type: 'get-prefs' }).then(setPrefs).catch(() => setPrefs({ badge: 'both', quickPanel: true, trackButton: true, productButton: true }));
    void ask<Library[]>({ type: 'libraries' }).then(setLibs).catch(() => setLibs([]));
  }, []);
  const label = { nano: 'Chrome built-in AI', gemini: 'Gemini (free key)', ollama: 'Ollama on this computer' } as const;
  const move = (i: number, d: number) => { if (!ai) return; const o = [...ai.order]; const j = i + d; if (j < 0 || j >= o.length) return; [o[i], o[j]] = [o[j]!, o[i]!]; setAi({ ...ai, order: o }); };
  async function save(e: React.FormEvent) {
    e.preventDefault(); setMsg(null); setBusy(true);
    try {
      if (ai?.ollamaUrl?.trim()) {
        const origin = new URL(ai.ollamaUrl.trim()).origin + '/*';
        const ok = await chrome.permissions.request({ origins: [origin] });
        if (!ok) throw new Error('Allow access to Ollama on this computer to use it.');
      }
      if (ai) await ask({ type: 'set-ai', settings: ai });
      if (prefs) await ask({ type: 'set-prefs', prefs });
      if (web !== (state.webAppUrl ?? '')) await ask({ type: 'set-web-app', url: web });
      setMsg({ kind: 'success', text: 'Settings saved on this computer.' }); onChange();
    } catch (err) { setMsg({ kind: 'error', text: (err as Error).message }); }
    setBusy(false);
  }
  return (
    <form className="stack" onSubmit={save}>
      <div className="row-between"><div className="stack-xs"><span className="label">Signed in as</span><span className="small ellipsis">{state.email}</span></div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={async () => { await ask({ type: 'sign-out' }); onChange(); }}><LogOut /> Sign out</button></div>
      <hr className="divider" />
      {libs && libs.length > 0 && (
        <label className="field"><span className="label row"><LibraryIcon size={14} /> Save to</span>
          <select className="select" defaultValue={state.defaultLibraryId ?? ''} onChange={async (e) => { await ask({ type: 'set-default-library', library_id: e.target.value }).catch(() => undefined); onChange(); }}>
            {libs.map((l) => <option key={l.id} value={l.id}>{l.name}{l.role === 'viewer' ? ' (view only)' : ''}</option>)}
          </select>
          <span className="hint">The page button, Alt+Shift+S, search and the toolbar count use this library.</span></label>
      )}
      {prefs && (
        <>
          <fieldset className="stack-xs plain-fieldset"><legend className="label row"><Bell size={14} /> Toolbar icon count</legend>
            {BADGE_MODES.map((m) => (
              <label key={m.id} className="check small"><input type="radio" name="badge" checked={prefs.badge === m.id} onChange={() => setPrefs({ ...prefs, badge: m.id as BadgeMode })} /> {m.label}</label>
            ))}
          </fieldset>
          <fieldset className="stack-xs plain-fieldset"><legend className="label row"><MousePointerClick size={14} /> On YouTube, TikTok and Instagram pages</legend>
            <label className="check small"><input type="checkbox" checked={prefs.quickPanel} onChange={(e) => setPrefs({ ...prefs, quickPanel: e.target.checked })} /> "+ Tag &amp; note" after saving (hook and format chips, note, folder)</label>
            <label className="check small"><input type="checkbox" checked={prefs.trackButton} onChange={(e) => setPrefs({ ...prefs, trackButton: e.target.checked })} /> "Track" button on creator profiles</label>
            <label className="check small"><input type="checkbox" checked={prefs.productButton !== false} onChange={(e) => setPrefs({ ...prefs, productButton: e.target.checked })} /> "Save product" on TikTok videos and product pages (reads only what the page shows)</label>
          </fieldset>
        </>
      )}
      <label className="field"><span className="label row"><Globe size={14} /> Web app address</span><input className="input" value={web} onChange={(e) => setWeb(e.target.value)} placeholder="https://your-library.pages.dev" /><span className="hint">Used for Open in library links.</span></label>
      <hr className="divider" />
      <div className="stack-sm"><span className="label row"><Sparkles size={14} /> AI breakdowns, tried in this order</span>
        {ai && <ol className="order">{ai.order.map((id, i) => (
          <li key={id}><span>{i + 1}. {label[id]}</span><span className="row-xs"><button type="button" className="btn btn-ghost btn-sm" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up">↑</button><button type="button" className="btn btn-ghost btn-sm" onClick={() => move(i, 1)} disabled={i === ai.order.length - 1} aria-label="Move down">↓</button></span></li>
        ))}</ol>}
      </div>
      {ai && <>
        <label className="field"><span className="label">Gemini API key (optional)</span><input className="input" type="password" value={ai.geminiKey ?? ''} onChange={(e) => setAi({ ...ai, geminiKey: e.target.value })} autoComplete="off" /><span className="hint">Free from Google AI Studio. Stays on this computer.</span></label>
        <div className="sel-2">
          <label className="field"><span className="label">Ollama address</span><input className="input" value={ai.ollamaUrl ?? ''} onChange={(e) => setAi({ ...ai, ollamaUrl: e.target.value })} placeholder="http://localhost:11434" /></label>
          <label className="field"><span className="label">Ollama model</span><input className="input" value={ai.ollamaModel ?? ''} onChange={(e) => setAi({ ...ai, ollamaModel: e.target.value })} placeholder="llama3.2" /></label>
        </div>
      </>}
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      <div className="foot" style={{ justifyContent: 'flex-end' }}>
        <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? <span className="spinner" /> : 'Save settings'}</button>
      </div>
      <hr className="divider" />
      <ShortcutList compact={!full} />
      <p className="faint small">Video Library {chrome.runtime?.getManifest?.().version ?? ''} · free and open source</p>
    </form>
  );
}
