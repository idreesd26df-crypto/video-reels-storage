import { createRoot } from 'react-dom/client';
import '@vl/core/styles/design.css';
import './style.css';
import { App } from './App';
import { applyTheme } from './lib/theme';
import { takeShared } from './lib/phone';
import { loadWebConfig } from './lib/client';
import { takeInviteConnection } from './lib/invite-link';
// A video shared to the installed app (Android share target) arrives as ?share_text=...; keep it through sign-in
const shared = takeShared();
if (shared) sessionStorage.setItem('vl-shared', shared.text);
// The service worker makes the app installable, opens it offline and shows push alerts
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  window.addEventListener('load', () => { void navigator.serviceWorker.register('./sw.js').catch(() => {}); });
}
// An invite link can carry the library's connection; read it once and clean it out of the address bar
const join = takeInviteConnection(loadWebConfig());
// One opened while the app is already running: start again so it's read (and cleaned) the same way
window.addEventListener('hashchange', () => { if (/^#\/invite\/[^/?]+\?/.test(location.hash)) location.reload(); });
applyTheme();
createRoot(document.getElementById('root')!).render(<App join={join} />);
