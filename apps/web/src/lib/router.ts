import { useEffect, useState } from 'react';

/** Splits an address hash: #/video/<id>?lib=<library> → parts ['video', '<id>'] and query { lib: '<library>' }. */
export function parseHash(hash: string): { parts: string[]; query: Record<string, string> } {
  const raw = hash.replace(/^#\/?/, '');
  const at = raw.indexOf('?');
  const path = at < 0 ? raw : raw.slice(0, at);
  const query: Record<string, string> = {};
  if (at >= 0) new URLSearchParams(raw.slice(at + 1)).forEach((v, k) => { query[k] = v; });
  const parts = path.split('/').filter(Boolean).map((p) => { try { return decodeURIComponent(p); } catch { return p; } });
  return { parts, query };
}

/** Tiny hash router: #/library, #/video/<id>, #/invite/<code> ... (a ?query after the path is left out; see parseHash) */
export function useRoute(): string[] {
  const read = () => parseHash(location.hash).parts;
  const [parts, setParts] = useState(read);
  useEffect(() => {
    const on = () => setParts(read());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return parts;
}

export function go(path: string) { location.hash = `#/${path}`; }

/** True for an id as the library makes them (a cut-off or mistyped link is not one). */
export const isId = (s: string | undefined | null) => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(s ?? '');

// Pages opened from inside the app are marked, so closing a video can go back to the page it was opened from
if (typeof window !== 'undefined') window.addEventListener('hashchange', () => { if (!history.state) history.replaceState({ inApp: true }, ''); });

/** Back to the page this one was opened from, or to `path` when it was opened by a link. */
export function goBack(path: string) { if ((history.state as { inApp?: boolean } | null)?.inApp) history.back(); else go(path); }
