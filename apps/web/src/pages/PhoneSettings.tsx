import { useEffect, useState } from 'react';
import { Smartphone, KeyRound, Send, BellRing, Copy, Trash2, ListVideo, Download } from 'lucide-react';
import { sb, loadWebConfig } from '../lib/client';
import { useLive, must } from '../lib/data';
import { useSession } from '../lib/session';
import { canInstall, currentPush, disablePush, enablePush, functionsUrl, install, isIos, isStandalone, onInstallChange, pushSupported, serverConfig } from '../lib/phone';
import { timeAgo } from '../lib/model';
import { go } from '../lib/router';
import { Field, Notice, useDialog, useToast } from '../ui/kit';

/** Everything for saving from phones: install, save keys for Shortcuts and the Android app, Telegram, push, playlist import. */
export function PhoneSettings() {
  return (<><InstallCard /><SaveKeys /><TelegramLink /><PushCard /><PhoneDefaults /><PlaylistImport /></>);
}

function InstallCard() {
  const [can, setCan] = useState(canInstall());
  useEffect(() => onInstallChange(() => setCan(canInstall())), []);
  return (
    <section className="card stack">
      <h2 className="row"><Smartphone aria-hidden /> Phone app</h2>
      {isStandalone() ? <Notice kind="success">You're using the installed app.</Notice> : (
        <p className="muted">Install this web app on your phone or computer so it opens like an app and shows up in the Share menu (Android).
          {isIos() ? ' On iPhone: tap Share in Safari, then Add to Home Screen.' : ''}</p>
      )}
      <div className="row wrap">
        {can && <button className="btn btn-primary" onClick={() => void install()}><Download /> Install the app</button>}
        <button className="btn btn-secondary" onClick={() => go('phone-setup')}>Set up saving on my phone</button>
      </div>
    </section>
  );
}

interface Key { id: string; label: string; key_hint: string; created_at: string; last_used_at: string | null; cancelled_at: string | null }

function SaveKeys() {
  const toast = useToast();
  const dialog = useDialog();
  const keys = useLive(async () => must(sb().from('save_keys').select('id, label, key_hint, created_at, last_used_at, cancelled_at').is('cancelled_at', null).order('created_at', { ascending: false })) as Promise<Key[]>, [], null);
  const [label, setLabel] = useState('My iPhone');
  const [fresh, setFresh] = useState<string | null>(null);
  async function create(e: React.FormEvent) {
    e.preventDefault();
    const { data, error } = await sb().rpc('create_save_key', { key_label: label.trim() || 'Phone' });
    if (error) return toast(error.message, 'error');
    setFresh(data as string); void keys.reload();
  }
  async function cancel(k: Key) {
    if (!(await dialog.confirm({ title: `Cancel the key “${k.label}”?`, text: 'Shortcuts and apps using it stop saving.', ok: 'Cancel key', danger: true }))) return;
    const { error } = await sb().rpc('cancel_save_key', { k: k.id });
    if (error) toast(error.message, 'error'); else void keys.reload();
  }
  const copy = (t: string) => navigator.clipboard?.writeText(t).then(() => toast('Copied'), () => toast('Copy failed', 'error'));
  return (
    <section className="card stack">
      <h2 className="row"><KeyRound aria-hidden /> Save keys</h2>
      <p className="muted">The Android app connects by itself: press Connect this phone in it. For iPhone Shortcuts, make a key here. A key can only save links to your libraries, nothing else, and you can cancel it here any time.</p>
      {fresh && (
        <div className="stack-sm key-box">
          <Notice kind="warning">Copy this key now. It won't be shown again.</Notice>
          <div className="row"><code className="grow ellipsis" data-testid="new-save-key">{fresh}</code><button className="btn btn-secondary btn-sm" onClick={() => copy(fresh)}><Copy /> Copy key</button></div>
          <div className="row"><code className="grow ellipsis">{functionsUrl('quick-save')}</code><button className="btn btn-secondary btn-sm" onClick={() => copy(functionsUrl('quick-save'))}><Copy /> Copy save address</button></div>
          <button className="link-btn small" onClick={() => go('phone-setup')}>Next: set up the Shortcut or the Android app</button>
        </div>
      )}
      <form className="row" onSubmit={create}>
        <input className="input" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={40} aria-label="Key name" />
        <button className="btn btn-primary" type="submit">Make a key</button>
      </form>
      {keys.data && keys.data.length > 0 && (
        <ul className="invite-list">
          {keys.data.map((k) => (
            <li key={k.id} className="row-between">
              <span><strong>{k.label}</strong> <span className="faint small">…{k.key_hint} · {k.last_used_at ? `used ${timeAgo(k.last_used_at)}` : 'not used yet'}</span></span>
              <button className="btn btn-ghost btn-icon" onClick={() => cancel(k)} aria-label={`Cancel ${k.label}`}><Trash2 /></button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function TelegramLink() {
  const toast = useToast();
  const [code, setCode] = useState<string | null>(null);
  const [bot, setBot] = useState<string | null>(null);
  const link = useLive(async () => must(sb().from('telegram_links').select('chat_id, linked_at').maybeSingle()) as Promise<{ chat_id: string; linked_at: string } | null>, [], null);
  useEffect(() => { void serverConfig().then((c) => setBot(c.telegramBot)).catch(() => {}); }, []);
  async function make() {
    const { data, error } = await sb().rpc('create_telegram_link_code');
    if (error) toast(error.message, 'error'); else setCode(data as string);
  }
  async function unlink() {
    const { error } = await sb().from('telegram_links').delete().not('chat_id', 'is', null);
    if (error) toast(error.message, 'error'); else void link.reload();
  }
  const safeBot = bot && /^[A-Za-z0-9_]{5,32}$/.test(bot) ? bot : null;
  return (
    <section className="card stack">
      <h2 className="row"><Send aria-hidden /> Telegram bot</h2>
      <p className="muted">Send or share any video link to the bot and it lands in your Inbox, with buttons to tag it. Works on any phone.</p>
      {link.data ? (
        <div className="row-between"><span>Linked {timeAgo(link.data.linked_at)}</span><button className="btn btn-ghost btn-sm" onClick={unlink}>Unlink</button></div>
      ) : code ? (
        <div className="stack-sm">
          <p>Send this to {safeBot ? <a href={`https://t.me/${safeBot}?start=${code}`} target="_blank" rel="noreferrer noopener">@{safeBot}</a> : 'your bot'} within 10 minutes:</p>
          <code className="key-box">/start {code}</code>
          <button className="btn btn-secondary btn-sm" onClick={() => void link.reload()}>I sent it</button>
        </div>
      ) : <div><button className="btn btn-secondary" onClick={make}>Link Telegram</button></div>}
      {!safeBot && <p className="faint small">The bot isn’t set up yet. The person who runs this app can turn it on.</p>}
    </section>
  );
}

function PushCard() {
  const toast = useToast();
  const [state, setState] = useState<{ on: boolean; friends: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { void currentPush().then(setState).catch(() => setState({ on: false, friends: false })); }, []);
  async function turn(on: boolean, friends: boolean) {
    setBusy(true);
    try { if (on) await enablePush(friends); else await disablePush(); setState({ on, friends: on && friends }); toast(on ? 'Alerts are on for this device' : 'Alerts are off for this device'); }
    catch (e) { toast((e as Error).message, 'error'); }
    setBusy(false);
  }
  return (
    <section className="card stack">
      <h2 className="row"><BellRing aria-hidden /> Push alerts on this device</h2>
      <p className="muted">Tasks and outlier alerts show as notifications, even when the app is closed, with a count on the app icon. {isIos() ? 'On iPhone this works in the Home Screen app (iOS 16.4 or later).' : ''}</p>
      {!pushSupported() && <Notice kind="info">{isIos() && !isStandalone() ? 'Add this app to your Home Screen, open it from there, then turn alerts on.' : 'This browser can\'t show push alerts.'}</Notice>}
      {pushSupported() && state && (
        <div className="stack-sm">
          <label className="row-between"><span>Tasks and outlier alerts</span><span className="switch"><input type="checkbox" checked={state.on} disabled={busy} onChange={(e) => turn(e.target.checked, state.friends)} aria-label="Tasks and outlier alerts" /><span /></span></label>
          <label className="row-between"><span>Also when a friend saves a video</span><span className="switch"><input type="checkbox" checked={state.friends} disabled={busy || !state.on} onChange={(e) => turn(true, e.target.checked)} aria-label="Friend saves" /><span /></span></label>
        </div>
      )}
    </section>
  );
}

function PhoneDefaults() {
  const { userId, libraries } = useSession();
  const toast = useToast();
  const writable = (libraries ?? []).filter((l) => l.role !== 'viewer');
  const [lib, setLib] = useState<string | null>(null);
  useEffect(() => { void sb().from('profiles').select('default_library_id').eq('id', userId).maybeSingle().then(({ data }) => setLib(data?.default_library_id ?? '')); }, [userId]);
  if (writable.length < 2 || lib === null) return null;
  return (
    <section className="card stack">
      <Field label="Shortcuts, the Android app and Telegram save into" hint="This follows the library you pick at the top of the app (the extension does too). Change it here to set it on its own.">
        <select className="select" value={lib} onChange={async (e) => {
          setLib(e.target.value);
          const { error } = await sb().from('profiles').update({ default_library_id: e.target.value || null }).eq('id', userId);
          if (error) toast(error.message, 'error'); else toast('Saved');
        }}>
          <option value="">The first library I own</option>{writable.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
        </select>
      </Field>
    </section>
  );
}

function PlaylistImport() {
  const { library } = useSession();
  const toast = useToast();
  const [value, setValue] = useState('');
  const row = useLive(async () => (library ? must(sb().from('libraries').select('youtube_import_playlist_id, youtube_import_checked_at, youtube_import_error').eq('id', library.id).single()) : null) as Promise<any>, [], library?.id ?? null, [library?.id]);
  useEffect(() => { setValue(row.data?.youtube_import_playlist_id ?? ''); }, [row.data?.youtube_import_playlist_id]);
  if (!library) return null;
  const owner = library.role === 'owner';
  const id = playlistId(value);
  return (
    <form className="card stack" onSubmit={async (e) => {
      e.preventDefault();
      const { error } = await sb().from('libraries').update({ youtube_import_playlist_id: id }).eq('id', library.id);
      if (error) toast(error.message, 'error'); else { toast(id ? 'Playlist saved; it is checked once a day' : 'Playlist import is off'); void row.reload(); }
    }}>
      <h2 className="row"><ListVideo aria-hidden /> YouTube playlist import for {library.name}</h2>
      <p className="muted">In the YouTube app, save videos to one playlist set to Unlisted. New videos in it land in this library's Inbox once a day. Watch Later can't be read, so use your own playlist.</p>
      <Field label="Playlist link" hint={!owner ? 'Only the owner can change this.' : row.data?.youtube_import_error ? `Last check: ${row.data.youtube_import_error}` : row.data?.youtube_import_checked_at ? `Checked ${timeAgo(row.data.youtube_import_checked_at)}` : 'Needs the YouTube key on the server (README step 5).'}>
        <input className="input" value={value} onChange={(e) => setValue(e.target.value)} placeholder="https://www.youtube.com/playlist?list=PL…" disabled={!owner} />
      </Field>
      {owner && <div className="row-end"><button className="btn btn-primary" disabled={!!value && !id}>{value ? 'Save playlist' : 'Turn off'}</button></div>}
    </form>
  );
}

export function playlistId(v: string): string | null {
  const t = v.trim();
  if (!t) return null;
  try { const u = new URL(t); const l = u.searchParams.get('list'); if (l && /^[A-Za-z0-9_-]{10,64}$/.test(l)) return l; } catch { /* not a link */ }
  return /^[A-Za-z0-9_-]{10,64}$/.test(t) ? t : null;
}

export function supabaseHost() { return loadWebConfig()?.supabaseUrl ?? ''; }
