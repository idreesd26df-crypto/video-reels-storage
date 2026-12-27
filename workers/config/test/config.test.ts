import { describe, it, expect } from 'vitest';
import worker from '../src/index';
import { handle } from '../src/handler';

// Made-up values only
const env = { SUPABASE_URL: 'https://abcdefghijklmnop.supabase.co', ANON_KEY: 'eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.fake' };
const req = (path: string, method = 'GET') => new Request(`https://config.example.workers.dev${path}`, { method });

describe('config worker', () => {
  it('returns the connection as JSON anyone may read, cached for 5 minutes', async () => {
    const r = await worker.fetch(req('/config'), env);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ supabaseUrl: env.SUPABASE_URL, anonKey: env.ANON_KEY });
    expect(r.headers.get('content-type')).toBe('application/json');
    expect(r.headers.get('access-control-allow-origin')).toBe('*');
    expect(r.headers.get('cache-control')).toBe('public, max-age=300');
  });
  it('drops a trailing slash and spaces from the project URL', async () => {
    const r = handle(req('/config'), { SUPABASE_URL: ` ${env.SUPABASE_URL}/ `, ANON_KEY: ` ${env.ANON_KEY} ` });
    expect(await r.json()).toEqual({ supabaseUrl: env.SUPABASE_URL, anonKey: env.ANON_KEY });
  });
  it('answers the CORS preflight', () => {
    const r = handle(req('/config', 'OPTIONS'), env);
    expect(r.status).toBe(204);
    expect(r.headers.get('access-control-allow-origin')).toBe('*');
    expect(r.headers.get('access-control-allow-methods')).toContain('GET');
  });
  it('says not configured when a value is missing or the URL is not a Supabase project', async () => {
    for (const e of [{}, { SUPABASE_URL: env.SUPABASE_URL }, { ANON_KEY: env.ANON_KEY },
      { ...env, SUPABASE_URL: 'https://evil.example.com' }, { ...env, SUPABASE_URL: 'http://abcdefghijklmnop.supabase.co' }]) {
      const r = handle(req('/config'), e);
      expect(r.status).toBe(503);
      expect(await r.json()).toEqual({ error: 'not configured' });
      expect(r.headers.get('content-type')).toBe('application/json');
    }
  });
  it('404s any other path and refuses writes', () => {
    expect(handle(req('/'), env).status).toBe(404);
    expect(handle(req('/config/x'), env).status).toBe(404);
    expect(handle(req('/config', 'POST'), env).status).toBe(405);
  });
});
