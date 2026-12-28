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
