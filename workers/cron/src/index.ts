// Cloudflare Worker (free plan): once a day, ask Supabase to refresh tracked accounts.
// Settings: FUNCTION_URL (https://<project>.supabase.co/functions/v1/track-accounts), ANON_KEY, CRON_SECRET (same as the function's).
export interface Env { FUNCTION_URL: string; ANON_KEY: string; CRON_SECRET: string }

export async function runTracking(env: Env, f: typeof fetch = fetch): Promise<{ ok: boolean; status: number; body: string }> {
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/functions\/v1\/track-accounts$/.test(env.FUNCTION_URL)) {
    return { ok: false, status: 0, body: 'FUNCTION_URL is not a Supabase track-accounts address' };
  }
  const r = await f(env.FUNCTION_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.ANON_KEY}`, 'x-cron-secret': env.CRON_SECRET, 'Content-Type': 'application/json' },
    body: '{}',
  });
  return { ok: r.ok, status: r.status, body: (await r.text()).slice(0, 2000) };
}

export default {
  async scheduled(_event: unknown, env: Env, ctx: { waitUntil(p: Promise<unknown>): void }) {
    ctx.waitUntil(runTracking(env).then((r) => console.log(`track-accounts ${r.status}: ${r.body}`)));
  },
};
