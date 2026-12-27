import { createRoot } from 'react-dom/client';
import '@vl/core/styles/design.css';
import './style.css';
import { App } from './App';
import { applyTheme } from './lib/theme';
import { takeShared } from './lib/phone';
import { cleanInviteHash } from './lib/invite-link';
// A video shared to the installed app (Android share target) arrives as ?share_text=...; keep it through sign-in
const shared = takeShared();
if (shared) sessionStorage.setItem('vl-shared', shared.text);
// The service worker makes the app installable, opens it offline and shows push alerts
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  window.addEventListener('load', () => { void navigator.serviceWorker.register('./sw.js').catch(() => {}); });
}
// Older invite links carried a library connection after the code: only the code is used now
cleanInviteHash();
// Registered before the app's router, so a link opened while the app runs is cleaned before the route is read
window.addEventListener('hashchange', () => { cleanInviteHash(); });
// Left by older versions that had a manual connect form
try { localStorage.removeItem('vl-manual-connect'); } catch { /* storage blocked */ }
applyTheme();
createRoot(document.getElementById('root')!).render(<App />);
