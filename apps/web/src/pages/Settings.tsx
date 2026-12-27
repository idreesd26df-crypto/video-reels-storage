import { useState } from 'react';
import { Monitor, Moon, Sun, Sparkles, Bell, Library as LibraryIcon, User } from 'lucide-react';
import type { AiSettings } from '@vl/core';
import { forgetWebConfig, sb } from '../lib/client';
import { loadAi, saveAi } from '../lib/ai';
import { applyTheme, getTheme, type Theme } from '../lib/theme';
import { useSession } from '../lib/session';
import { go } from '../lib/router';
import { Field, useToast } from '../ui/kit';
import { PhoneSettings } from './PhoneSettings';

export function SettingsPage({ creating }: { creating?: boolean }) {
  return (
    <div className="page page-narrow">
      <header className="page-head"><div><h1>{creating ? 'New library' : 'Settings'}</h1>{!creating && <p className="muted">Your profile, alerts, AI and how the app looks.</p>}</div></header>
      {creating ? <NewLibrary /> : (<><Profile /><LibrarySettings /><PhoneSettings /><Ai /><Look /><Connection /></>)}
    </div>
  );
}

export function NewLibrary({ first }: { first?: boolean }) {
  const { userId, reloadLibraries, setLibraryId } = useSession();
  const toast = useToast();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const id = crypto.randomUUID();
    const { error } = await sb().from('libraries').insert({ id, name: name.trim().slice(0, 80), owner_id: userId });
    setBusy(false);
    if (error) { toast(error.message, 'error'); return; }
    await reloadLibraries(); setLibraryId(id); toast(`${name.trim()} is ready`); go('library');
  }
  return (
    <form className="card stack" onSubmit={create}>
      {first && <div><h2>Create your first library</h2><p className="muted">A library is one shared swipe file. Invite friends to it from Members.</p></div>}
      <Field label="Library name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="TikTok Shop swipe file" maxLength={80} autoFocus required /></Field>
      <div className="row-end">{!first && <button type="button" className="btn btn-ghost" onClick={() => go('library')}>Cancel</button>}<button className="btn btn-primary" disabled={!name.trim() || busy}>Create library</button></div>
    </form>
  );
}

function Profile() {
  const { userId, email, displayName, reloadProfile } = useSession();
  const toast = useToast();
  const [name, setName] = useState(displayName);
  const [chat, setChat] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  if (!loaded) {
    setLoaded(true);
    void sb().from('profiles').select('telegram_chat_id').eq('id', userId).maybeSingle().then(({ data }) => setChat(data?.telegram_chat_id ?? ''));
  }
  const chatBad = !!chat && !/^-?\d{4,20}$/.test(chat.trim());
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const { error } = await sb().from('profiles').update({ display_name: name.trim().slice(0, 60), telegram_chat_id: chat?.trim() || null }).eq('id', userId);
    if (error) toast(error.message, 'error'); else { toast('Profile saved'); await reloadProfile(); }
  }
  return (
    <form className="card stack" onSubmit={save}>
      <h2 className="row"><User aria-hidden /> Profile</h2>
      <Field label="Display name" hint={`Signed in as ${email}. Members see this name.`}><input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required /></Field>
      <Field label="Telegram chat id" hint={chatBad ? 'A chat id is only digits, like 123456789.' : 'Optional. Linking with the bot below fills this in. Outlier alerts are sent here once a day.'}>
        <input className="input" value={chat ?? ''} onChange={(e) => setChat(e.target.value)} inputMode="numeric" placeholder="123456789" disabled={chat === null} />
      </Field>
      <div className="row-end"><button className="btn btn-primary" disabled={!name.trim() || chatBad}>Save profile</button></div>
    </form>
  );
}

function LibrarySettings() {
  const { library, reloadLibraries } = useSession();
  const toast = useToast();
  const [t, setT] = useState(String(library?.outlier_threshold ?? 3));
  if (!library) return null;
  const owner = library.role === 'owner';
  const bad = !(Number(t) >= 1 && Number(t) <= 100);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const { error } = await sb().from('libraries').update({ outlier_threshold: Number(t) }).eq('id', library!.id);
    if (error) toast(error.message, 'error'); else { toast('Alert level saved'); await reloadLibraries(); }
  }
  return (
    <form className="card stack" onSubmit={save}>
      <h2 className="row"><Bell aria-hidden /> Outlier alerts for {library.name}</h2>
      <Field label="Alert when a post gets this many times the usual views" hint={owner ? 'Usual means the middle value of that creator’s recent posts of the same format. 3 is a good start.' : 'Only the owner can change this.'}>
        <input className="input" type="number" min="1" max="100" step="0.5" value={t} onChange={(e) => setT(e.target.value)} disabled={!owner} style={{ maxWidth: 140 }} />
      </Field>
      {owner && <div className="row-end"><button className="btn btn-primary" disabled={bad || Number(t) === library.outlier_threshold}>Save</button></div>}
    </form>
  );
}

function Ai() {
  const toast = useToast();
  const [s, setS] = useState<AiSettings>(loadAi);
  const [showKey, setShowKey] = useState(false);
  const label = { nano: 'Chrome built-in AI (Gemini Nano)', gemini: 'Gemini with your free key', ollama: 'Ollama on your computer' } as const;
  const move = (i: number, d: number) => { const o = [...s.order]; const j = i + d; if (j < 0 || j >= o.length) return; [o[i], o[j]] = [o[j]!, o[i]!]; setS({ ...s, order: o }); };
  const ollamaBad = !!s.ollamaUrl && !/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?\/?$/.test(s.ollamaUrl.trim());
  return (
    <form className="card stack" onSubmit={(e) => { e.preventDefault(); saveAi({ ...s, geminiKey: s.geminiKey?.trim() || undefined, ollamaUrl: s.ollamaUrl?.trim() || undefined }); toast('AI settings saved on this computer'); }}>
      <h2 className="row"><Sparkles aria-hidden /> AI breakdowns</h2>
      <p className="muted small">All three are free. The app tries them in this order and uses the first that works. Keys stay in this browser and are never saved to the shared library.</p>
      <ol className="order-list">
        {s.order.map((id, i) => (
          <li key={id} className="row-between"><span><span className="count">{i + 1}</span> {label[id]}{id === 'nano' && <span className="faint small"> · in the extension or Chrome with built-in AI</span>}</span>
            <span className="row-xs"><button type="button" className="btn btn-ghost btn-sm" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up">↑</button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => move(i, 1)} disabled={i === s.order.length - 1} aria-label="Move down">↓</button></span></li>
        ))}
      </ol>
      <Field label="Gemini API key" hint="Free from Google AI Studio (aistudio.google.com). Optional.">
        <div className="row"><input className="input grow" type={showKey ? 'text' : 'password'} value={s.geminiKey ?? ''} onChange={(e) => setS({ ...s, geminiKey: e.target.value })} autoComplete="off" spellCheck={false} />
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowKey(!showKey)}>{showKey ? 'Hide' : 'Show'}</button></div>
      </Field>
      <div className="grid-2">
        <Field label="Ollama address" hint={ollamaBad ? 'Use a localhost address, like http://localhost:11434' : 'Optional. Needs OLLAMA_ORIGINS set (see the README).'}>
          <input className="input" value={s.ollamaUrl ?? ''} onChange={(e) => setS({ ...s, ollamaUrl: e.target.value })} placeholder="http://localhost:11434" />
        </Field>
        <Field label="Ollama model"><input className="input" value={s.ollamaModel ?? ''} onChange={(e) => setS({ ...s, ollamaModel: e.target.value })} placeholder="llama3.2" /></Field>
      </div>
      <div className="row-end"><button className="btn btn-primary" disabled={ollamaBad}>Save AI settings</button></div>
    </form>
  );
}

function Look() {
  const [t, setT] = useState<Theme>(getTheme);
  const pick = (v: Theme) => { setT(v); applyTheme(v); };
  return (
    <section className="card stack">
      <h2>Appearance</h2>
      <div className="segmented" role="radiogroup" aria-label="Theme">
        <button role="radio" aria-checked={t === 'system'} onClick={() => pick('system')}><Monitor /> System</button>
        <button role="radio" aria-checked={t === 'light'} onClick={() => pick('light')}><Sun /> Light</button>
        <button role="radio" aria-checked={t === 'dark'} onClick={() => pick('dark')}><Moon /> Dark</button>
      </div>
    </section>
  );
}

function Connection() {
  async function disconnect() {
    if (!confirm('Sign out and forget the Supabase project on this browser? Your data stays in Supabase.')) return;
    await sb().auth.signOut().catch(() => {});
    forgetWebConfig();
    location.hash = '';
    location.reload();
  }
  return (
    <section className="card row-between">
      <div><h2 className="row"><LibraryIcon aria-hidden /> Supabase project</h2><p className="muted small">This browser is connected to your own free Supabase project.</p></div>
      <button className="btn btn-secondary" onClick={disconnect}>Disconnect</button>
    </section>
  );
}

