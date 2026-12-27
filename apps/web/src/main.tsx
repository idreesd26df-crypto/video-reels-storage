import { createRoot } from 'react-dom/client';
import '@vl/core/styles/design.css';
import './style.css';
import { App } from './App';
import { applyTheme } from './lib/theme';
import { takeShared } from './lib/phone';
// A video shared to the installed app (Android share target) arrives as ?share_text=...; keep it through sign-in
const shared = takeShared();
if (shared) sessionStorage.setItem('vl-shared', shared.text);
// The service worker makes the app installable, opens it offline and shows push alerts
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  window.addEventListener('load', () => { void navigator.serviceWorker.register('./sw.js').catch(() => {}); });
}
applyTheme();
createRoot(document.getElementById('root')!).render(<App />);
