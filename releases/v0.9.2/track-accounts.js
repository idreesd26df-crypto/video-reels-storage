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
  const s3 = raw.replace(/\s+/g, " ").trim();
  if (s3.length <= max) return s3;
  const room = Math.max(1, max - 1);
  let cut = s3.slice(0, room);
  const nextIsSpace = s3.charAt(room) === " ";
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
function uploadsPlaylistId(channelId) {
  return /^UC[A-Za-z0-9_-]{22}$/.test(channelId) ? `UU${channelId.slice(2)}` : null;
}
function parsePlaylistVideoIds(body) {
  const items = obj(body).items;
  if (!Array.isArray(items)) return [];
  return items.map((i) => s(obj(obj(i).contentDetails).videoId)).filter((x) => !!x && /^[A-Za-z0-9_-]{6,20}$/.test(x));
}
function parseYouTubeVideos(body) {
  const items = obj(body).items;
  if (!Array.isArray(items)) return [];
  return items.flatMap((item) => {
    const id = s(obj(item).id);
    const v = parseYouTubeVideo({ items: [item] });
    return id && v ? [{ ...v, id }] : [];
  });
}
var YT_VIDEO_PARTS = { part: "snippet,statistics,contentDetails,player", maxHeight: "1280" };
function formatFromSignals(s3) {
  if (s3.url && /youtube\.com\/shorts\//i.test(s3.url)) return { format: "short", sure: true };
  if (s3.duration_seconds != null && s3.duration_seconds > 180) return { format: "long", sure: true };
  if (s3.width && s3.height) return { format: s3.height >= s3.width ? "short" : "long", sure: true };
  return { format: "long", sure: false };
}
function youtubeUrl(id, format) {
  return format === "short" ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`;
}
function formatCorrection(v, yt) {
  if (v.format !== "short") return null;
  const r = formatFromSignals({ duration_seconds: yt.duration_seconds, width: yt.width, height: yt.height });
  return r.sure && r.format === "long" ? { format: "long", url: youtubeUrl(v.platform_id, "long") } : null;
}
function alertMessage(a) {
  const who = a.account ?? "A tracked account";
  const what = a.title ? `"${cutText(a.title, 120)}"` : "A post";
  return `${a.library}: ${what} by ${who} has ${a.ratio}x its usual views.
${a.url}`;
}
function channelLookup(handle) {
  if (/^UC[A-Za-z0-9_-]{22}$/.test(handle)) return { id: handle };
  const at = handle.match(/^@([A-Za-z0-9._-]{3,30})$/);
  if (at) return { forHandle: `@${at[1]}` };
  const user = handle.match(/^user:([A-Za-z0-9]{1,40})$/);
  if (user) return { forUsername: user[1] };
  return null;
}
function parseChannel(body) {
  const item = obj(body).items?.[0];
  const id = s(obj(item).id);
  if (!id || !/^UC[A-Za-z0-9_-]{22}$/.test(id)) return null;
  return { id, title: s(obj(obj(item).snippet).title), subscribers: n(obj(obj(item).statistics).subscriberCount) };
}
var IG_MEDIA_FIELDS = "id,caption,like_count,comments_count,view_count,media_type,media_product_type,permalink,timestamp,thumbnail_url";
function igDiscoveryUrl(base, igUserId, username, limit, mediaFields = IG_MEDIA_FIELDS) {
  if (!/^\d{5,25}$/.test(igUserId) || !/^[A-Za-z0-9._]{1,30}$/.test(username)) return null;
  const fields = `business_discovery.username(${username}){username,name,biography,website,profile_picture_url,followers_count,media_count,media.limit(${Math.min(Math.max(limit, 1), 50)}){${mediaFields}}}`;
  const u = new URL(`${base.replace(/\/$/, "")}/${igUserId}`);
  u.searchParams.set("fields", fields);
  return u.toString();
}
function parseIgDiscovery(body) {
  const bd = obj(obj(body).business_discovery);
  const username = s(bd.username);
  if (!username) return null;
  const data = obj(bd.media).data;
  const posts = (Array.isArray(data) ? data : []).flatMap((m) => {
    const o = obj(m);
    const isVideo = o.media_type === "VIDEO" || o.media_product_type === "REELS";
    const permalink = s(o.permalink);
    const code = permalink?.match(/^https:\/\/www\.instagram\.com\/(?:[A-Za-z0-9._]+\/)?(?:reel|reels|p|tv)\/([A-Za-z0-9_-]{5,40})\/?/)?.[1];
    const id = code ?? s(o.id);
    if (!isVideo || !id) return [];
    const url = code ? `https://www.instagram.com/reel/${code}/` : permalink && /^https:\/\//.test(permalink) ? permalink : null;
    if (!url) return [];
    const thumb = s(o.thumbnail_url);
    return [{
      platform_id: id,
      url,
      ...s(o.caption) ? { caption: s(o.caption).slice(0, 5e3) } : {},
      ...s(o.timestamp) ? { published_at: s(o.timestamp) } : {},
      ...thumb && /^https:\/\//.test(thumb) ? { thumbnail_url: thumb } : {},
      ...n(o.view_count) !== void 0 ? { views: n(o.view_count) } : {},
      ...n(o.like_count) !== void 0 ? { likes: n(o.like_count) } : {},
      ...n(o.comments_count) !== void 0 ? { comments: n(o.comments_count) } : {}
    }];
  });
  return {
    username,
    ...s(bd.name) ? { name: s(bd.name) } : {},
    ...s(bd.biography) ? { bio: s(bd.biography).slice(0, 1e3) } : {},
    ...httpUrl(bd.website) ? { bio_link: httpUrl(bd.website) } : {},
    ...httpUrl(bd.profile_picture_url) ? { avatar_url: httpUrl(bd.profile_picture_url) } : {},
    ...n(bd.followers_count) !== void 0 ? { followers: n(bd.followers_count) } : {},
    posts
  };
}
function igErrorMessage(body, status) {
  const e = obj(obj(body).error);
  const code = n(e.code);
  const msg = s(e.message) ?? `Instagram answered ${status}`;
  if (code === 190) return "Instagram access token expired or is invalid; make a new one (see the setup guide)";
  if (code === 110 || /business_discovery|Cannot find User|does not exist/i.test(msg)) return "Not found as a Business or Creator account; only those can be tracked";
  if (code === 4 || code === 17 || code === 32 || code === 613) return "Instagram rate limit reached; it will try again tomorrow";
  return msg.slice(0, 200);
}

// supabase/functions/_shared/enrich-run.ts
var env = (k) => typeof Deno !== "undefined" ? Deno.env.get(k) : void 0;
function missingDetailsQuery(nowMs, limit = 25, days = 60) {
  const since = new Date(nowMs - days * 864e5).toISOString();
  return `source=eq.saved&title=is.null&enrich_attempts=lt.3&created_at=gte.${since}&platform=in.(youtube,tiktok)&select=*&order=created_at.desc&limit=${Math.max(1, Math.min(limit, 50))}`;
}
function formatRecheckQuery(limit = 50) {
  return `platform=eq.youtube&format=eq.short&format_checked_at=is.null&select=id,platform_id,format,url&order=created_at.desc&limit=${Math.max(1, Math.min(limit, 50))}`;
}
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
  let s3 = "";
  for (const b of bytes) s3 += String.fromCharCode(b);
  return btoa(s3).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function fromB64u(s3) {
  const pad = s3.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s3.length + 3) % 4);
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
  for (const s3 of subs) {
    const r = await sendPush(s3, message, keys).catch(() => "failed");
    if (r === "ok") sent++;
    if (r === "gone") await service.call("DELETE", `push_subscriptions?id=eq.${s3.id}`).catch(() => void 0);
  }
  return sent;
}

// supabase/functions/_shared/creator.ts
var obj2 = (v) => v && typeof v === "object" ? v : {};
var s2 = (v) => typeof v === "string" && v.trim() ? v.trim() : void 0;
var apiCount = (v) => typeof v === "string" && /^\d{1,18}$/.test(v) ? Number(v) : typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : null;
var YT_SCAN_MAX = 200;
var YT_FULL_SCAN_EVERY_MS = 7 * 864e5;
function parseChannelStats(body) {
  const item = obj2(obj2(body).items?.[0]);
  const id = s2(item.id);
  if (!id || !/^UC[A-Za-z0-9_-]{22}$/.test(id)) return null;
  const st = obj2(item.statistics);
  const hidden = st.hiddenSubscriberCount === true;
  const thumbs = obj2(obj2(item.snippet).thumbnails);
  const picture = s2(obj2(thumbs.medium).url) ?? s2(obj2(thumbs.default).url);
  return {
    id,
    ...s2(obj2(item.snippet).title) ? { title: s2(obj2(item.snippet).title) } : {},
    ...s2(obj2(item.snippet).description) ? { bio: s2(obj2(item.snippet).description).slice(0, 1e3) } : {},
    .../^https:\/\//.test(picture ?? "") ? { avatar_url: picture } : {},
    subscribers: hidden ? null : apiCount(st.subscriberCount),
    video_count: apiCount(st.videoCount),
    total_views: apiCount(st.viewCount),
    hidden_subscribers: hidden
  };
}
function parsePlaylistPage(body) {
  const items = obj2(body).items;
  const ids = (Array.isArray(items) ? items : []).map((i) => s2(obj2(obj2(i).contentDetails).videoId)).filter((x) => !!x && /^[A-Za-z0-9_-]{6,20}$/.test(x));
  const next = s2(obj2(body).nextPageToken);
  return { ids, ...next && /^[A-Za-z0-9_-]{1,100}$/.test(next) ? { next } : {} };
}
function uploadsToRead(lastFullScan, postLimit, now = Date.now()) {
  const last = lastFullScan ? Date.parse(lastFullScan) : NaN;
  if (!Number.isFinite(last) || now - last >= YT_FULL_SCAN_EVERY_MS) return { count: YT_SCAN_MAX, full: true };
  return { count: Math.min(Math.max(postLimit, 5), 50), full: false };
}
function chunks(list, size = 50) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}
function accountStatsPatch(source, st, at = (/* @__PURE__ */ new Date()).toISOString()) {
  const patch = { stats_source: source, stats_checked_at: at };
  if (source === "youtube_api") {
    patch.followers = st.followers ?? null;
    patch.video_count = st.video_count ?? null;
    patch.total_views = st.total_views ?? null;
  } else {
    if (st.followers != null) patch.followers = st.followers;
    if (st.video_count != null) patch.video_count = st.video_count;
  }
  return patch;
}
function parseIgCounts(body) {
  const bd = obj2(obj2(body).business_discovery);
  return { followers: apiCount(bd.followers_count), media_count: apiCount(bd.media_count) };
}
function isMissingSchema(e) {
  const code = e?.code ?? "";
  const msg = e instanceof Error ? e.message : String(e ?? "");
  return code === "PGRST202" || code === "PGRST204" || code === "42703" || code === "42883" || /could not find the (function|column)|does not exist/i.test(msg);
}

// supabase/functions/_shared/creator-run.ts
async function readYouTubeChannel(yt, channelId, count) {
  let units = 1;
  const stats = parseChannelStats(await yt("channels", { part: "statistics,snippet", id: channelId }));
  const playlist = uploadsPlaylistId(channelId);
  const ids = [];
  let next;
  while (playlist && ids.length < count) {
    const page = parsePlaylistPage(await yt("playlistItems", { part: "contentDetails", playlistId: playlist, maxResults: String(Math.min(50, count - ids.length)), ...next ? { pageToken: next } : {} }));
    units++;
    for (const id of page.ids) if (!ids.includes(id)) ids.push(id);
    if (!page.next || page.ids.length === 0) break;
    next = page.next;
  }
  const videos = [];
  for (const batch of chunks(ids.slice(0, count))) {
    videos.push(...parseYouTubeVideos(await yt("videos", { ...YT_VIDEO_PARTS, id: batch.join(",") })));
    units++;
  }
  return { stats, videos, units };
}
async function storeProfile(db, id, p) {
  const patch = Object.fromEntries(Object.entries({ bio: p.bio, avatar_url: p.avatar_url, bio_link: p.bio_link }).filter(([, v]) => v));
  if (Object.keys(patch).length) await db.update("accounts", `id=eq.${id}`, patch).catch(() => void 0);
}
async function storeTotals(db, a, source, t, extra = {}) {
  const now = (/* @__PURE__ */ new Date()).toISOString();
  try {
    await db.update("accounts", `id=eq.${a.id}`, { ...accountStatsPatch(source, t, now), ...extra });
  } catch (e) {
    if (!isMissingSchema(e)) throw e;
  }
  const row = { library_id: a.library_id, account_id: a.id, followers: t.followers ?? null, source: "api" };
  try {
    await db.insert("account_snapshots", { ...row, video_count: t.video_count ?? null, total_views: t.total_views ?? null, detail_source: source });
  } catch (e) {
    if (!isMissingSchema(e)) throw e;
    if (t.followers != null) await db.insert("account_snapshots", row);
  }
}
async function storeTrackedVideos(db, items) {
  if (!items.length) return 0;
  const withCounts = items.filter((i) => Object.values(i.stats).some((v) => v != null)).length;
  try {
    await db.rpc("upsert_tracked_videos", { items });
    return withCounts;
  } catch (e) {
    if (!isMissingSchema(e)) throw e;
  }
  let n2 = 0;
  for (const it of [...items].sort((x, y) => (x.published_at ?? "").localeCompare(y.published_at ?? ""))) {
    const { stats, caption, ...p } = it;
    const videoId = await db.rpc("upsert_tracked_video", { p });
    if (caption && videoId) await db.update("videos", `id=eq.${videoId}&caption=is.null`, { caption: caption.slice(0, 5e3) }).catch(() => void 0);
    if (videoId && Object.values(stats).some((v) => v != null)) {
      await db.insert("video_stats", { library_id: it.library_id, video_id: videoId, views: stats.views ?? null, likes: stats.likes ?? null, comments: stats.comments ?? null, source: "api" });
      n2++;
    }
  }
  return n2;
}
async function storeYouTubeChannel(db, accs, read, full) {
  let posts = 0;
  const now = (/* @__PURE__ */ new Date()).toISOString();
  for (const a of accs) {
    if (read.stats) {
      await storeTotals(
        db,
        a,
        "youtube_api",
        { followers: read.stats.subscribers, video_count: read.stats.video_count, total_views: read.stats.total_views },
        full ? { uploads_scanned_at: now } : {}
      );
      await storeProfile(db, a.id, read.stats);
    }
    posts += await storeTrackedVideos(db, read.videos.map((v) => {
      const format = formatFromSignals(v).format;
      return {
        library_id: a.library_id,
        account_id: a.id,
        platform: "youtube",
        platform_id: v.id,
        format,
        url: youtubeUrl(v.id, format),
        title: v.title ?? null,
        published_at: v.published_at ?? null,
        thumbnail_url: v.thumbnail_url ?? null,
        caption: v.caption ?? null,
        stats: { views: v.stats.views ?? null, likes: v.stats.likes ?? null, comments: v.stats.comments ?? null }
      };
    }));
  }
  return posts;
}
async function storeInstagram(db, accs, p, counts) {
  let posts = 0;
  for (const a of accs) {
    if (p.name) await db.update("accounts", `id=eq.${a.id}`, { display_name: p.name }).catch(() => void 0);
    await storeProfile(db, a.id, p);
    await storeTotals(db, a, "instagram_api", { followers: counts.followers ?? p.followers ?? null, video_count: counts.media_count });
    posts += await storeTrackedVideos(db, p.posts.map((post) => ({
      library_id: a.library_id,
      account_id: a.id,
      platform: "instagram",
      platform_id: post.platform_id,
      format: "short",
      url: post.url,
      title: null,
      published_at: post.published_at ?? null,
      thumbnail_url: post.thumbnail_url ?? null,
      caption: post.caption ?? null,
      // Instagram gives views for Reels only; a missing number stays unknown
      stats: { views: post.views ?? null, likes: post.likes ?? null, comments: post.comments ?? null }
    })));
  }
  return posts;
}
async function refreshOldYouTubeCounts(db, yt, limit = 500, now = Date.now()) {
  const before = new Date(now - 25 * 864e5).toISOString();
  let rows = [];
  try {
    rows = await db.select("videos", `platform=eq.youtube&counts_source=eq.youtube_api&counts_checked_at=lt.${before}&archived_at=is.null&select=id,library_id,platform_id&order=counts_checked_at.asc&limit=${limit}`);
  } catch (e) {
    if (isMissingSchema(e)) return 0;
    throw e;
  }
  let n2 = 0;
  for (const batch of chunks(rows.filter((r) => /^[A-Za-z0-9_-]{6,20}$/.test(r.platform_id)))) {
    const found = parseYouTubeVideos(await yt("videos", { part: "statistics", id: [...new Set(batch.map((b) => b.platform_id))].join(",") }));
    const byId = new Map(found.map((f) => [f.id, f]));
    const readings = batch.flatMap((b) => {
      const f = byId.get(b.platform_id);
      return f ? [{ library_id: b.library_id, video_id: b.id, views: f.stats.views ?? null, likes: f.stats.likes ?? null, comments: f.stats.comments ?? null, source: "api" }] : [];
    });
    if (readings.length) {
      await db.insert("video_stats", readings);
      n2 += readings.length;
    }
  }
  return n2;
}

// supabase/functions/track-accounts/index.ts
var json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
Deno.serve(async (req) => {
  const secret = Deno.env.get("CRON_SECRET");
  const given = req.headers.get("x-cron-secret") ?? "";
  if (!secret || secret.length < 16 || !safeEqual(given, secret)) return json({ error: "forbidden" }, 403);
  const started = Date.now();
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const db = new Rest(Deno.env.get("SUPABASE_URL"), serviceKey, `Bearer ${serviceKey}`);
  const ytKey = Deno.env.get("YOUTUBE_API_KEY");
  const ytBase = Deno.env.get("YOUTUBE_API_BASE") ?? "https://www.googleapis.com/youtube/v3";
  const yt = async (path, params) => {
    const u = new URL(`${ytBase}/${path}`);
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
    u.searchParams.set("key", ytKey);
    const r = await fetch(u, { signal: AbortSignal.timeout(1e4) });
    if (!r.ok) throw new Error(`YouTube ${path} answered ${r.status}`);
    return r.json();
  };
  const report = { channels: 0, youtubeUnits: 0, refreshed: 0, expired: null, instagram: 0, posts: 0, imported: 0, detailsFilled: 0, formatsFixed: 0, errors: [], alertsSent: 0, pushesSent: 0 };
  const now = () => (/* @__PURE__ */ new Date()).toISOString();
  const status = (ids, error) => ids.length ? db.update("accounts", `id=in.(${ids.join(",")})`, { last_checked_at: now(), last_error: error?.slice(0, 300) ?? null }).catch(() => void 0) : void 0;
  if (ytKey) {
    const unresolved = await db.select("accounts", "tracked=eq.true&platform=eq.youtube&platform_account_id=is.null&select=id,handle");
    for (const a of unresolved) {
      const look = channelLookup(a.handle);
      if (!look) {
        await status([a.id], "Not a YouTube channel link");
        continue;
      }
      try {
        const ch = parseChannel(await yt("channels", { part: "id,snippet", ...look }));
        if (!ch) {
          await status([a.id], "YouTube has no channel with this name");
          continue;
        }
        await db.rpc("resolve_youtube_account", { acc: a.id, channel_id: ch.id, title: ch.title ?? null });
      } catch (e) {
        report.errors.push(`${a.handle}: ${e.message}`);
      }
    }
    const accounts = await db.select("accounts", "tracked=eq.true&platform=eq.youtube&select=id,library_id,platform_account_id,post_limit,uploads_scanned_at").catch(() => db.select("accounts", "tracked=eq.true&platform=eq.youtube&select=id,library_id,platform_account_id,post_limit"));
    const byChannel = /* @__PURE__ */ new Map();
    for (const a of accounts) if (a.platform_account_id) byChannel.set(a.platform_account_id, [...byChannel.get(a.platform_account_id) ?? [], a]);
    for (const [channelId, accs] of byChannel) {
      try {
        const oldest = accs.map((a) => a.uploads_scanned_at ?? null).sort()[0] ?? null;
        const plan = uploadsToRead(accs.some((a) => !a.uploads_scanned_at) ? null : oldest, Math.max(...accs.map((a) => a.post_limit ?? 20)));
        const read = await readYouTubeChannel(yt, channelId, plan.count);
        report.channels++;
        report.youtubeUnits += read.units;
        await status(accs.map((a) => a.id), read.stats ? null : "YouTube has no channel with this ID");
        report.posts += await storeYouTubeChannel(db, accs, read, plan.full);
      } catch (e) {
        report.errors.push(`${channelId}: ${e.message}`);
        await status(accs.map((a) => a.id), e.message);
      }
    }
    const libs = await db.select("libraries", "youtube_import_playlist_id=not.is.null&select=id,owner_id,youtube_import_playlist_id");
    for (const l of libs) {
      try {
        const ids = parsePlaylistVideoIds(await yt("playlistItems", { part: "contentDetails", playlistId: l.youtube_import_playlist_id, maxResults: "50" }));
        const have = ids.length ? await db.select("videos", `library_id=eq.${l.id}&platform=eq.youtube&platform_id=in.(${ids.join(",")})&select=platform_id`) : [];
        const fresh = ids.filter((id) => !have.some((h) => h.platform_id === id));
        const details = fresh.length ? parseYouTubeVideos(await yt("videos", { ...YT_VIDEO_PARTS, id: fresh.join(",") })) : [];
        for (const v of details) {
          const format = formatFromSignals(v).format;
          const saved = await db.rpc("save_link_core", { uid: l.owner_id, p: {
            library_id: l.id,
            platform: "youtube",
            platform_id: v.id,
            format,
            saved_via: "import",
            inbox: true,
            url: youtubeUrl(v.id, format)
          } });
          if (saved?.status !== "saved") continue;
          await db.update("videos", `id=eq.${saved.video_id}`, { title: v.title ?? null, caption: v.caption ?? null, published_at: v.published_at ?? null, thumbnail_url: v.thumbnail_url ?? null });
          if (Object.keys(v.stats).length) await db.insert("video_stats", { library_id: l.id, video_id: saved.video_id, ...v.stats, source: "api" });
          report.imported++;
        }
        await db.update("libraries", `id=eq.${l.id}`, { youtube_import_checked_at: now(), youtube_import_error: null });
      } catch (e) {
        const msg = /404/.test(e.message) ? "Playlist not found; it must be public or unlisted" : e.message;
        report.errors.push(`playlist ${l.youtube_import_playlist_id}: ${msg}`);
        await db.update("libraries", `id=eq.${l.id}`, { youtube_import_checked_at: now(), youtube_import_error: msg.slice(0, 300) }).catch(() => void 0);
      }
    }
  }
  const igUser = Deno.env.get("IG_USER_ID");
  const igToken = Deno.env.get("IG_ACCESS_TOKEN");
  if (igUser && igToken) {
    const igBase = Deno.env.get("IG_GRAPH_BASE") ?? "https://graph.facebook.com/v27.0";
    const igAccounts = await db.select("accounts", "tracked=eq.true&platform=eq.instagram&select=id,library_id,handle,post_limit");
    const byName = /* @__PURE__ */ new Map();
    for (const a of igAccounts) byName.set(a.handle.toLowerCase(), [...byName.get(a.handle.toLowerCase()) ?? [], a]);
    for (const [name, accs] of byName) {
      const ids = accs.map((a) => a.id);
      const url = igDiscoveryUrl(igBase, igUser, name, Math.max(...accs.map((a) => a.post_limit ?? 20)), IG_MEDIA_FIELDS);
      if (!url) {
        await status(ids, "Not an Instagram username");
        continue;
      }
      try {
        const res = await fetch(`${url}&access_token=${encodeURIComponent(igToken)}`, { signal: AbortSignal.timeout(15e3) });
        const body = await res.json().catch(() => ({}));
        const p = res.ok ? parseIgDiscovery(body) : null;
        if (!p) {
          const msg = igErrorMessage(body, res.status);
          await status(ids, msg);
          report.errors.push(`@${name}: ${msg}`);
          if (/token/.test(msg)) break;
          continue;
        }
        report.instagram++;
        await status(ids, null);
        report.posts += await storeInstagram(db, accs, p, parseIgCounts(body));
      } catch (e) {
        report.errors.push(`@${name}: ${e.message}`);
        await status(ids, e.message);
      }
    }
  }
  if (ytKey) {
    try {
      const unsure = await db.select("videos", formatRecheckQuery(50));
      const ids = [...new Set(unsure.map((v) => v.platform_id).filter((id) => /^[A-Za-z0-9_-]{11}$/.test(id)))];
      const found = ids.length ? parseYouTubeVideos(await yt("videos", { part: "contentDetails,player", maxHeight: YT_VIDEO_PARTS.maxHeight, id: ids.join(",") })) : [];
      const byId = new Map(found.map((f) => [f.id, f]));
      for (const v of unsure) {
        const info = byId.get(v.platform_id);
        const fix = info ? formatCorrection(v, info) : null;
        if (info) await db.update("videos", `id=eq.${v.id}`, { ...fix ?? {}, format_checked_at: now() }).catch(() => void 0);
        if (fix) report.formatsFixed++;
      }
    } catch (e) {
      report.errors.push(`format check: ${e.message}`);
    }
  }
  if (ytKey) {
    try {
      report.refreshed = await refreshOldYouTubeCounts(db, yt, 500);
    } catch (e) {
      report.errors.push(`YouTube refresh: ${e.message}`);
    }
  }
  report.expired = await db.rpc("expire_old_youtube_stats", {}).catch(() => null);
  const missing = await db.select("videos", missingDetailsQuery(Date.now(), 25)).catch(() => []);
  const todo = missing.filter((v) => v.platform !== "youtube" || ytKey);
  for (let i = 0; i < todo.length && Date.now() - started < 6e4; i += 5) {
    await Promise.all(todo.slice(i, i + 5).map(async (v) => {
      const r = await enrichVideo(db, v);
      await db.update("videos", `id=eq.${v.id}`, { enrich_attempts: (v.enrich_attempts ?? 0) + 1, enrich_tried_at: now() }).catch(() => void 0);
      if (r.filled.includes("title")) report.detailsFilled++;
      else if (r.note) report.errors.push(`details for ${v.platform} ${v.platform_id}: ${r.note}`);
    }));
  }
  const bot = Deno.env.get("TELEGRAM_BOT_TOKEN");
  if (bot) {
    const pending = await db.select(
      "alerts",
      "notified_at=is.null&select=id,ratio,library_id,libraries(name),videos(title,url,accounts(display_name,handle))&order=created_at.asc&limit=50"
    );
    for (const al of pending) {
      const members = await db.select("library_members", `library_id=eq.${al.library_id}&select=profiles(telegram_chat_id)`);
      const text = alertMessage({
        library: al.libraries?.name ?? "Library",
        account: al.videos?.accounts?.display_name ?? al.videos?.accounts?.handle ?? null,
        title: al.videos?.title ?? null,
        ratio: Number(al.ratio),
        url: al.videos?.url ?? ""
      });
      for (const m of members) {
        const chat = m.profiles?.telegram_chat_id;
        if (!chat || !/^-?\d{3,20}$/.test(chat)) continue;
        const r = await fetch(`${Deno.env.get("TELEGRAM_API_BASE") ?? "https://api.telegram.org"}/bot${bot}/sendMessage`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ chat_id: chat, text, disable_web_page_preview: true })
        }).catch(() => null);
        if (r?.ok) report.alertsSent++;
      }
      await db.update("alerts", `id=eq.${al.id}`, { notified_at: (/* @__PURE__ */ new Date()).toISOString() });
    }
  }
  const toPush = await db.select(
    "alerts",
    "pushed_at=is.null&select=id,ratio,library_id,videos(title,url,accounts(display_name,handle))&order=created_at.asc&limit=50"
  );
  for (const al of toPush) {
    const members = await db.select("library_members", `library_id=eq.${al.library_id}&select=user_id`);
    const who = al.videos?.accounts?.display_name ?? al.videos?.accounts?.handle ?? "A tracked account";
    report.pushesSent += await pushToUsers(db, members.map((m) => m.user_id), {
      title: `${Number(al.ratio)}x usual views`,
      body: `${who}: ${al.videos?.title ?? al.videos?.url ?? "a new post"}`.slice(0, 180),
      url: appLink("#/alerts"),
      tag: `alert-${al.id}`
    }).catch(() => 0);
    await db.update("alerts", `id=eq.${al.id}`, { pushed_at: (/* @__PURE__ */ new Date()).toISOString() });
  }
  return json(report);
});
