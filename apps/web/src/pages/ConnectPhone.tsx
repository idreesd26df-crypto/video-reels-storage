import { useState } from 'react';
import { Smartphone } from 'lucide-react';
import { sb } from '../lib/client';
import { handOver, isConnectCode } from '../lib/connect-phone';
import { useSession } from '../lib/session';
import { Notice, useToast } from '../ui/kit';

/** Opened by the Android app's "Connect this phone": one press makes a save key and hands it to the app. */
export function ConnectPhonePage({ code }: { code?: string }) {
  const { library, email } = useSession();
  const toast = useToast();
  const [key, setKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ready = isConnectCode(code) && /Android/.test(navigator.userAgent);
  async function connect() {
    setBusy(true);
    let k = key; // pressed again: the same key, not another one
    if (!k) {
      const { data, error } = await sb().rpc('create_save_key', { key_label: 'Android phone' });
      if (error) { setBusy(false); return toast(error.message, 'error'); }
      setKey(k = data as string);
    }
    setBusy(false);
    location.href = handOver(k, code!);
  }
  return (
    <div className="page page-narrow">
      <header className="page-head"><div><h1>Connect this phone</h1></div></header>
      <section className="card stack">
        {!ready ? <p>On your Android phone, open <strong>Video Library Saver</strong> and press <strong>Connect this phone</strong>.</p> : (
          <>
            <p>Video Library Saver on this phone will save to your libraries as <strong>{email}</strong>{library ? <> (now showing: {library.name})</> : null}.</p>
            <p className="muted">It can add videos and competitors, and nothing else. Stop it any time in Settings, Save keys.</p>
            <button className="btn btn-primary btn-lg" onClick={() => void connect()} disabled={busy}>{busy ? <span className="spinner" /> : <Smartphone />} Connect</button>
            {key && <Notice kind="info">The app should be open now. If not, press Connect again.</Notice>}
            <p className="faint small">Didn’t press this in the app yourself? Close this page.</p>
          </>
        )}
      </section>
    </div>
  );
}
