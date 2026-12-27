/**
 * Hands out the library's public connection: the Supabase project URL and its public (anon) key.
 * Both values are meant to be public (the anon key only works within the database's row-level security);
 * they live in the worker's settings so they are never written into the repo or a build.
 */
export interface Env { SUPABASE_URL?: string; ANON_KEY?: string }

const HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
};
const PROJECT_URL = /^https:\/\/[a-z0-9-]+\.supabase\.co$/;

function json(body: unknown, status: number, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...HEADERS, ...extra } });
}

export function handle(request: Request, env: Env): Response {
  const { pathname } = new URL(request.url);
  if (pathname !== '/config') return json({ error: 'not found' }, 404);
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
    } });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') return json({ error: 'method not allowed' }, 405, { Allow: 'GET, OPTIONS' });
  const supabaseUrl = env.SUPABASE_URL?.trim().replace(/\/$/, '');
  const anonKey = env.ANON_KEY?.trim();
  if (!supabaseUrl || !anonKey || !PROJECT_URL.test(supabaseUrl)) return json({ error: 'not configured' }, 503, { 'Cache-Control': 'no-store' });
  return json({ supabaseUrl, anonKey }, 200, { 'Cache-Control': 'public, max-age=300' });
}
