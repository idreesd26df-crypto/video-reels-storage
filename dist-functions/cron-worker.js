// src/index.ts
async function runTracking(env, f = fetch) {
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/functions\/v1\/track-accounts$/.test(env.FUNCTION_URL)) {
    return { ok: false, status: 0, body: "FUNCTION_URL is not a Supabase track-accounts address" };
  }
  const r = await f(env.FUNCTION_URL, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.ANON_KEY}`, "x-cron-secret": env.CRON_SECRET, "Content-Type": "application/json" },
    body: "{}"
  });
  return { ok: r.ok, status: r.status, body: (await r.text()).slice(0, 2e3) };
}
var src_default = {
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(runTracking(env).then((r) => console.log(`track-accounts ${r.status}: ${r.body}`)));
  }
};
export {
  src_default as default,
  runTracking
};
