import { createRoot } from 'react-dom/client';
import { useCallback, useEffect, useState } from 'react';
import { Bookmark } from 'lucide-react';
import '@vl/core/styles/design.css';
import '../popup/style.css';
import type { State } from '../../lib/messages';
import { ask } from '../popup/api';
import { SettingsForm } from '../popup/Settings';
import { Notice } from '../popup/ui';

/** The extension's settings page (chrome://extensions > Details > Extension options, or right-click the icon > Options). */
function Options() {
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState('');
  const refresh = useCallback(() => ask<State>({ type: 'state' }).then(setState).catch((e) => setError((e as Error).message)), []);
  useEffect(() => { void refresh(); }, [refresh]);
  return (
    <div className="options-wrap">
      <header className="row"><span className="logo"><Bookmark /></span><div><h1>Video Library settings</h1><p className="muted small">Saved on this computer only. Your library itself lives in your account.</p></div></header>
      {error && <Notice kind="error">{error}</Notice>}
      {!state ? <span className="row muted"><span className="spinner" /> Loading…</span>
        : !state.signedIn ? <div className="card"><Notice kind="info">Sign in from the extension's toolbar icon first.</Notice></div>
          : <div className="card"><SettingsForm state={state} onChange={() => void refresh()} full /></div>}
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Options />);
