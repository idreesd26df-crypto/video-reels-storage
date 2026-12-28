import { createRoot } from 'react-dom/client';
import { useCallback, useEffect, useState } from 'react';
import { Bookmark } from 'lucide-react';
import '@vl/core/styles/design.css';
import '../popup/style.css';
import type { State } from '../../lib/messages';
import { ask } from '../popup/api';
import { SettingsForm } from '../popup/Settings';
import { SignIn } from '../popup/Auth';
import { ACCOUNT_KEY } from '../../lib/page-account';
import { Notice } from '../popup/ui';

/** The extension's settings page (chrome://extensions > Details > Extension options, or right-click the icon > Options). */
function Options() {
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState('');
  const refresh = useCallback(() => ask<State>({ type: 'state' }).then(setState).catch((e) => setError((e as Error).message)), []);
  useEffect(() => { void refresh(); }, [refresh]);
  // Signed in or out from the popup while this page is open: show the same here
  useEffect(() => {
    const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => { if (area === 'local' && changes[ACCOUNT_KEY]) void refresh(); };
    chrome.storage?.onChanged?.addListener(onChange);
    return () => chrome.storage?.onChanged?.removeListener(onChange);
  }, [refresh]);
  return (
    <div className="options-wrap">
      <header className="row"><span className="logo"><Bookmark /></span><div><h1>Video Library settings</h1><p className="muted small">Saved on this computer only. Your library itself lives in your account.</p></div></header>
      {error && <Notice kind="error">{error}</Notice>}
      {!state ? <span className="row muted"><span className="spinner" /> Loading…</span>
        : !state.configured ? <div className="card"><Notice kind="error">Couldn't reach Video Library. Check your connection, then reload this page.</Notice></div>
        : !state.signedIn ? <div className="card options-auth"><SignIn state={state} onDone={() => void refresh()} /></div>
          : <div className="card"><SettingsForm state={state} onChange={() => void refresh()} full /></div>}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Options />);
