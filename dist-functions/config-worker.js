// workers/config/src/handler.ts
var HEADERS = {
  "Content-Type": "application/json",
  "Access-Control-Allow-Origin": "*"
};
var PROJECT_URL = /^https:\/\/[a-z0-9-]+\.supabase\.co$/;
function json(body, status, extra = {}) {
  return new Response(JSON.stringify(body), { status, headers: { ...HEADERS, ...extra } });
}
function handle(request, env) {
  const { pathname } = new URL(request.url);
  if (pathname !== "/config") return json({ error: "not found" }, 404);
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Max-Age": "86400"
    } });
  }
  if (request.method !== "GET" && request.method !== "HEAD") return json({ error: "method not allowed" }, 405, { Allow: "GET, OPTIONS" });
  const supabaseUrl = env.SUPABASE_URL?.trim().replace(/\/$/, "");
  const anonKey = env.ANON_KEY?.trim();
  if (!supabaseUrl || !anonKey || !PROJECT_URL.test(supabaseUrl)) return json({ error: "not configured" }, 503, { "Cache-Control": "no-store" });
  return json({ supabaseUrl, anonKey }, 200, { "Cache-Control": "public, max-age=300" });
}

// workers/config/src/index.ts
var src_default = {
  async fetch(request, env) {
    return handle(request, env);
  }
};
export {
  src_default as default
};
