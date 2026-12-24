export type Theme = 'system' | 'light' | 'dark';
const KEY = 'vl-theme';
export function getTheme(): Theme { const t = localStorage.getItem(KEY); return t === 'light' || t === 'dark' ? t : 'system'; }
export function applyTheme(t: Theme = getTheme()) {
  if (t === 'system') { document.documentElement.removeAttribute('data-theme'); localStorage.removeItem(KEY); }
  else { document.documentElement.setAttribute('data-theme', t); localStorage.setItem(KEY, t); }
}
