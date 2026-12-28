// supabase/functions/_shared/links.ts
var YT_ID = /^[A-Za-z0-9_-]{11}$/;
var TT_ID = /^\d{15,25}$/;
var IG_CODE = /^[A-Za-z0-9_-]{5,40}$/;
function findLink(text) {
  if (!text) return null;
  const m = text.match(/https?:\/\/[^\s<>"'`]+/i) ?? text.match(/\b(?:www\.|m\.|vm\.|vt\.)?(?:youtube\.com|youtu\.be|tiktok\.com|instagram\.com)\/[^\s<>"'`]+/i);
  if (!m) return null;
  const raw = m[0].replace(/[),.;!?]+$/, "");
  return /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
}
function host(u) {
  return u.hostname.toLowerCase().replace(/^(www|m|mobile)\./, "");
}
function isShortLink(link) {
  let u;
  try {
    u = new URL(link);
  } catch {
    return false;
  }
  const h = host(u);
  return h === "vm.tiktok.com" || h === "vt.tiktok.com" || h === "tiktok.com" && /^\/t\/[A-Za-z0-9]+/.test(u.pathname) || h === "instagram.com" && /^\/share\//.test(u.pathname);
}
function allowedHost(link) {
  let u;
  try {
    u = new URL(link);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return false;
  const h = host(u);
  return ["youtube.com", "youtu.be", "tiktok.com", "vm.tiktok.com", "vt.tiktok.com", "instagram.com"].includes(h);
}
function parseVideoLink(link) {
  if (!link) return null;
  let u;
  try {
    u = new URL(link.trim());
  } catch {
    return null;
  }
  if (!allowedHost(u.toString())) return null;
  const h = host(u);
  const parts = u.pathname.split("/").filter(Boolean);
  if (h === "youtu.be") {
    const id = parts[0];
    return id && YT_ID.test(id) ? { platform: "youtube", platform_id: id, format: "long", url: `https://www.youtube.com/watch?v=${id}`, guessedFormat: true } : null;
  }
  if (h === "youtube.com") {
    if (parts[0] === "watch") {
      const id = u.searchParams.get("v");
      return id && YT_ID.test(id) ? { platform: "youtube", platform_id: id, format: "long", url: `https://www.youtube.com/watch?v=${id}`, guessedFormat: true } : null;
    }
    if ((parts[0] === "shorts" || parts[0] === "live" || parts[0] === "embed") && parts[1] && YT_ID.test(parts[1])) {
      const short = parts[0] === "shorts";
      return {
        platform: "youtube",
        platform_id: parts[1],
        format: short ? "short" : "long",
        url: short ? `https://www.youtube.com/shorts/${parts[1]}` : `https://www.youtube.com/watch?v=${parts[1]}`,
        guessedFormat: !short
      };
    }
    return null;
  }
  if (h === "tiktok.com") {
    const vi = parts.indexOf("video");
    const id = vi >= 0 ? parts[vi + 1] : parts[0] === "embed" ? parts[parts.length - 1] : void 0;
    if (!id || !TT_ID.test(id)) return null;
    const user = parts[0]?.startsWith("@") && /^@[A-Za-z0-9._]{1,40}$/.test(parts[0]) ? parts[0] : null;
    return {
      platform: "tiktok",
      platform_id: id,
      format: "short",
      url: user ? `https://www.tiktok.com/${user}/video/${id}` : `https://www.tiktok.com${u.pathname.replace(/\/+$/, "")}`,
      guessedFormat: false
    };
  }
  if (h === "instagram.com") {
    const i = parts.findIndex((p) => ["reel", "reels", "p", "tv"].includes(p));
    const code = i >= 0 ? parts[i + 1] : void 0;
    if (!code || !IG_CODE.test(code)) return null;
    const kind = parts[i] === "p" ? "p" : "reel";
    return { platform: "instagram", platform_id: code, format: "short", url: `https://www.instagram.com/${kind}/${code}/`, guessedFormat: false };
  }
  return null;
}
var SHORT_LINK_BUDGET_MS = 5e3;
async function resolveShortLink(link, f = fetch, budgetMs = SHORT_LINK_BUDGET_MS) {
  const deadline = Date.now() + budgetMs;
  const walk = async () => {
    let current = link;
    for (let hop = 0; hop < 5; hop++) {
      if (!allowedHost(current)) return null;
      if (!isShortLink(current)) return current;
      const left = deadline - Date.now();
      if (left <= 0) return null;
      const res = await f(current, { method: "GET", redirect: "manual", signal: AbortSignal.timeout(left) }).catch(() => null);
      if (!res) return null;
      const next = res.headers.get("location");
      try {
        await res.body?.cancel();
      } catch {
      }
      if (!next || res.status < 300 || res.status >= 400) return null;
      current = new URL(next, current).toString();
    }
    return null;
  };
  let timer;
  const cap = new Promise((r) => {
    timer = setTimeout(() => r(null), Math.max(0, budgetMs));
  });
  try {
    return await Promise.race([walk(), cap]);
  } finally {
    clearTimeout(timer);
  }
}
async function readSharedLinkDetailed(input, f = fetch, budgetMs = SHORT_LINK_BUDGET_MS) {
  const str = (v) => typeof v === "string" ? v.slice(0, 2e3) : "";
  const found = findLink(str(input.url)) ?? findLink(str(input.text)) ?? findLink(str(input.title));
  if (!found) return { ok: false, reason: "no_link" };
  if (isShortLink(found)) {
    const real = await resolveShortLink(found, f, budgetMs);
    if (!real) return { ok: false, reason: "short_unresolved", found };
    const link2 = parseVideoLink(real);
    return link2 ? { ok: true, link: link2 } : { ok: false, reason: "not_video", found };
  }
  const link = parseVideoLink(found);
  return link ? { ok: true, link } : { ok: false, reason: "not_video", found };
}
async function readSharedLink(input, f = fetch) {
  const r = await readSharedLinkDetailed(input, f);
  return r.ok ? r.link : null;
}

// supabase/functions/_shared/rest.ts
var Rest = class {
  /** timeoutMs: optional limit per request; a request that takes longer fails with code 'timeout'. */
  constructor(base, apikey, auth, timeoutMs) {
    this.base = base;
    this.apikey = apikey;
    this.auth = auth;
    this.timeoutMs = timeoutMs;
  }
  async call(method, path, body, prefer) {
    const res = await fetch(`${this.base}/rest/v1/${path}`, {
      method,
      headers: {
        apikey: this.apikey,
        Authorization: this.auth,
        "Content-Type": "application/json",
        ...prefer ? { Prefer: prefer } : {}
      },
      body: body === void 0 ? void 0 : JSON.stringify(body),
      ...this.timeoutMs ? { signal: AbortSignal.timeout(this.timeoutMs) } : {}
    }).catch((e) => {
      const timedOut = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
      const err = new Error(timedOut ? "The database took too long to answer" : "Could not reach the database");
      err.code = timedOut ? "timeout" : "network";
      throw err;
    });
    const text = await res.text();
    const data = text ? JSON.parse(text) : null;
    if (!res.ok) {
      const e = new Error(data?.message ?? `HTTP ${res.status}`);
      e.code = data?.code;
      throw e;
    }
    return data;
  }
  select(table, query) {
    return this.call("GET", `${table}?${query}`);
  }
  insert(table, row, returning = false) {
    return this.call("POST", table, row, returning ? "return=representation" : "return=minimal");
  }
  upsert(table, row, onConflict) {
    return this.call("POST", `${table}?on_conflict=${onConflict}`, row, "resolution=merge-duplicates,return=representation");
  }
  update(table, filter, patch) {
    return this.call("PATCH", `${table}?${filter}`, patch, "return=minimal");
  }
  rpc(fn, args) {
    return this.call("POST", `rpc/${fn}`, args);
  }
};

// supabase/functions/_shared/titles.ts
var WORD = "[\\p{L}\\p{N}_]";
function tidyHashtags(raw) {
  let t = raw.replace(/\s+/g, " ");
  t = t.replace(new RegExp(`#(${WORD}+)#(?=\\1${WORD})`, "giu"), "#");
  t = t.replace(new RegExp(`(#${WORD}+)(?=#${WORD})`, "gu"), "$1 ");
  t = t.replace(/(^|\s)[#@]+(?=\s|$)/g, "$1");
  const seen = /* @__PURE__ */ new Set();
  t = t.replace(new RegExp(`(^|\\s)#(${WORD}+)(?=\\s|$)`, "gu"), (whole, lead, tag) => {
    const k = tag.toLowerCase();
    if (seen.has(k)) return lead;
    seen.add(k);
    return whole;
  });
  return t.replace(/\s+/g, " ").trim();
}
function cutText(raw, max) {
  const s2 = raw.replace(/\s+/g, " ").trim();
  if (s2.length <= max) return s2;
  const room = Math.max(1, max - 1);
  let cut = s2.slice(0, room);
  const nextIsSpace = s2.charAt(room) === " ";
  if (!nextIsSpace) {
    const space = cut.lastIndexOf(" ");
    if (space > 0) cut = cut.slice(0, space);
  }
  const trimmed = cut.replace(new RegExp(`(\\s+[#@]${WORD}*)+$`, "u"), "");
  if (trimmed.trim()) cut = trimmed;
  return `${cut.replace(/[\s,;:\-–—|]+$/, "")}\u2026`;
}
function tidyTitle(raw, max = 300) {
  if (typeof raw !== "string") return void 0;
  const t = tidyHashtags(raw);
  if (!t) return void 0;
  return cutText(t, max);
}

// supabase/functions/_shared/enrich.ts
var obj = (v) => v && typeof v === "object" ? v : {};
var s = (v) => typeof v === "string" && v.trim() ? v.trim() : void 0;
var n = (v) => typeof v === "string" && /^\d+$/.test(v) ? Number(v) : typeof v === "number" ? v : void 0;
var httpUrl = (v) => {
  const u = s(v);
  return u && /^https?:\/\//i.test(u) ? u : void 0;
};
function isoDurationSeconds(d) {
  const m = d.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  if (!m || d === "P" || d === "PT") return null;
  const [, days, h, min, sec] = m.map((x) => Number(x ?? 0));
  return days * 86400 + h * 3600 + min * 60 + sec;
}
function parseYouTubeVideo(body) {
  const item = obj(body).items?.[0];
  if (!item) return null;
  const sn = obj(obj(item).snippet), st = obj(obj(item).statistics), cd = obj(obj(item).contentDetails), pl = obj(obj(item).player);
  const th = obj(sn.thumbnails);
  const stats = {};
  const views = n(st.viewCount), likes = n(st.likeCount), comments = n(st.commentCount);
  if (views !== void 0) stats.views = views;
  if (likes !== void 0) stats.likes = likes;
  if (comments !== void 0) stats.comments = comments;
  const out = { stats };
  const put = (k, v) => {
    if (v !== void 0) out[k] = v;
  };
  put("title", tidyTitle(s(sn.title)));
  put("caption", s(sn.description));
  put("published_at", s(sn.publishedAt));
  put("thumbnail_url", httpUrl(obj(th.high).url) ?? httpUrl(obj(th.medium).url) ?? httpUrl(obj(th.default).url));
  put("channel_id", s(sn.channelId));
  put("channel_title", s(sn.channelTitle));
  const dur = s(cd.duration);
  put("duration_seconds", dur ? isoDurationSeconds(dur) : void 0);
  const w = n(pl.embedWidth), h = n(pl.embedHeight);
  if (w && h && w > 0 && h > 0) {
    out.width = w;
    out.height = h;
  }
  return out;
}
function parseTikTokOembed(body) {
  const b = obj(body);
  const out = {};
  const t = tidyTitle(s(b.title)), a = s(b.author_unique_id), th = httpUrl(b.thumbnail_url);
  if (t) out.title = t;
  if (a) out.author_handle = a;
  if (th) out.thumbnail_url = th;
  return out;
}
var YT_VIDEO_PARTS = { part: "snippet,statistics,contentDetails,player", maxHeight: "1280" };
function formatFromSignals(s2) {
  if (s2.url && /youtube\.com\/shorts\//i.test(s2.url)) return { format: "short", sure: true };
  if (s2.duration_seconds != null && s2.duration_seconds > 180) return { format: "long", sure: true };
  if (s2.width && s2.height) return { format: s2.height >= s2.width ? "short" : "long", sure: true };
  return { format: "long", sure: false };
}
function youtubeUrl(id, format) {
  return format === "short" ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`;
}

// supabase/functions/_shared/enrich-run.ts
var env = (k) => typeof Deno !== "undefined" ? Deno.env.get(k) : void 0;
async function enrichVideo(db, video) {
  const filled = [];
  try {
    if (video.platform === "youtube") {
      const key = env("YOUTUBE_API_KEY");
      if (!key) return { filled, note: "YOUTUBE_API_KEY is not set" };
      const api = new URL(`${env("YOUTUBE_API_BASE") ?? "https://www.googleapis.com/youtube/v3"}/videos`);
      api.searchParams.set("part", YT_VIDEO_PARTS.part);
      api.searchParams.set("maxHeight", YT_VIDEO_PARTS.maxHeight);
      api.searchParams.set("id", video.platform_id);
      api.searchParams.set("key", key);
      const res = await fetch(api, { signal: AbortSignal.timeout(8e3) });
      if (!res.ok) return { filled, note: `YouTube API answered ${res.status}` };
      const yt = parseYouTubeVideo(await res.json());
      if (!yt) return { filled, note: "video not found on YouTube" };
      let accountId = video.account_id;
      if (yt.channel_id) {
        const [acc] = await db.upsert("accounts", {
          library_id: video.library_id,
          platform: "youtube",
          handle: yt.channel_id,
          platform_account_id: yt.channel_id,
          display_name: yt.channel_title ?? null,
          url: `https://www.youtube.com/channel/${yt.channel_id}`,
          updated_at: (/* @__PURE__ */ new Date()).toISOString()
        }, "library_id,platform,handle");
        if (acc) {
          accountId = acc.id;
          filled.push("account");
        }
      }
      const patch = {
        title: yt.title ?? video.title,
        caption: video.caption ?? yt.caption ?? null,
        published_at: yt.published_at ?? video.published_at,
        thumbnail_url: yt.thumbnail_url ?? video.thumbnail_url,
        account_id: accountId,
        updated_at: (/* @__PURE__ */ new Date()).toISOString()
      };
      const fmt = formatFromSignals({ url: video.saved_via === "extension" ? video.url : null, duration_seconds: yt.duration_seconds, width: yt.width, height: yt.height });
      if (video.saved_via !== "tracked" && fmt.sure && fmt.format !== video.format) {
        patch.format = fmt.format;
        patch.url = youtubeUrl(video.platform_id, fmt.format);
        filled.push("format");
      }
      await db.update("videos", `id=eq.${video.id}`, patch);
      await db.update("videos", `id=eq.${video.id}`, { format_checked_at: (/* @__PURE__ */ new Date()).toISOString() }).catch(() => void 0);
      for (const k of ["title", "published_at", "thumbnail_url"]) if (patch[k] && patch[k] !== video[k]) filled.push(k);
      if (Object.keys(yt.stats).length) {
        await db.insert("video_stats", { library_id: video.library_id, video_id: video.id, ...yt.stats, source: "api" });
        filled.push("stats");
      }
    } else if (video.platform === "tiktok") {
      const o = await tiktokOembed(video);
      if ("note" in o) return { filled, note: o.note };
      const patch = {};
      if (!video.title && o.title) patch.title = o.title;
      if (!video.thumbnail_url && o.thumbnail_url) patch.thumbnail_url = o.thumbnail_url;
      if (!video.account_id && o.author_handle && /^[A-Za-z0-9._]{1,40}$/.test(o.author_handle)) {
        try {
          const [acc] = await db.upsert("accounts", {
            library_id: video.library_id,
            platform: "tiktok",
            handle: o.author_handle,
            url: `https://www.tiktok.com/@${o.author_handle}`,
            updated_at: (/* @__PURE__ */ new Date()).toISOString()
          }, "library_id,platform,handle");
          if (acc) patch.account_id = acc.id;
        } catch {
        }
        if (/\/@\/video\/|\/share\/video\/|\/embed\//.test(video.url)) patch.url = `https://www.tiktok.com/@${o.author_handle}/video/${video.platform_id}`;
      }
      if (Object.keys(patch).length) {
        await db.update("videos", `id=eq.${video.id}`, { ...patch, updated_at: (/* @__PURE__ */ new Date()).toISOString() });
        filled.push(...Object.keys(patch));
      } else if (!o.title && !o.thumbnail_url) return { filled, note: "TikTok gave no title or picture for this video. Open it on TikTok with the extension to fill them in" };
    }
    return { filled };
  } catch (e) {
    return { filled, note: `lookup failed: ${e.message}` };
  }
}
function tiktokOembedTarget(video) {
  try {
    const u = new URL(String(video.url ?? ""));
    const m = u.pathname.match(/^\/@([^/]*)\/video\/(\d+)/);
    if (/(^|\.)tiktok\.com$/.test(u.hostname) && m && m[2] === video.platform_id) return `https://www.tiktok.com/@${m[1]}/video/${m[2]}`;
  } catch {
  }
  return `https://www.tiktok.com/@/video/${video.platform_id}`;
}
async function tiktokOembed(video, f = fetch) {
  const api = new URL(env("TIKTOK_OEMBED_URL") ?? "https://www.tiktok.com/oembed");
  api.searchParams.set("url", tiktokOembedTarget(video));
  const res = await f(api, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0 (compatible; VideoLibrary/0.8; oEmbed)" }, signal: AbortSignal.timeout(8e3) });
  if (!res.ok) return { note: `TikTok oEmbed answered ${res.status}` };
  let body;
  try {
    body = await res.json();
  } catch {
    return { note: "TikTok oEmbed did not answer with JSON" };
  }
  const b = body && typeof body === "object" ? body : {};
  if (!("title" in b) && !("thumbnail_url" in b) && ("code" in b || "message" in b || "status_msg" in b)) return { note: `TikTok oEmbed: ${String(b.message ?? b.status_msg ?? b.code).slice(0, 120)}` };
  return parseTikTokOembed(body);
}

// supabase/functions/_shared/webpush.ts
var enc = new TextEncoder();
function b64u(bytes) {
  let s2 = "";
  for (const b of bytes) s2 += String.fromCharCode(b);
  return btoa(s2).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function fromB64u(s2) {
  const pad = s2.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s2.length + 3) % 4);
  const bin = atob(pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
var concat = (...a) => {
  const out = new Uint8Array(a.reduce((n2, x) => n2 + x.length, 0));
  let o = 0;
  for (const x of a) {
    out.set(x, o);
    o += x.length;
  }
  return out;
};
async function hkdf(salt, ikm, info, bytes) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, bytes * 8));
}
async function encryptPayload(target, payload, salt = crypto.getRandomValues(new Uint8Array(16))) {
  const uaPublic = fromB64u(target.p256dh);
  const authSecret = fromB64u(target.auth);
  if (uaPublic.length !== 65 || authSecret.length < 16) throw new Error("bad subscription keys");
  const as = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey("raw", as.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", uaPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, as.privateKey, 256));
  const ikm = await hkdf(authSecret, shared, concat(enc.encode("WebPush: info\0"), uaPublic, asPublic), 32);
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, concat(payload, new Uint8Array([2]))));
  const header = new Uint8Array(16 + 4 + 1 + 65);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = 65;
  header.set(asPublic, 21);
  return concat(header, cipher);
}
async function vapidAuth(endpoint, keys, now = Math.floor(Date.now() / 1e3)) {
  const pub = fromB64u(keys.publicKey);
  if (pub.length !== 65) throw new Error("VAPID public key must be 65 bytes");
  const jwk = { kty: "EC", crv: "P-256", x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33, 65)), d: keys.privateKey, ext: true };
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const head = b64u(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const body = b64u(enc.encode(JSON.stringify({ aud: new URL(endpoint).origin, exp: now + 12 * 3600, sub: keys.subject })));
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(`${head}.${body}`)));
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${keys.publicKey}`;
}
function knownPushService(endpoint) {
  let u;
  try {
    u = new URL(endpoint);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" || u.port) return false;
  const h = u.hostname.toLowerCase();
  return h === "fcm.googleapis.com" || h === "updates.push.services.mozilla.com" || h === "web.push.apple.com" || h.endsWith(".push.apple.com") || h.endsWith(".notify.windows.com");
}
async function sendPush(target, message, keys, f = fetch) {
  if (!knownPushService(target.endpoint)) return "gone";
  const body = await encryptPayload(target, enc.encode(JSON.stringify(message)));
  const res = await f(target.endpoint, {
    method: "POST",
    headers: { Authorization: await vapidAuth(target.endpoint, keys), "Content-Encoding": "aes128gcm", "Content-Type": "application/octet-stream", TTL: "86400", Urgency: "normal" },
    body,
    signal: AbortSignal.timeout(8e3)
  }).catch(() => null);
  if (!res) return "failed";
  try {
    await res.body?.cancel();
  } catch {
  }
  if (res.status === 404 || res.status === 410) return "gone";
  return res.ok ? "ok" : "failed";
}

// supabase/functions/_shared/push-run.ts
function vapidKeys() {
  const publicKey = Deno.env.get("VAPID_PUBLIC_KEY");
  const privateKey = Deno.env.get("VAPID_PRIVATE_KEY");
  if (!publicKey || !privateKey) return null;
  return { publicKey, privateKey, subject: Deno.env.get("VAPID_SUBJECT") ?? "mailto:video-library@example.com" };
}
function appLink(path) {
  const base = Deno.env.get("APP_URL");
  return base && /^https?:\/\//.test(base) ? `${base.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}` : void 0;
}
async function pushToUsers(service, userIds, message, onlyFriendSaves = false) {
  const keys = vapidKeys();
  if (!keys || !userIds.length) return 0;
  const subs = await service.select(
    "push_subscriptions",
    `user_id=in.(${userIds.join(",")})${onlyFriendSaves ? "&friend_saves=eq.true" : ""}&select=id,endpoint,p256dh,auth`
  );
  let sent = 0;
  for (const s2 of subs) {
    const r = await sendPush(s2, message, keys).catch(() => "failed");
    if (r === "ok") sent++;
    if (r === "gone") await service.call("DELETE", `push_subscriptions?id=eq.${s2.id}`).catch(() => void 0);
  }
  return sent;
}
async function notifyFriends(service, videoId) {
  const recent = new Date(Date.now() - 10 * 60 * 1e3).toISOString();
  const rows = await service.call(
    "PATCH",
    `videos?id=eq.${videoId}&friends_notified_at=is.null&source=eq.saved&created_at=gt.${recent}`,
    { friends_notified_at: (/* @__PURE__ */ new Date()).toISOString() },
    "return=representation"
  );
  const v = rows?.[0];
  if (!v || !v.saved_by) return 0;
  const [who] = await service.select("profiles", `id=eq.${v.saved_by}&select=display_name`);
  const members = await service.select("library_members", `library_id=eq.${v.library_id}&user_id=neq.${v.saved_by}&select=user_id`);
  return pushToUsers(service, members.map((m) => m.user_id), {
    title: `${who?.display_name ?? "A friend"} saved a video`,
    body: v.title ?? v.url,
    url: appLink(`#/inbox`),
    tag: `save-${v.id}`
  }, true);
}

// supabase/functions/telegram-webhook/index.ts
var ok = () => new Response("ok");
function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
var pack = (uuid) => b64u(Uint8Array.from(uuid.replace(/-/g, "").match(/../g).map((h) => parseInt(h, 16))));
var unpack = (s2) => {
  const b = fromB64u(s2);
  if (b.length !== 16) return null;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};
Deno.serve(async (req) => {
  const secret = Deno.env.get("TELEGRAM_WEBHOOK_SECRET") ?? "";
  const given = req.headers.get("x-telegram-bot-api-secret-token") ?? "";
  if (secret.length < 16 || !safeEqual(given, secret)) return new Response("forbidden", { status: 403 });
  const bot = Deno.env.get("TELEGRAM_BOT_TOKEN");
  if (!bot) return ok();
  const api = `${Deno.env.get("TELEGRAM_API_BASE") ?? "https://api.telegram.org"}/bot${bot}`;
  const tg = (method, payload) => fetch(`${api}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(8e3)
  }).catch(() => null);
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const service = new Rest(Deno.env.get("SUPABASE_URL"), serviceKey, `Bearer ${serviceKey}`);
  let update;
  try {
    update = await req.json();
  } catch {
    return ok();
  }
  if (update.callback_query) {
    const q = update.callback_query;
    const chat2 = String(q.message?.chat?.id ?? "");
    const [kind, v, t] = String(q.data ?? "").split(":");
    const [link2] = /^-?\d{3,20}$/.test(chat2) ? await service.select("telegram_links", `chat_id=eq.${chat2}&select=user_id`) : [];
    const vid = v ? unpack(v) : null;
    const tag = t ? unpack(t) : null;
    let text2 = "That button no longer works";
    if (kind === "t" && link2 && vid && tag) {
      try {
        text2 = `Tagged: ${await service.rpc("tag_video_for", { uid: link2.user_id, vid, tag })}`;
      } catch {
        text2 = "You can only view this library, so tags are off";
      }
    }
    await tg("answerCallbackQuery", { callback_query_id: q.id, text: text2 });
    return ok();
  }
  const msg = update.message ?? update.channel_post;
  if (!msg?.chat?.id) return ok();
  const chat = String(msg.chat.id);
  if (!/^-?\d{3,20}$/.test(chat)) return ok();
  const text = (msg.text ?? msg.caption ?? "").slice(0, 2e3);
  const send = (t, extra = {}) => tg("sendMessage", { chat_id: chat, text: t, disable_web_page_preview: true, ...extra });
  const code = text.match(/^\/(?:start|link)\s+([A-Fa-f0-9]{10})\b/);
  if (code) {
    const name2 = await service.rpc("claim_telegram_link", { c: code[1], chat }).catch(() => null);
    await send(name2 ? `Linked to ${name2}. Send or share me any TikTok, Instagram or YouTube link and I'll save it to your Inbox.` : "That code didn't work. Codes last 10 minutes; make a new one in Settings, Telegram.");
    return ok();
  }
  const [link] = await service.select("telegram_links", `chat_id=eq.${chat}&select=user_id`);
  if (!link) {
    await send("Link this chat first: in the app open Settings, tap Link Telegram, and send me the code it shows.");
    return ok();
  }
  const found = await readSharedLink({ text });
  if (!found) {
    await send("Send me a TikTok, Instagram or YouTube video link and I'll save it to your Inbox.");
    return ok();
  }
  let saved;
  try {
    saved = await service.rpc("save_link_core", { uid: link.user_id, p: {
      platform: found.platform,
      platform_id: found.platform_id,
      format: found.format,
      url: found.url,
      saved_via: "telegram",
      inbox: true
    } });
  } catch (e) {
    await send(e.code === "VL403" ? e.message : "Saving failed; try again in a minute.");
    return ok();
  }
  const name = saved.library_name ?? "your library";
  const tags = await service.select("tags", `library_id=eq.${saved.library_id}&kind=in.(hook,format)&select=id,name&order=name.asc&limit=8`);
  const keyboard = tags.map((t) => ({ text: t.name.slice(0, 30), callback_data: `t:${pack(saved.video_id)}:${pack(t.id)}` }));
  const rows = [];
  for (let i = 0; i < keyboard.length; i += 2) rows.push(keyboard.slice(i, i + 2));
  await send(
    saved.status === "exists" ? `Already in ${name}${saved.saved_by_name ? `, saved by ${saved.saved_by_name}` : ""}.` : `Saved to the Inbox in ${name}.${rows.length ? " Tap to tag it:" : ""}`,
    rows.length ? { reply_markup: { inline_keyboard: rows } } : {}
  );
  if (saved.status === "saved") {
    const work = (async () => {
      const [video] = await service.select("videos", `id=eq.${saved.video_id}&select=*`);
      if (video) await enrichVideo(service, video);
      await notifyFriends(service, saved.video_id);
    })().catch(() => void 0);
    if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(work);
    else await work;
  }
  return ok();
});
