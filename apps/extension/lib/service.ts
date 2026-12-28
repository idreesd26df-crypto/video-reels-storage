import { cleanProductUrl, cutText, DEFAULT_AI_SETTINGS, SavePayloadSchema, TimeoutError, withTimeout, type AiSettings, type Breakdown, type ProfileSnapshot, type SavePayload } from '@vl/core';
import { extractVideoLinks, isShortLink, parseAccountLink, parseVideoLink } from '../../../supabase/functions/_shared/links';
import { cleanQuery, likePattern, searchFilter, SEARCH_LIMIT, toHit, type SearchHit } from './search';
import { mergeNotes, tagName, type QuickPatch } from './quick-tag';
import { isBadgeMode, type BadgeMode } from './badge';
import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchBuiltInConfig, isBuiltInProject } from '@vl/core';
import type { LibrarySource } from './built-in';
import { loadConfig, saveConfig, validateConfig, type Config } from './config';
import { claimUnowned, counts, enqueue, flush, ownedBy, PermanentError, type QueueDB } from './queue';
import { ACCOUNT_KEY, LAST_ACCOUNT_KEY, memberFrom, sessionStorageKey, storedMember, type LastAccount, type Member } from './account';
import { friendlyError, SIGNED_OUT, UNREACHABLE } from './errors';
import { memoryKV, type KV } from './storage';
import { pictureUrl, smallCover, type CoverSource } from './cover';
import { cleanProfile } from './feed-hook';
import type { AccountStatus, AlertItem, CreatorInfo, CreatorItemIn, CreatorSendOutcome, CreatorSendRequest, Folder, KnownVideo, Library, LinkOutcome, Msg, Prefs, ProductOutcome, ProductSaveRequest, ProductsOutcome, ProductsSaveRequest, RecentItem, SaveOutcome, SaveRequest, State, Tag, TrackOutcome } from './messages';

const AI_KEY = 'vl-ai';
const SNAP_KEY = 'vl-snapshots';
const SNAP_EVERY_MS = 3600 * 1000;
const CONFIG_KEY = 'vl-config';
const PREFS_KEY = 'vl-prefs';
const EXTRAS_FRESH_MS = 2 * 60_000;
/** A library picked in the extension's own menu: kept for this browser session (chrome.storage.session). */
const PICKED_KEY = 'vl-picked-library';
/** Saved videos whose details (title, channel, views) the server hasn't confirmed filling yet. */
const ENRICH_KEY = 'vl-enrich';
const ENRICH_TRIES = 3;
const ENRICH_MAX_AGE_MS = 3600_000;
/** How long the account's current library is trusted before asking again (a popup open always asks). */
const ACCOUNT_FRESH_MS = 15_000;
/** Longest a save waits to hear the account's current library before using the last one known. */
const ACCOUNT_WAIT_MS = 1500;
export { UNREACHABLE } from './errors';
/** Alert ids a notification was shown for (the background's list); another account starts it again. */
export const NOTIFIED_KEY = 'vl-notified';
/** How often the account's display name is read again from its profile. */
const NAME_FRESH_MS = 10 * 60_000;

/** Time limits for every wait in a save, so the Save button never spins forever. */
/** 0.9.0: most loaded videos one Sort panel send carries (the database takes 300 per call). */
export const CREATOR_SEND_MAX = 300;
const COUNT_RE = /^\d{1,15}$/;
/** A count from a page script as a plain number, or null (never 0 for unknown). */
const countIn = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 1e15 ? Math.round(v) : typeof v === 'string' && COUNT_RE.test(v) ? Number(v) : null);
/** Is this error the library saying the 0.9.0 database update isn't in yet? */
const needsUpdate = (e: { code?: string; message?: string } | null | undefined) => !!e && (e.code === 'PGRST202' || e.code === 'PGRST204' || e.code === '42703' || e.code === '42883' || /could not find the (function|column)|does not exist/i.test(e.message ?? ''));
const NEEDS_090 = 'Your library needs the 0.9.0 database update before creator stats can be kept (ask the library owner).';
const YT_MAX_AGE_MS = 30 * 86400_000;

/** The videos a page sends, checked: ids in the platform's form, counts as numbers or null, nothing else kept. */
export function cleanCreatorItems(platform: 'tiktok' | 'instagram', items: unknown, max = CREATOR_SEND_MAX): CreatorItemIn[] {
  if (!Array.isArray(items)) return [];
  const idRe = platform === 'tiktok' ? /^\d{8,25}$/ : /^[A-Za-z0-9_-]{5,40}$/;
  const seen = new Set<string>(); const out: CreatorItemIn[] = [];
  for (const raw of items) {
    const i = (raw ?? {}) as Record<string, unknown>;
    const id = typeof i.platform_id === 'string' ? i.platform_id : '';
    if (!idRe.test(id) || seen.has(id)) continue;
    seen.add(id);
    const cap = typeof i.caption === 'string' ? i.caption.replace(/\s+/g, ' ').trim().slice(0, 2000) : '';
    const pub = typeof i.published_at === 'string' && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(i.published_at) ? i.published_at : undefined;
    const th = typeof i.thumbnail_url === 'string' && /^https:\/\/[^\s"'<>]{1,2040}$/.test(i.thumbnail_url) ? i.thumbnail_url : undefined;
    out.push({ platform_id: id, ...(cap ? { caption: cap } : {}), ...(pub ? { published_at: pub } : {}), ...(th ? { thumbnail_url: th } : {}),
      views: countIn(i.views), likes: countIn(i.likes), comments: countIn(i.comments), shares: countIn(i.shares), saves: countIn(i.saves) });
    if (out.length >= max) break;
  }
  return out;
}

export const TIMEOUTS = { session: 4000, libraries: 4000, save: 12000, lookup: 4000, transcript: 8000, recent: 5000 };
/** Most links one paste saves (the same limit as the web app's paste box). */
export const MAX_PASTE = 50;
/** Saves shown under "Recent" in the popup. */
export const RECENT_COUNT = 8;
const LIBS_FRESH_MS = 2 * 60_000;
const LOOKUP_FRESH_MS = 10 * 60_000;
/** Plain words for the waits that ran out. */
const SLOW = 'The library took too long to answer';

export type ClientFactory = (config: Config, kv: KV) => SupabaseClient;

/** Opens the Google sign-in window and returns the address it finished on (chrome.identity in the real extension). */
export interface OAuthWindow { redirectUrl(): string; open(url: string): Promise<string> }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A cover already kept with the library (not a site's own link, which stops working). */
const OWN_COVER = '/storage/v1/object/public/covers/';

/** Background logic, kept free of chrome.* so it can be tested with a fake client. */
export class Service {
  private client: SupabaseClient | null = null;
  private flushing: Promise<import('./queue').FlushResult> | null = null;
  private connecting: Promise<Config | null> | null = null;
  private libsCache: { at: number; list: Library[] } | null = null;
  private known = new Map<string, { at: number; value: KnownVideo | null }>();
  private extrasCache = new Map<string, { at: number; value: { folders: Folder[]; tags: Tag[] } }>();
  constructor(private kv: KV, private db: QueueDB, private makeClient: ClientFactory, private uuid = () => crypto.randomUUID(),
    private oauth?: OAuthWindow, private fetcher: typeof fetch = (...a) => fetch(...a),
    private source: LibrarySource | null = null, private session: KV = memoryKV()) {}
  private account: { at: number; id: string | null } | null = null;
  private enrichLock: Promise<unknown> = Promise.resolve();
  private signingOut = false;
  private nameAt = 0;
  private enriching = new Set<string>();

  private async sb(): Promise<SupabaseClient> {
    if (this.client) return this.client;
    const config = await this.connection();
    if (!config) throw new Error(UNREACHABLE);
    if (!this.client) {
      this.client = this.makeClient(config, this.kv);
      this.watchAuth(this.client);
    }
    return this.client;
  }

  /**
   * A login that can no longer be renewed (signed out everywhere, password changed, or the account removed) ends with
   * SIGNED_OUT from supabase-js: the cached libraries, "Saved" labels and picked library of that account go too.
   * The callback must not call supabase-js itself (it runs inside its lock), so it only touches this extension's storage.
   */
  private watchAuth(client: SupabaseClient) {
    try {
      (client.auth as { onAuthStateChange?: SupabaseClient['auth']['onAuthStateChange'] }).onAuthStateChange?.((event) => {
        if (event === 'SIGNED_OUT') void this.noteSignedOut().catch(() => undefined);
      });
    } catch { /* a test client without events */ }
  }

  private async noteSignedOut() {
    const before = await this.cachedMember();
    if (!before) return;
    await this.resetAccountData();
    await this.kv.remove(ACCOUNT_KEY);
    // An explicit sign-out writes its own reason; anything else means the login ran out
    if (!this.signingOut && !(await this.kv.get(LAST_ACCOUNT_KEY))) await this.kv.set(LAST_ACCOUNT_KEY, JSON.stringify({ email: before.email, reason: 'expired' } satisfies LastAccount));
  }

  /**
   * The connection in use. A build-time one (dev and test builds) is used directly. Otherwise the saved built-in one;
   * anything saved for another project by an older version is dropped, and the built-in one is fetched instead.
   */
  private async connection(): Promise<Config | null> {
    const saved = await loadConfig(this.kv);
    const build = this.source?.build;
    if (build) {
      if (saved?.supabaseUrl === build.supabaseUrl && saved.anonKey === build.anonKey) return saved;
      const keep = saved?.supabaseUrl === build.supabaseUrl ? saved : null;
      await saveConfig(this.kv, { ...keep, supabaseUrl: build.supabaseUrl, anonKey: build.anonKey, webAppUrl: keep?.webAppUrl ?? this.source?.webAppUrl });
      this.client = null;
      return loadConfig(this.kv);
    }
    const builtIn = this.source?.builtIn ?? null;
    if (saved && (!builtIn || isBuiltInProject(saved, builtIn))) return saved;
    if (saved) { await this.kv.remove(CONFIG_KEY); this.client = null; }
    this.connecting ??= this.autoConnect().finally(() => { this.connecting = null; });
    return this.connecting;
  }

  /**
   * First run with no saved connection: fetch the built-in library's public key from the config worker,
   * check it names exactly the built-in project, and save it so later starts need no network.
   */
  async autoConnect(): Promise<Config | null> {
    const builtIn = this.source?.builtIn;
    if (!builtIn) return null;
    const c = await fetchBuiltInConfig(builtIn, this.fetcher);
    if (!c) return null;
    const config: Config = { ...c, webAppUrl: this.source?.webAppUrl };
    if (validateConfig(config)) return null;
    await saveConfig(this.kv, config);
    this.client = null;
    return loadConfig(this.kv);
  }

  /** configured: false means the library couldn't be reached (offline, or the config server didn't answer). */
  async state(): Promise<State> {
    const config = await this.connection();
    if (!config) return { configured: false, signedIn: false, queue: await counts(this.db, null) };
    const m = await this.noteMember(await this.member());
    const [queue, after, last] = await Promise.all([counts(this.db, m?.id ?? null), loadConfig(this.kv), m ? Promise.resolve(null) : this.lastAccount()]);
    return {
      configured: true, signedIn: !!m, email: m?.email ?? undefined, userId: m?.id, displayName: m?.name ?? undefined, provider: m?.provider,
      defaultLibraryId: after?.defaultLibraryId, webAppUrl: config.webAppUrl, queue, lastAccount: last,
    };
  }

  /**
   * The signed-in member, from the login kept in this browser (no network, 4 s at most). When supabase-js can't answer
   * in time (offline with a login that needs renewing tries the network for up to 30 s), the stored login is read
   * directly, so saves made offline still know whose they are. Null when nobody is signed in.
   */
  async member(): Promise<Member | null> {
    const config = await this.connection();
    if (!config) return null;
    const sb = await this.sb();
    let m: Member | null = null;
    try {
      const { data } = await withTimeout(sb.auth.getSession(), TIMEOUTS.session);
      if (data.session) {
        m = memberFrom(data.session.user);
        // Older stored logins may lack the user object: ask the server once
        if (!m) m = memberFrom((await withTimeout(sb.auth.getUser(), TIMEOUTS.session).catch(() => ({ data: { user: null } }))).data.user);
      }
    } catch { /* too slow: the stored login below */ }
    return m ?? storedMember(this.kv, config.supabaseUrl);
  }

  private async cachedMember(): Promise<Member | null> {
    try { return memberFrom(JSON.parse((await this.kv.get(ACCOUNT_KEY)) ?? 'null')); } catch { return null; }
  }

  private async lastAccount(): Promise<LastAccount | null> {
    try {
      const j = JSON.parse((await this.kv.get(LAST_ACCOUNT_KEY)) ?? 'null') as LastAccount | null;
      return j && ['signed-out', 'switching', 'expired'].includes(j.reason) ? { email: typeof j.email === 'string' ? j.email : null, reason: j.reason } : null;
    } catch { return null; }
  }

  /**
   * Remembers who is signed in. When it's someone else than before (or nobody), everything cached for the previous
   * account is dropped first: libraries, "already saved" answers, folders and tags, the picked library, alert
   * notifications. The first run after an update adopts what is there (it belongs to whoever is signed in).
   * Answers the member with their display name (from their profile, read again every 10 minutes).
   */
  private async noteMember(m: Member | null): Promise<Member | null> {
    const before = await this.cachedMember();
    if (before && before.id !== m?.id) await this.resetAccountData();
    if (!m) {
      if (before) {
        await this.kv.remove(ACCOUNT_KEY);
        if (!(await this.kv.get(LAST_ACCOUNT_KEY))) await this.kv.set(LAST_ACCOUNT_KEY, JSON.stringify({ email: before.email, reason: 'expired' } satisfies LastAccount));
      }
      return null;
    }
    const next: Member = { ...m, name: (before?.id === m.id ? before.name : null) ?? m.name };
    if (JSON.stringify(next) !== JSON.stringify(before)) await this.kv.set(ACCOUNT_KEY, JSON.stringify(next));
    if (await this.kv.get(LAST_ACCOUNT_KEY)) await this.kv.remove(LAST_ACCOUNT_KEY);
    if (Date.now() - this.nameAt > NAME_FRESH_MS || before?.id !== m.id) void this.refreshName(m.id);
    return next;
  }

  /** The name the member chose in the web app (profiles.display_name), shown in the account menu. */
  private async refreshName(id: string) {
    this.nameAt = Date.now();
    try {
      const sb = await this.sb();
      const { data, error } = await withTimeout(sb.from('profiles').select('display_name').eq('id', id).maybeSingle(), TIMEOUTS.lookup);
      const name = (data as { display_name?: string | null } | null)?.display_name?.trim();
      if (error || !name) return;
      const cur = await this.cachedMember();
      if (cur?.id === id && cur.name !== name) await this.kv.set(ACCOUNT_KEY, JSON.stringify({ ...cur, name: name.slice(0, 80) }));
    } catch { this.nameAt = 0; }
  }

  /** Drops everything this browser keeps for one account (the outbox keeps its saves, each marked with its owner). */
  private async resetAccountData() {
    this.libsCache = null; this.known.clear(); this.extrasCache.clear(); this.account = null; this.nameAt = 0;
    await this.session.remove(PICKED_KEY).catch(() => undefined);
    const config = await loadConfig(this.kv);
    if (config?.defaultLibraryId) { const { defaultLibraryId: _drop, ...rest } = config; await saveConfig(this.kv, rest); }
    await Promise.all([ENRICH_KEY, SNAP_KEY, NOTIFIED_KEY].map((k) => this.kv.remove(k)));
  }

  async signIn(email: string, password: string) {
    const { error } = await (await this.sb()).auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw new Error(friendlyError(error.message));
    await this.noteMember(await this.member());
  }

  async signUp(email: string, password: string, displayName: string) {
    const { data, error } = await (await this.sb()).auth.signUp({
      email: email.trim(), password, options: { data: { display_name: displayName.trim() } },
    });
    if (error) throw new Error(friendlyError(error.message));
    if (data.session) await this.noteMember(await this.member());
    return { needsConfirmation: !data.session };
  }

  /**
   * Signs this browser out (scope local: the web app and phones stay signed in; it used to sign out every device, and
   * offline it did nothing at all). The stored login goes even when the library can't be reached. Saves still waiting
   * in the outbox stay, marked as this account's, and are sent only when it signs in again. `switching` only changes
   * what the sign-in screen says next.
   */
  async signOut(switching = false): Promise<void> {
    const config = await this.connection();
    const m = await this.member();
    if (m) await claimUnowned(this.db, m);
    this.signingOut = true;
    try {
      const sb = await this.sb();
      await withTimeout(sb.auth.signOut({ scope: 'local' }), TIMEOUTS.session).catch(() => undefined);
      const key = config ? sessionStorageKey(config.supabaseUrl) : null;
      if (key && (await this.kv.get(key)) !== null) await this.kv.remove(key);
    } finally { this.signingOut = false; }
    await this.resetAccountData();
    await this.kv.remove(ACCOUNT_KEY);
    await this.kv.set(LAST_ACCOUNT_KEY, JSON.stringify({ email: m?.email ?? null, reason: switching ? 'switching' : 'signed-out' } satisfies LastAccount));
  }

  /** Deletes saves that wait for another account to sign in (a shared computer). Answers how many went. */
  async discardHeld(): Promise<number> {
    const m = await this.member();
    const ids = (await this.db.queue.toArray()).filter((i) => !ownedBy(i, m?.id ?? '')).map((i) => i.client_id);
    await this.db.queue.bulkDelete(ids);
    return ids.length;
  }

  /**
   * False only when this Supabase project says Google sign-in is off. When the settings can't be read (offline, slow),
   * "Continue with Google" still shows (0.8.4): hiding it left people who made their account with Google signing in
   * with an email and password instead, into another account.
   */
  async googleAvailable(): Promise<boolean> {
    const config = await loadConfig(this.kv);
    if (!config) return false;
    try {
      const r = await this.fetcher(`${config.supabaseUrl}/auth/v1/settings`, { headers: { apikey: config.anonKey } });
      if (!r.ok) return true;
      const j = (await r.json()) as { external?: { google?: boolean } };
      return j.external?.google !== false;
    } catch { return true; }
  }

  async signInWithGoogle(): Promise<void> {
    if (!this.oauth) throw new Error('Google sign-in is not available here');
    const sb = await this.sb();
    const redirectTo = this.oauth.redirectUrl();
    // select_account: Google always shows its account list, so "Switch account" can pick another Google account
    // (chrome.identity keeps Google's own sign-in, which otherwise signs the last account straight back in)
    const { data, error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo, skipBrowserRedirect: true, queryParams: { prompt: 'select_account' } } });
    if (error || !data?.url) throw new Error(error?.message ?? 'Could not start Google sign-in');
    const config = await loadConfig(this.kv);
    if (!config || !data.url.startsWith(`${config.supabaseUrl}/auth/v1/authorize`)) throw new Error('Unexpected sign-in address');
    let finished: string;
    try { finished = await this.oauth.open(data.url); } catch (e) { throw new Error(/cancel|closed|did not approve/i.test(String(e)) ? 'Google sign-in was cancelled' : `Google sign-in failed: ${(e as Error).message}`); }
    if (!finished.startsWith(redirectTo)) throw new Error('Google sign-in came back to an unexpected address');
    const back = new URL(finished);
    const params = new URLSearchParams(back.hash.slice(1));
    back.searchParams.forEach((v, k) => params.set(k, v));
    const problem = params.get('error_description') ?? params.get('error');
    if (problem) throw new Error(`Google sign-in failed: ${problem.replace(/\+/g, ' ').slice(0, 200)}`);
    const code = params.get('code');
    if (!code) throw new Error('Google sign-in did not return a code');
    const ex = await sb.auth.exchangeCodeForSession(code);
    if (ex.error) throw new Error(friendlyError(ex.error.message));
    await this.noteMember(await this.member());
  }

  /** The signed-in member's id from the stored session (no network call), with a time limit. */
  private async userId(): Promise<string> {
    const sb = await this.sb();
    const { data } = await withTimeout(sb.auth.getSession(), TIMEOUTS.session, 'Checking your sign-in took too long');
    const id = data.session?.user?.id;
    if (!id) {
      // Older sessions may lack the user object; ask the server once
      const { data: u } = await withTimeout(sb.auth.getUser(), TIMEOUTS.session, 'Checking your sign-in took too long');
      if (!u.user) throw new Error('Sign in first');
      return u.user.id;
    }
    return id;
  }

  async libraries(): Promise<Library[]> {
    const sb = await this.sb();
    const uid = await this.userId();
    const { data, error } = await withTimeout(sb.from('library_members').select('role, libraries(id, name)').eq('user_id', uid), TIMEOUTS.libraries, SLOW);
    if (error) throw new Error(error.message);
    const list = (data ?? []).flatMap((r: any) => (r.libraries ? [{ id: r.libraries.id, name: r.libraries.name, role: r.role }] : []))
      .sort((a: Library, b: Library) => a.name.localeCompare(b.name));
    this.libsCache = { at: Date.now(), list };
    return list;
  }

  /** Libraries for a save: the list from the last 2 minutes, else a quick fetch; null if it can't be had in time (the server still checks). */
  private async librariesForSave(): Promise<Library[] | null> {
    if (this.libsCache && Date.now() - this.libsCache.at < LIBS_FRESH_MS) return this.libsCache.list;
    return this.libraries().catch(() => this.libsCache?.list ?? null);
  }

  async createLibrary(name: string): Promise<Library> {
    const sb = await this.sb();
    const owner = await this.userId();
    const id = this.uuid();
    const { error } = await withTimeout(sb.from('libraries').insert({ id, name: name.trim(), owner_id: owner }), TIMEOUTS.save, SLOW);
    if (error) throw new Error(error.message);
    this.libsCache = null;
    await this.pickLibrary(id);
    return { id, name: name.trim(), role: 'owner' };
  }

  /** Remembers the library saves go to when none is named (the page button, the shortcut, the right-click menu). */
  async setDefaultLibrary(library_id: string) {
    const config = await loadConfig(this.kv);
    if (config && config.defaultLibraryId !== library_id) await saveConfig(this.kv, { ...config, defaultLibraryId: library_id });
  }

  /** A library picked in the extension's own menu: it wins over the account's current library until the browser closes. */
  async pickLibrary(library_id: string) {
    await this.session.set(PICKED_KEY, library_id);
    await this.setDefaultLibrary(library_id);
  }

  /** The library picked in the web app (profiles.default_library_id), asked at most every 15 seconds unless `fresh`. */
  private async accountLibrary(fresh: boolean): Promise<string | null | undefined> {
    if (!fresh && this.account && Date.now() - this.account.at < ACCOUNT_FRESH_MS) return this.account.id;
    try {
      const sb = await this.sb();
      const uid = await this.userId();
      const { data, error } = await withTimeout(sb.from('profiles').select('default_library_id').eq('id', uid).maybeSingle(), ACCOUNT_WAIT_MS);
      if (error) return this.account?.id;
      const id = ((data as { default_library_id?: string | null } | null)?.default_library_id) ?? null;
      this.account = { at: Date.now(), id };
      return id;
    } catch { return this.account?.id; } // offline: the last answer, if any
  }

  /**
   * The one current library, shared with the web app and the phone: a library picked in the extension during this
   * browser session, else the one picked in the web app (the account's), else the last one used here, else the first
   * one the member can save to. Remembered as the extension's default for the page button and offline saves.
   */
  async currentLibrary(fresh = false): Promise<{ libraryId: string | null; source: 'picked' | 'account' | 'saved' | 'first' }> {
    const [libs, config, picked] = await Promise.all([this.librariesForSave(), loadConfig(this.kv), this.session.get(PICKED_KEY).catch(() => null)]);
    // A library picked or used here is kept while the member is still in it (a view-only one then says so on Save);
    // the account's library is followed only when it can be saved to
    const member = (id: string | null | undefined): id is string => !!id && (!libs || libs.some((l) => l.id === id));
    const writable = (id: string | null | undefined): id is string => !!id && !!libs?.some((l) => l.id === id && l.role !== 'viewer');
    let out: { libraryId: string | null; source: 'picked' | 'account' | 'saved' | 'first' };
    if (member(picked)) out = { libraryId: picked, source: 'picked' };
    else {
      const account = await this.accountLibrary(fresh);
      if (writable(account)) out = { libraryId: account, source: 'account' };
      else if (member(config?.defaultLibraryId)) out = { libraryId: config!.defaultLibraryId!, source: 'saved' };
      else out = { libraryId: libs?.find((l) => l.role !== 'viewer')?.id ?? null, source: 'first' };
    }
    if (out.libraryId) await this.setDefaultLibrary(out.libraryId);
    return out;
  }

  /** Folders and tags of a library, kept for 2 minutes so the page's tag panel opens at once. `fresh` skips the copy. */
  async libraryExtras(library_id: string, fresh = false): Promise<{ folders: Folder[]; tags: Tag[] }> {
    const hit = this.extrasCache.get(library_id);
    if (!fresh && hit && Date.now() - hit.at < EXTRAS_FRESH_MS) return hit.value;
    const value = await this.loadExtras(library_id);
    this.extrasCache.set(library_id, { at: Date.now(), value });
    return value;
  }

  private async loadExtras(library_id: string): Promise<{ folders: Folder[]; tags: Tag[] }> {
    const sb = await this.sb();
    const [f, t] = await Promise.all([
      sb.from('folders').select('id, name, parent_id').eq('library_id', library_id).order('name'),
      sb.from('tags').select('id, kind, name').eq('library_id', library_id).order('name'),
    ]);
    if (f.error) throw new Error(f.error.message);
    if (t.error) throw new Error(t.error.message);
    return { folders: (f.data ?? []) as Folder[], tags: (t.data ?? []) as Tag[] };
  }

  /**
   * Validates, queues, then sends at once with a time limit. Answers as soon as the server has the row:
   * captions and extra details follow separately (saveTranscript, and the server's enrich-video).
   * A save is never lost: if it can't go now it stays queued and is retried every minute.
   */
  async save(req: SaveRequest): Promise<SaveOutcome> {
    const target = await this.saveTarget(req.library_id);
    if ('error' in target) return { ok: false, error: target.error };
    const payload = this.payloadFor(req, target.library_id);
    if ('error' in payload) return { ok: false, error: payload.error };
    // Shown in the Library already (the page button looked it up): the answer says "Already in", not "Saved to"
    const before = this.known.get(`${target.library_id}:${payload.platform}:${payload.platform_id}`)?.value ?? null;
    await enqueue(this.db, payload, target.member);
    const r = await this.sendNow();
    const outcome = await this.outcomeOf(payload, target, r, before?.videoId);
    if (outcome.ok && outcome.status === 'saved' && req.transcript?.trim()) void this.saveTranscript(outcome.videoId, req.transcript);
    return outcome;
  }

  /** The library a save goes to, checked against the member's libraries when they can be had in time (the server still checks). */
  private async saveTarget(wanted?: string): Promise<{ library_id: string; lib: Library | undefined; member: Member } | { error: string }> {
    // Signed out: say so at once (a save used to go into the outbox and be refused, or wait for the next account)
    const member = await this.member();
    if (!member) return { error: SIGNED_OUT };
    const library_id = wanted ?? (await this.currentLibrary()).libraryId;
    if (!library_id) return { error: 'Pick a library in the extension first' };
    const libs = await this.librariesForSave();
    const lib = libs?.find((l) => l.id === library_id);
    if (libs && !lib) return { error: 'That library is no longer yours to save into' };
    if (lib && lib.role === 'viewer') return { error: 'You can view this library but not save to it' };
    return { library_id, lib, member };
  }

  private payloadFor(req: SaveRequest, library_id: string): SavePayload | { error: string } {
    const parsed = SavePayloadSchema.safeParse({
      ...req.read, client_id: this.uuid(), library_id,
      folder_id: req.folder_id || undefined, notes: req.notes?.trim() || undefined,
      tags: req.tags?.length ? req.tags : undefined,
    });
    return parsed.success ? parsed.data : { error: `Couldn't read this video: ${parsed.error.issues[0]?.message ?? 'invalid'}` };
  }

  private sendNow() {
    return this.flush().catch((e: unknown) => ({ sent: [] as { client_id: string; video_id: string }[], failed: 0, waiting: 1, error: e instanceof Error ? e.message : String(e) }));
  }

  /** What became of one queued save after a send: saved, refused by the server, or still waiting (sent later). */
  private async outcomeOf(payload: SavePayload, target: { library_id: string; lib: Library | undefined }, r: Awaited<ReturnType<Service['sendNow']>>, knownId?: string): Promise<SaveOutcome> {
    const sent = r.sent.find((s) => s.client_id === payload.client_id);
    const libraryName = target.lib?.name ?? 'your library';
    if (sent) {
      this.known.set(`${target.library_id}:${payload.platform}:${payload.platform_id}`, { at: Date.now(), value: { videoId: sent.video_id, libraryId: target.library_id, libraryName, savedBy: null, savedAt: new Date().toISOString(), mine: true, title: payload.title ?? null } });
      return { ok: true, status: 'saved', libraryName, videoId: sent.video_id, libraryId: target.library_id, canEdit: target.lib?.role !== 'viewer', ...(knownId === sent.video_id ? { existed: true } : {}) };
    }
    const left = await this.db.queue.get(payload.client_id);
    if (left?.status === 'failed') {
      await this.db.queue.delete(payload.client_id);
      return { ok: false, error: `The library refused this save: ${friendlyError(left.last_error ?? 'unknown reason')}` };
    }
    return { ok: true, status: 'queued', libraryName, reason: left?.last_error ?? ('error' in r ? r.error : undefined) };
  }

  /**
   * Saves pasted links (several at once): video page links all go into the outbox and are sent in one go;
   * share links (vm.tiktok.com, instagram.com/share) go through quick-save, which opens them on the server.
   */
  async saveUrls(text: string | string[], library_id?: string): Promise<LinkOutcome[]> {
    const { links } = extractVideoLinks(Array.isArray(text) ? text.join('\n') : text, MAX_PASTE);
    if (!links.length) return [];
    const target = await this.saveTarget(library_id);
    if ('error' in target) return links.map((url) => ({ url, outcome: { ok: false, error: target.error } }));
    const direct: { url: string; payload: SavePayload }[] = [];
    const out = new Map<string, SaveOutcome>();
    for (const url of links) {
      const v = parseVideoLink(url);
      if (!v) continue; // a share link: below
      const payload = this.payloadFor({ read: { platform: v.platform, platform_id: v.platform_id, format: v.format, url: v.url, unread_fields: ['title', 'caption', 'stats'] } }, target.library_id);
      if ('error' in payload) out.set(url, { ok: false, error: payload.error });
      else direct.push({ url, payload });
    }
    if (direct.length) {
      const now = Date.now(); // kept in paste order (the outbox sends oldest first)
      await this.db.queue.bulkPut(direct.map(({ payload }, i) => ({ client_id: payload.client_id, payload, created_at: now + i, attempts: 0, status: 'pending' as const, owner: target.member.id, owner_email: target.member.email })));
      const r = await this.sendNow();
      for (const d of direct) out.set(d.url, await this.outcomeOf(d.payload, target, r));
    }
    // Share links: a few at a time, each with its own time limit
    const shortLinks = links.filter((u) => !parseVideoLink(u));
    for (let i = 0; i < shortLinks.length; i += 3) {
      const batch = shortLinks.slice(i, i + 3);
      const res = await Promise.all(batch.map((u) => this.saveUrl(u, target.library_id)));
      batch.forEach((u, j) => out.set(u, res[j]!));
    }
    return links.map((url) => ({ url, outcome: out.get(url) ?? { ok: false, error: 'Not a YouTube, TikTok or Instagram video link' } }));
  }

  /**
   * The member's latest saves for the popup: ones still waiting in this browser's outbox first, then the newest from the
   * library (any of their libraries). Never throws: offline, it shows only the outbox.
   */
  async recent(limit = RECENT_COUNT): Promise<RecentItem[]> {
    const me = await this.member();
    if (!me) return []; // another account's saves are never listed
    const queued = (await this.db.queue.orderBy('created_at').reverse().toArray()).filter((q) => ownedBy(q, me.id)).slice(0, limit);
    const items: RecentItem[] = queued.map((q) => ({
      key: q.client_id, platform: q.payload.platform, url: q.payload.url, title: q.payload.title ?? (q.payload.caption ? cutText(q.payload.caption, 120) : undefined) ?? null,
      status: q.status === 'failed' ? 'failed' : 'waiting', detail: q.last_error ? friendlyError(q.last_error) : undefined, at: new Date(q.created_at).toISOString(),
    }));
    if (items.length < limit) {
      try {
        const sb = await this.sb();
        const uid = await this.userId();
        const { data, error } = await withTimeout(sb.from('videos').select('id, platform, url, title, caption, created_at, library_id, libraries(name)')
          .eq('saved_by', uid).order('created_at', { ascending: false }).limit(limit - items.length), TIMEOUTS.recent);
        if (!error) for (const v of (data ?? []) as any[]) items.push({
          key: v.id, videoId: v.id, platform: v.platform, url: v.url, title: v.title ?? (v.caption ? cutText(v.caption, 120) : undefined) ?? null,
          status: 'saved', libraryId: v.library_id ?? undefined, libraryName: v.libraries?.name ?? undefined, at: v.created_at,
        });
      } catch { /* offline or signed out: the outbox alone */ }
    }
    return items.slice(0, limit);
  }

  /** Drops a save the library refused, from this browser's outbox. */
  async dismissQueued(client_id: string): Promise<void> {
    const item = await this.db.queue.get(client_id);
    const me = await this.member();
    if (item?.status === 'failed' && ownedBy(item, me?.id ?? '')) await this.db.queue.delete(client_id);
  }

  /** YouTube captions, sent after the save so they never slow it down. Best effort: without them the AI uses the caption. */
  async saveTranscript(video_id: string, transcript: string): Promise<boolean> {
    if (!transcript.trim()) return false;
    try {
      const sb = await this.sb();
      const { error } = await withTimeout(sb.rpc('save_video_transcript', { v: video_id, t: transcript.slice(0, 100000) }), TIMEOUTS.transcript);
      return !error;
    } catch { return false; }
  }

  /**
   * Keeps a small copy of a saved TikTok or Instagram video's cover in the library's own storage (their links stop
   * working after a few days). Before the 0.9.2 database update the site's link is kept instead. Best effort.
   */
  async saveCover(video_id: string, cover: CoverSource): Promise<boolean> {
    if (!UUID.test(video_id) || !cover) return false;
    try {
      const sb = await this.sb();
      const { data, error } = await withTimeout(sb.from('videos').select('id, library_id, platform, thumbnail_url').eq('id', video_id).maybeSingle(), TIMEOUTS.lookup);
      const v = data as { id: string; library_id: string; platform: string; thumbnail_url: string | null } | null;
      if (error || !v || v.platform === 'youtube' || v.thumbnail_url?.includes(OWN_COVER)) return false;
      const src = { url: pictureUrl(cover.url) ?? pictureUrl(v.thumbnail_url) ?? undefined, frame: cover.frame };
      const url = (await this.keepPicture(`${v.library_id}/${v.id}.jpg`, src)) ?? (v.thumbnail_url ? null : src.url ?? null);
      if (!url) return false;
      return !(await sb.from('videos').update({ thumbnail_url: url }).eq('id', v.id)).error;
    } catch { return false; }
  }

  /** Puts a small copy of a picture in the library's storage; its address, or null when that didn't work. */
  private async keepPicture(path: string, src: CoverSource): Promise<string | null> {
    const blob = await smallCover(src, this.fetcher);
    if (!blob) return null;
    const store = (await this.sb()).storage.from('covers');
    const { error } = await withTimeout(store.upload(path, blob, { contentType: blob.type, upsert: true, cacheControl: '31536000' }), 20000);
    return error ? null : store.getPublicUrl(path).data.publicUrl;
  }

  /** After a creator's page was sent: their details, and covers for the videos saved plus the most viewed ones. */
  private async keepCreatorDetails(library_id: string, platform: string, accountId: string, raw: unknown, items: CreatorItemIn[], saveIds: string[]) {
    try {
      const sb = await this.sb();
      const { avatar_url, link, ...rest } = cleanProfile(raw);
      const patch: Record<string, unknown> = { ...rest, ...(link ? { bio_link: link } : {}) };
      if (avatar_url) { const own = await this.keepPicture(`${library_id}/creator-${accountId}.jpg`, { url: avatar_url }); if (own) patch.avatar_url = `${own}?v=${Math.floor(Date.now() / 86400_000)}`; }
      if (Object.keys(patch).length) await sb.from('accounts').update(patch).eq('id', accountId);
      const byViews = [...items].sort((a, b) => (b.views ?? -1) - (a.views ?? -1)).map((i) => i.platform_id);
      const wanted = new Set([...saveIds, ...byViews.slice(0, 12)]);
      const byId = new Map(items.map((i) => [i.platform_id, i.thumbnail_url]));
      const { data } = await sb.from('videos').select('id, platform_id, thumbnail_url, source').eq('library_id', library_id).eq('platform', platform).in('platform_id', [...new Set([...saveIds, ...byViews])].slice(0, 200));
      const todo = ((data ?? []) as { id: string; platform_id: string; thumbnail_url: string | null; source: string }[])
        .filter((v) => (v.source === 'saved' || wanted.has(v.platform_id)) && !v.thumbnail_url?.includes(OWN_COVER) && byId.get(v.platform_id))
        .sort((a, b) => Number(b.source === 'saved') - Number(a.source === 'saved')).slice(0, 60);
      for (let i = 0; i < todo.length; i += 4) await Promise.all(todo.slice(i, i + 4).map((v) => this.saveCover(v.id, { url: byId.get(v.platform_id) })));
    } catch { /* the numbers are in; details come with the next visit */ }
  }

  /** Saves a link without opening it (right-click menu): page links go through the queue, share links through quick-save. */
  async saveUrl(url: string, library_id?: string): Promise<SaveOutcome> {
    const v = parseVideoLink(url);
    if (v) return this.save({ read: { platform: v.platform, platform_id: v.platform_id, format: v.format, url: v.url, unread_fields: ['title', 'caption', 'stats'] }, library_id });
    if (!isShortLink(url)) return { ok: false, error: 'Not a YouTube, TikTok or Instagram video link' };
    const config = await loadConfig(this.kv);
    if (!config) return { ok: false, error: UNREACHABLE };
    try {
      const sb = await this.sb();
      const { data } = await withTimeout(sb.auth.getSession(), TIMEOUTS.session, 'Checking your sign-in took too long');
      if (!data.session) return { ok: false, error: SIGNED_OUT };
      const res = await this.fetcher(`${config.supabaseUrl}/functions/v1/quick-save`, {
        method: 'POST', signal: AbortSignal.timeout(TIMEOUTS.save),
        headers: { Authorization: `Bearer ${data.session.access_token}`, apikey: config.anonKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, library_id: library_id ?? config.defaultLibraryId, saved_via: 'extension', client_id: this.uuid() }),
      });
      const j = (await withTimeout(res.json(), TIMEOUTS.save).catch(() => ({}))) as { error?: string; status?: string; video_id?: string; library_id?: string; library_name?: string };
      if (!res.ok || !j.video_id) return { ok: false, error: j.error ?? `Saving failed (${res.status})` };
      return { ok: true, status: 'saved', libraryName: j.library_name ?? 'your library', videoId: j.video_id, libraryId: j.library_id ?? '', canEdit: true, existed: j.status === 'exists' };
    } catch (e) {
      return { ok: false, error: e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError') ? SLOW : "Couldn't reach the library" };
    }
  }

  /** Is this video already in the default library, and who saved it? Cached for 10 minutes; null when not saved or unknown. */
  async lookup(platform: string, platform_id: string, fresh = false): Promise<KnownVideo | null> {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(platform_id)) return null;
    // Signed out: nothing is "already saved" (a cached answer from the last account must not show)
    if (!(await this.member().catch(() => null))) return null;
    const lib = (await this.currentLibrary().catch(() => null))?.libraryId ?? (await loadConfig(this.kv))?.defaultLibraryId;
    if (!lib) return null;
    const key = `${lib}:${platform}:${platform_id}`;
    const hit = this.known.get(key);
    if (!fresh && hit && Date.now() - hit.at < LOOKUP_FRESH_MS) return hit.value;
    try {
      const sb = await this.sb();
      const uid = await this.userId();
      const { data, error } = await withTimeout(sb.from('videos').select('id, library_id, created_at, saved_by, title, profiles(display_name), libraries(name)')
        .eq('library_id', lib).eq('platform', platform).eq('platform_id', platform_id)
        // A removed video, or a competitor post that only came in from tracking, isn't in the Library: show "Save"
        // (saving it brings it back), not "Saved" for a video the Library doesn't show
        .is('archived_at', null).eq('source', 'saved').limit(1), TIMEOUTS.lookup);
      if (error) return null;
      const row = (data as any[] | null)?.[0];
      const value: KnownVideo | null = row ? { videoId: row.id, libraryId: row.library_id, libraryName: row.libraries?.name ?? '', savedBy: row.profiles?.display_name ?? null, savedAt: row.created_at, mine: row.saved_by === uid, title: row.title ?? null } : null;
      this.known.set(key, { at: Date.now(), value });
      if (this.known.size > 500) this.known.delete(this.known.keys().next().value!);
      return value;
    } catch { return null; }
  }

  /** One flush at a time, so an alarm and a save never send the same item twice. */
  async flush() {
    while (this.flushing) await this.flushing.catch(() => undefined);
    this.flushing = this.doFlush();
    try { return await this.flushing; } finally { this.flushing = null; }
  }

  private async doFlush() {
    const sb = await this.sb();
    // Saves go out only with the login of the member who made them; signed out, they all wait
    const me = await this.member();
    if (!me) return { sent: [], failed: 0, waiting: 0 };
    await claimUnowned(this.db, me);
    return flush(this.db, async (p: SavePayload) => {
      const call: any = sb.rpc('save_video', { p });
      // Abort the request itself when it runs out of time (the queue keeps the save for the next try)
      type Answer = { data: unknown; error: { code?: string; message: string } | null };
      const { data, error } = await withTimeout<Answer>(typeof call.abortSignal === 'function' ? call.abortSignal(AbortSignal.timeout(TIMEOUTS.save)) : call, TIMEOUTS.save + 500, SLOW)
        .catch((e: unknown) => { throw new Error(e instanceof TimeoutError ? SLOW : e instanceof Error ? e.message : String(e)); });
      if (error) {
        // Postgres and PostgREST codes mean the server refused it; anything else is treated as a network problem.
        if (error.code && /^(42|22|23|P0|PGRST)/.test(error.code)) throw new PermanentError(error.message);
        throw new Error(/abort|timeout/i.test(error.message) ? SLOW : /fetch|network/i.test(error.message) ? "Couldn't reach the library" : error.message);
      }
      // Fill details from official sources; a failure here doesn't undo the save, and it is tried again (retryEnrich).
      void this.enrich(data as string);
      return data as string;
    }, me.id);
  }

  /** Changes the list of videos waiting for details, one change at a time. */
  private editEnrich(change: (m: Record<string, { at: number; tries: number }>) => void): Promise<Record<string, { at: number; tries: number }>> {
    const run = this.enrichLock.then(async () => {
      let m: Record<string, { at: number; tries: number }> = {};
      try { m = JSON.parse((await this.kv.get(ENRICH_KEY)) ?? '{}'); } catch { /* start again */ }
      change(m);
      if (Object.keys(m).length) await this.kv.set(ENRICH_KEY, JSON.stringify(m)); else await this.kv.remove(ENRICH_KEY);
      return m;
    });
    this.enrichLock = run.catch(() => undefined);
    return run;
  }

  /**
   * Asks the server (enrich-video) to fill a saved video's title, channel and views. The video is written down first,
   * so if Chrome stops the extension's worker before the answer comes, the next minute timer sends it again.
   */
  private async enrich(videoId: string): Promise<boolean> {
    if (!/^[\w-]{1,64}$/.test(videoId) || this.enriching.has(videoId)) return false;
    this.enriching.add(videoId);
    try {
      await this.editEnrich((m) => { m[videoId] = { at: m[videoId]?.at ?? Date.now(), tries: (m[videoId]?.tries ?? 0) + 1 }; });
      const sb = await this.sb();
      const r = await withTimeout(sb.functions.invoke('enrich-video', { body: { videoId } }), 20000).catch((e: unknown) => ({ error: e }));
      const ok = !(r as { error?: unknown }).error;
      if (ok) await this.editEnrich((m) => { delete m[videoId]; });
      return ok;
    } catch { return false; } finally { this.enriching.delete(videoId); }
  }

  /** Sends again the details requests that didn't finish (at most 3 tries, within an hour of the save). Answers how many went through. */
  async retryEnrich(): Promise<number> {
    const now = Date.now();
    const m = await this.editEnrich((x) => {
      for (const [id, e] of Object.entries(x)) if (now - e.at > ENRICH_MAX_AGE_MS || e.tries >= ENRICH_TRIES) delete x[id];
    });
    let done = 0;
    for (const id of Object.keys(m).slice(0, 10)) if (await this.enrich(id)) done++;
    return done;
  }

  /** A saved video read back (the popup shows its title once the server filled it). Null when it can't be seen. */
  async videoBrief(video_id: string): Promise<{ videoId: string; title: string | null; thumbnail_url: string | null; libraryId: string; libraryName: string } | null> {
    if (!/^[0-9a-f-]{36}$/i.test(video_id)) return null;
    try {
      const sb = await this.sb();
      const { data, error } = await withTimeout(sb.from('videos').select('id, title, caption, thumbnail_url, library_id, libraries(name)').eq('id', video_id).maybeSingle(), TIMEOUTS.lookup);
      const d = data as any;
      if (error || !d) return null;
      return { videoId: d.id, title: d.title ?? (d.caption ? cutText(String(d.caption), 120) : null), thumbnail_url: d.thumbnail_url ?? null, libraryId: d.library_id, libraryName: d.libraries?.name ?? '' };
    } catch { return null; }
  }

  /** Unread outlier alerts in every library this person belongs to, newest first. */
  async alerts(): Promise<AlertItem[]> {
    const sb = await this.sb();
    // Signed out: no alerts (and no network wait: the badge and the popup ask for these)
    const me = await this.member();
    if (!me) return [];
    const libs = await this.libraries();
    if (libs.length === 0) return [];
    const { data, error } = await sb.from('alerts')
      .select('id, ratio, created_at, library_id, videos(id, platform, format, url, title, caption, thumbnail_url, accounts(handle))')
      .in('library_id', libs.map((l) => l.id)).not('read_by', 'cs', `{${me.id}}`)
      .order('created_at', { ascending: false }).limit(50);
    if (error) throw new Error(error.message);
    return (data ?? []).map((a: any) => ({
      id: a.id, ratio: Number(a.ratio), created_at: a.created_at, library_id: a.library_id,
      libraryName: libs.find((l) => l.id === a.library_id)?.name ?? '',
      video: a.videos ? { id: a.videos.id, platform: a.videos.platform, format: a.videos.format, url: a.videos.url, title: a.videos.title,
        caption: a.videos.caption, thumbnail_url: a.videos.thumbnail_url, handle: a.videos.accounts?.handle ?? null } : null,
    }));
  }

  async markAlertsRead(ids: string[]) {
    const sb = await this.sb();
    for (const id of ids.slice(0, 100)) {
      const { error } = await sb.rpc('mark_alert_read', { alert: id });
      if (error) throw new Error(error.message);
    }
  }

  /** Sends a TikTok profile's visible posts to every library that tracks it, at most once an hour per profile (`force`: you pressed Refresh). */
  async profileSnapshot(snap: ProfileSnapshot): Promise<number> {
    if (!(await loadConfig(this.kv))) return 0;
    let seen: Record<string, number> = {};
    try { seen = JSON.parse((await this.kv.get(SNAP_KEY)) ?? '{}') ?? {}; } catch { /* start again */ }
    const key = `${snap.platform}:${snap.handle.toLowerCase()}`;
    if (!snap.force && Date.now() - (seen[key] ?? 0) < SNAP_EVERY_MS) return 0;
    const sb = await this.sb();
    const { data: s } = await sb.auth.getSession();
    if (!s.session) return 0;
    const libs = (await this.libraries()).filter((l) => l.role !== 'viewer');
    let stored = 0;
    for (const l of libs) {
      // 0.9.0: totals and every loaded video's counts, for creators this library tracks (others are skipped by the database)
      const items = cleanCreatorItems(snap.platform, snap.items);
      const stats = snap.stats ?? (snap.followers != null ? { followers: snap.followers, following: null, total_likes: null, video_count: null } : null);
      const r = await sb.rpc('record_creator_stats', { p: { library_id: l.id, platform: snap.platform, handle: snap.handle, stats, items, only_tracked: true } });
      if (!r.error) {
        const d = r.data as { videos?: number; account_id?: string | null } | null;
        stored += Number(d?.videos ?? 0);
        if (d?.account_id) void this.keepCreatorDetails(l.id, snap.platform, d.account_id, snap.profile, items, []);
        continue;
      }
      if (!needsUpdate(r.error)) continue;
      // Before the 0.9.0 database update: the older call (views only, 60 videos)
      const { data, error } = await sb.rpc('record_profile_snapshot', { p: { platform: snap.platform, handle: snap.handle, followers: snap.followers, library_id: l.id,
        items: snap.items.slice(0, 60).map((i) => ({ platform_id: i.platform_id, url: i.url, views: i.views ?? undefined })) } });
      if (!error) stored += Number(data ?? 0);
    }
    // A look before the creator was tracked stored nothing: it must not hold back the first real one
    if (!stored) return 0;
    seen[key] = Date.now();
    await this.kv.set(SNAP_KEY, JSON.stringify(seen));
    return stored;
  }

  /**
   * 0.9.0: what the default library knows about the creator behind a profile link (Competitors): totals with where
   * they came from, and their known videos with counts. YouTube numbers come only from the YouTube Data API (the daily
   * run and "Check now"), and any older than 30 days are not shown as current.
   */
  async creatorInfo(url: string): Promise<CreatorInfo | null> {
    const a = parseAccountLink(url);
    const lib = a ? await this.libraryNow() : null;
    if (!a || !lib) return null;
    const sb = await this.sb();
    const libraryName = (await this.libraries().catch(() => [] as Library[])).find((l) => l.id === lib)?.name ?? 'your library';
    const base = 'id, tracked, display_name, last_error, url, handle';
    const find = (cols: string, col: 'handle' | 'url', value: string) => withTimeout(sb.from('accounts').select(cols)
      .eq('library_id', lib).eq('platform', a.platform).eq(col, value).order('tracked', { ascending: false }).limit(1), TIMEOUTS.lookup);
    const look = async (cols: string) => {
      let r = await find(cols, 'handle', a.handle);
      if (!r.error && !(r.data as unknown[] | null)?.length && a.platform === 'youtube' && a.handle.startsWith('@')) r = await find(cols, 'url', a.url);
      return r;
    };
    let note: string | undefined;
    let r = await look(`${base}, followers, following, total_likes, video_count, total_views, stats_source, stats_checked_at`);
    if (r.error && needsUpdate(r.error)) { note = NEEDS_090; r = await look(base); }
    if (r.error) throw new Error(r.error.message);
    const row = (r.data as any[] | null)?.[0];
    const empty: CreatorInfo = { platform: a.platform, handle: a.handle, accountId: null, tracked: false, libraryName, lastError: null, stats: null, videos: [], note };
    if (!row) return empty;
    const old = (at: string | null | undefined, source: string | null | undefined) => source === 'youtube_api' && (!at || Date.now() - Date.parse(at) > YT_MAX_AGE_MS);
    const stats = row.stats_checked_at && !old(row.stats_checked_at, row.stats_source) ? {
      followers: countIn(row.followers), following: countIn(row.following), total_likes: countIn(row.total_likes), video_count: countIn(row.video_count),
      total_views: countIn(row.total_views), source: row.stats_source ?? null, checked_at: row.stats_checked_at ?? null } : null;
    let videos: CreatorInfo['videos'] = [];
    if (!note) {
      const v = await withTimeout(sb.from('videos').select('id, platform_id, url, title, caption, published_at, views, likes, comments, shares, saves, counts_source, counts_checked_at')
        .eq('account_id', row.id).is('archived_at', null).order('views', { ascending: false, nullsFirst: false }).limit(300), TIMEOUTS.recent);
      if (!v.error) videos = ((v.data ?? []) as any[]).map((x) => {
        const stale = old(x.counts_checked_at, x.counts_source);
        const c = (k: string) => (stale ? null : countIn(x[k]));
        return { id: x.id, platform_id: x.platform_id, url: x.url, title: x.title ?? null, caption: x.caption ? cutText(x.caption, 200) : null, published_at: x.published_at ?? null,
          views: c('views'), likes: c('likes'), comments: c('comments'), shares: c('shares'), saves: c('saves'), checked_at: stale ? null : x.counts_checked_at ?? null };
      });
    }
    return { ...empty, accountId: row.id, tracked: !!row.tracked, lastError: row.last_error ?? null, stats, videos };
  }

  /**
   * 0.9.0 "Send stats to Competitors", "Save selected to Inbox", "Save top 10": the creator's totals and the videos the
   * open page has loaded go to the default library in one call. Loaded videos are kept as the creator's tracked videos
   * (they stay out of the Library); only the picked ones join the Inbox.
   */
  async sendCreatorStats(req: CreatorSendRequest): Promise<CreatorSendOutcome> {
    if (req?.platform !== 'tiktok' && req?.platform !== 'instagram') return { ok: false, error: 'Only TikTok and Instagram pages send numbers; YouTube numbers come from YouTube’s official API' };
    const handle = String(req.handle ?? '').replace(/^@/, '').toLowerCase();
    if (!/^[a-z0-9._]{1,30}$/.test(handle)) return { ok: false, error: 'This page is not a creator profile' };
    const items = cleanCreatorItems(req.platform, req.items);
    const saveIds = (Array.isArray(req.save_ids) ? req.save_ids : []).filter((id) => typeof id === 'string' && items.some((i) => i.platform_id === id)).slice(0, CREATOR_SEND_MAX);
    if (!items.length && !req.stats) return { ok: false, error: 'Nothing loaded yet: scroll the profile so its videos load' };
    const target = await this.saveTarget(req.library_id);
    if ('error' in target) return { ok: false, error: target.error };
    const st = req.stats ? { followers: countIn(req.stats.followers), following: countIn(req.stats.following), total_likes: countIn(req.stats.total_likes), video_count: countIn(req.stats.video_count) } : null;
    try {
      const sb = await this.sb();
      const { data, error } = await withTimeout(sb.rpc('record_creator_stats', { p: {
        library_id: target.library_id, platform: req.platform, handle,
        display_name: typeof req.display_name === 'string' ? req.display_name.slice(0, 100) : null,
        stats: st, items, save_ids: saveIds, track: req.track === true,
      } }), 20000, SLOW);
      if (error) return { ok: false, error: needsUpdate(error) ? NEEDS_090 : friendlyError(error.message) };
      const d = data as { account_id: string; library_name?: string; videos: number; saved: number; already: number; tracked: boolean; saved_video_ids?: string[] };
      void this.keepCreatorDetails(target.library_id, req.platform, d.account_id, req.profile, items, saveIds);
      // Titles and pictures for the videos that joined the Inbox (TikTok's public oEmbed, through the server), a few at a time
      const ids = (d.saved_video_ids ?? []).slice(0, 10);
      if (ids.length) void Promise.all(ids.map((videoId) => sb.functions.invoke('enrich-video', { body: { videoId } }).catch(() => null)));
      return { ok: true, libraryName: d.library_name ?? target.lib?.name ?? 'your library', accountId: d.account_id, videos: Number(d.videos ?? 0),
        saved: Number(d.saved ?? 0), already: Number(d.already ?? 0), tracked: !!d.tracked };
    } catch (e) {
      return { ok: false, error: e instanceof TimeoutError ? SLOW : friendlyError(e instanceof Error ? e.message : String(e)) };
    }
  }

  /** "Check now" on a tracked YouTube channel or Instagram account: the server asks the official API once. */
  async creatorCheck(accountId: string): Promise<{ ok: boolean; note?: string; videos?: number }> {
    if (!/^[0-9a-f-]{36}$/i.test(accountId)) return { ok: false, note: 'Not a creator in your library' };
    const sb = await this.sb();
    const r = await withTimeout(sb.functions.invoke('enrich-video', { body: { accountId } }), 30000, SLOW).catch((e: Error) => ({ data: null, error: e }));
    if (r.error) return { ok: false, note: friendlyError(r.error.message) };
    const d = (r.data ?? {}) as { ok?: boolean; note?: string; videos?: number };
    return { ok: d.ok !== false, note: d.note ? String(d.note).slice(0, 160) : undefined, videos: d.videos };
  }

  async getAi(): Promise<AiSettings> {
    try { return { ...DEFAULT_AI_SETTINGS, ...JSON.parse((await this.kv.get(AI_KEY)) ?? '{}') }; } catch { return DEFAULT_AI_SETTINGS; }
  }

  async setAi(s: AiSettings) {
    if (s.ollamaUrl && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/.test(s.ollamaUrl)) throw new Error('Ollama address should be like http://localhost:11434');
    await this.kv.set(AI_KEY, JSON.stringify({ order: s.order, geminiKey: s.geminiKey?.trim() || undefined, geminiModel: s.geminiModel || undefined,
      ollamaUrl: s.ollamaUrl?.trim() || undefined, ollamaModel: s.ollamaModel?.trim() || undefined }));
  }

  async setWebApp(url: string) {
    const config = await loadConfig(this.kv);
    if (!config) throw new Error('Connect first');
    const next = { ...config, webAppUrl: url.trim() || undefined };
    const problem = validateConfig(next);
    if (problem) throw new Error(problem);
    await saveConfig(this.kv, next);
  }

  /** What the AI needs to know about a saved video. */
  async videoForAi(video_id: string) {
    const sb = await this.sb();
    const { data, error } = await sb.from('videos').select('platform, title, caption, transcript, video_tags(tags(kind, name))').eq('id', video_id).single();
    if (error) throw new Error(error.message);
    const d = data as any;
    return { platform: d.platform, title: d.title, caption: d.caption, transcript: d.transcript,
      existingTags: (d.video_tags ?? []).flatMap((t: any) => (t.tags ? [{ kind: t.tags.kind, name: t.tags.name }] : [])) };
  }

  async saveBreakdown(video_id: string, library_id: string, b: Breakdown, provider: string) {
    const sb = await this.sb();
    const { data: u } = await sb.auth.getUser();
    if (!u.user) throw new Error('Sign in first');
    const { error } = await sb.from('breakdowns').upsert({ video_id, library_id, hook: b.hook, structure: b.structure.join('\n'), cta: b.cta,
      why_it_worked: b.why_it_worked, provider, created_by: u.user.id, updated_at: new Date().toISOString() }, { onConflict: 'video_id' });
    if (error) throw new Error(error.message);
    for (const t of b.suggested_tags) {
      const tag = await sb.from('tags').upsert({ library_id, kind: t.kind, name: t.name.trim().toLowerCase().slice(0, 40) }, { onConflict: 'library_id,kind,name' }).select('id').single();
      if (tag.error || !tag.data) continue;
      await sb.from('video_tags').upsert({ library_id, video_id, tag_id: (tag.data as { id: string }).id, added_by: 'ai' }, { onConflict: 'video_id,tag_id', ignoreDuplicates: true });
    }
  }

  // ---------- v0.7: quick tags from the page, search, Inbox count, tracking creators, preferences ----------

  /**
   * Adds tags, a note and a folder to a video that is already saved (the page's tag panel, after the instant save).
   * A note goes under any note already there. Tags are created in the library when new.
   */
  async patchVideo(p: QuickPatch): Promise<{ tags: number; notes: boolean; folder: boolean }> {
    const sb = await this.sb();
    if (!/^[0-9a-f-]{36}$/i.test(p.video_id) || !/^[0-9a-f-]{36}$/i.test(p.library_id)) throw new Error('Unknown video');
    const libs = await this.librariesForSave();
    const lib = libs?.find((l) => l.id === p.library_id);
    if (libs && !lib) throw new Error('That library is no longer yours');
    if (lib?.role === 'viewer') throw new Error('You can view this library but not change it');
    const patch: Record<string, unknown> = {};
    if (p.folder_id) patch.folder_id = p.folder_id;
    if (p.notes?.trim()) {
      const { data, error } = await withTimeout(sb.from('videos').select('notes').eq('id', p.video_id).maybeSingle(), TIMEOUTS.lookup, SLOW);
      if (error) throw new Error(error.message);
      patch.notes = mergeNotes((data as { notes?: string | null } | null)?.notes ?? null, p.notes);
    }
    if (Object.keys(patch).length) {
      const { error } = await withTimeout(sb.from('videos').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', p.video_id), TIMEOUTS.save, SLOW);
      if (error) throw new Error(error.message);
    }
    let added = 0;
    const names = [...new Map(p.tags.map((t) => [`${t.kind}:${tagName(t.name)}`, { kind: t.kind, name: tagName(t.name) }])).values()].filter((t) => t.name).slice(0, 20);
    if (names.length) {
      const { data: tags, error } = await withTimeout(sb.from('tags').upsert(names.map((t) => ({ library_id: p.library_id, ...t })), { onConflict: 'library_id,kind,name' }).select('id'), TIMEOUTS.save, SLOW);
      if (error) throw new Error(error.message);
      const rows = ((tags ?? []) as { id: string }[]).map((t) => ({ library_id: p.library_id, video_id: p.video_id, tag_id: t.id, added_by: 'member' }));
      if (rows.length) {
        const r = await withTimeout(sb.from('video_tags').upsert(rows, { onConflict: 'video_id,tag_id', ignoreDuplicates: true }), TIMEOUTS.save, SLOW);
        if (r.error) throw new Error(r.error.message);
      }
      added = rows.length;
      this.extrasCache.delete(p.library_id); // new tags show as chips next time
    }
    return { tags: added, notes: !!patch.notes, folder: !!patch.folder_id };
  }

  /**
   * Searches the default library (or the one named): title, caption, notes, creator name or handle, and tags.
   * Newest first, at most 20. Empty for fewer than 2 letters.
   */
  async search(q: string, library_id?: string): Promise<SearchHit[]> {
    const clean = cleanQuery(q);
    if (clean.length < 2) return [];
    const lib = library_id ?? (await this.libraryNow());
    if (!lib) throw new Error('Pick a library first');
    const sb = await this.sb();
    const p = likePattern(clean);
    const [accs, tags] = await Promise.all([
      withTimeout(sb.from('accounts').select('id').eq('library_id', lib).or(`handle.ilike.${p},display_name.ilike.${p}`).limit(50), TIMEOUTS.recent, SLOW),
      withTimeout(sb.from('tags').select('id').eq('library_id', lib).ilike('name', p.replace(/\*/g, '%')).limit(30), TIMEOUTS.recent, SLOW),
    ]);
    const tagIds = ((tags.data ?? []) as { id: string }[]).map((t) => t.id);
    const tagged = tagIds.length ? await withTimeout(sb.from('video_tags').select('video_id').in('tag_id', tagIds).limit(200), TIMEOUTS.recent, SLOW) : { data: [] };
    const filter = searchFilter(clean, ((accs.data ?? []) as { id: string }[]).map((a) => a.id), ((tagged.data ?? []) as { video_id: string }[]).map((t) => t.video_id));
    if (!filter) return [];
    const { data, error } = await withTimeout(sb.from('videos')
      .select('id, platform, format, url, title, caption, thumbnail_url, in_inbox, created_at, accounts(handle, display_name), video_tags(tags(name))')
      .eq('library_id', lib).is('archived_at', null).or(filter).order('created_at', { ascending: false }).limit(SEARCH_LIMIT), TIMEOUTS.recent, SLOW);
    if (error) throw new Error(error.message);
    return ((data ?? []) as any[]).map(toHit);
  }

  /**
   * The library search, the Inbox count and the Track button use: the one remembered here, else (right after signing in,
   * when nothing is remembered yet) the account's current library. They used to show nothing until the popup was opened.
   */
  private async libraryNow(): Promise<string | null> {
    const saved = (await loadConfig(this.kv))?.defaultLibraryId;
    if (saved) return saved;
    return (await this.currentLibrary().catch(() => null))?.libraryId ?? null;
  }

  /** Videos waiting in the default library's Inbox (null when it can't be told: signed out, offline, no library). */
  async inboxCount(): Promise<number | null> {
    try {
      if (!(await this.member())) return null;
      const lib = await this.libraryNow();
      if (!lib) return null;
      const sb = await this.sb();
      const { count, error } = await withTimeout(sb.from('videos').select('id', { count: 'exact', head: true })
        .eq('library_id', lib).eq('in_inbox', true).is('archived_at', null), TIMEOUTS.recent);
      return error ? null : count ?? 0;
    } catch { return null; }
  }

  /** Is the creator behind this profile link tracked in the default library? Null when it isn't a profile link or can't be told. */
  async accountStatus(url: string): Promise<AccountStatus | null> {
    const a = parseAccountLink(url);
    const lib = a ? await this.libraryNow() : null;
    if (!a || !lib) return null;
    try {
      const sb = await this.sb();
      const find = (col: 'handle' | 'url', value: string) => withTimeout(sb.from('accounts').select('id, tracked, display_name, last_error')
        .eq('library_id', lib).eq('platform', a.platform).eq(col, value).order('tracked', { ascending: false }).limit(1), TIMEOUTS.lookup);
      const { data, error } = await find('handle', a.handle);
      if (error) return null;
      let row = (data as any[] | null)?.[0];
      // A YouTube @name is stored under its channel ID once the server found it, keeping the @ link: look that up too
      if (!row && a.platform === 'youtube' && a.handle.startsWith('@')) {
        const byUrl = await find('url', a.url);
        row = byUrl.error ? undefined : (byUrl.data as any[] | null)?.[0];
      }
      return { platform: a.platform, handle: a.handle, accountId: row?.id ?? null, tracked: !!row?.tracked, lastError: row?.last_error ?? null };
    } catch { return null; }
  }

  /**
   * Tracks the creator behind a profile link in the default library (Competitors). YouTube channels and Instagram
   * Business or Creator accounts are then checked through their official APIs (the server's daily run, and once now);
   * TikTok profiles update when someone in the library opens them with the extension. No page is scraped for this.
   */
  async trackAccount(url: string, library_id?: string): Promise<TrackOutcome> {
    const a = parseAccountLink(url);
    if (!a) return { ok: false, error: 'This page is not a YouTube channel, TikTok profile or Instagram profile' };
    const target = await this.saveTarget(library_id);
    if ('error' in target) return { ok: false, error: target.error };
    try {
      const sb = await this.sb();
      const { data, error } = await withTimeout(sb.from('accounts').upsert({
        library_id: target.library_id, platform: a.platform, handle: a.handle, url: a.url,
        platform_account_id: a.platform_account_id ?? null, tracked: true, updated_at: new Date().toISOString(),
      }, { onConflict: 'library_id,platform,handle' }).select('id').single(), TIMEOUTS.save, SLOW);
      if (error || !data) return { ok: false, error: error?.message ?? 'Could not track this creator' };
      const accountId = (data as { id: string }).id;
      let note: string | undefined;
      if (a.platform !== 'tiktok') {
        // Finds the channel behind an @name, or checks an Instagram account can be tracked; the daily run retries anyway
        const r = await withTimeout(sb.functions.invoke('enrich-video', { body: { accountId } }), TIMEOUTS.save, SLOW).catch(() => null);
        const d = r?.data as { ok?: boolean; note?: string } | undefined;
        if (d && d.ok === false && d.note) note = String(d.note).slice(0, 160);
      } else note = 'Its posts update each time someone in the library opens this profile with the extension.';
      return { ok: true, accountId, platform: a.platform, handle: a.handle, libraryName: target.lib?.name ?? 'your library', note };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }

  /**
   * Saves a product the page shows (a TikTok Shop link, YouTube's product list or a shop link in its description, an
   * Instagram product tag) in the default library, linked to the video on the page: the video is saved first if it
   * isn't in the library yet. The same link saved again is the same product (the database finds it), and nothing
   * someone typed about it is overwritten.
   */
  async saveProduct(req: ProductSaveRequest): Promise<ProductOutcome> {
    const r = await this.saveProducts({ products: [{ ...req.product, source: req.source }], read: req.read, video_id: req.video_id, library_id: req.library_id });
    if (!r.ok) return r;
    const one = r.results[0]!;
    if (!one.ok) return { ok: false, error: one.error };
    return { ok: true, productId: one.productId, created: one.created, linked: r.linked, libraryName: r.libraryName, note: r.note };
  }

  /** Several products ticked on one page (0.8.4): the video is saved once, then each product in turn. */
  async saveProducts(req: ProductsSaveRequest): Promise<ProductsOutcome> {
    const items = (req.products ?? []).slice(0, 20).map((p) => {
      const name = String(p.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
      const url = p.url ? cleanProductUrl(p.url) : null;
      if (!name) return { error: 'This product has no name to save' };
      if (p.url && !url) return { error: 'This product link is not a web link' };
      return { name, url, p };
    });
    if (!items.length) return { ok: false, error: 'No product to save' };
    // Nothing that can be saved: say why before the video is saved for nothing
    const bad = items.find((it): it is { error: string } => 'error' in it);
    if (bad && items.every((it) => 'error' in it)) return { ok: false, error: bad.error };
    const target = await this.saveTarget(req.library_id);
    if ('error' in target) return { ok: false, error: target.error };
    let video_id = req.video_id;
    let note: string | undefined;
    if (!video_id && req.read) {
      const saved = await this.save({ read: req.read, library_id: target.library_id });
      if (saved.ok && saved.status === 'saved') video_id = saved.videoId;
      else note = saved.ok ? 'The video is waiting to send, so the product is saved without it for now' : `The video couldn't be saved (${saved.error}), so the product is saved on its own`;
    }
    let sb: Awaited<ReturnType<Service['sb']>>;
    try { sb = await this.sb(); } catch (e) { return { ok: false, error: e instanceof Error ? e.message : String(e) }; }
    const results: Extract<ProductsOutcome, { ok: true }>['results'] = [];
    for (const it of items) {
      if ('error' in it) { results.push({ ok: false, error: it.error! }); continue; }
      const { p } = it;
      try {
        const { data, error } = await withTimeout(sb.rpc('save_product', { p: {
          library_id: target.library_id, name: it.name, url: it.url, video_id: video_id ?? null, price_text: p.price_text?.slice(0, 60) ?? null,
          price: p.price != null && Number.isFinite(p.price) ? String(p.price) : null, currency: p.currency ?? null,
          shop_name: p.shop_name?.replace(/\s+/g, ' ').trim().slice(0, 120) || null, source: p.source ?? null,
        } }), TIMEOUTS.save, SLOW);
        if (error) {
          const missing = /save_product|PGRST202|function/i.test(error.message);
          results.push({ ok: false, error: missing ? 'The library needs the 0.8 database update before products can be saved from pages' : error.message });
          continue;
        }
        const d = (data ?? {}) as { product_id?: string; created?: boolean };
        results.push(d.product_id ? { ok: true, productId: d.product_id, created: !!d.created } : { ok: false, error: 'The library did not answer' });
      } catch (e) {
        results.push({ ok: false, error: e instanceof Error ? e.message : String(e) });
      }
    }
    return { ok: true, libraryName: target.lib?.name ?? 'your library', linked: !!video_id, note, results };
  }


  async getPrefs(): Promise<Prefs> {
    try {
      const p = JSON.parse((await this.kv.get(PREFS_KEY)) ?? '{}') as Partial<Prefs>;
      return { badge: isBadgeMode(p.badge) ? p.badge : 'both', quickPanel: p.quickPanel !== false, trackButton: p.trackButton !== false, productButton: p.productButton !== false };
    } catch { return { badge: 'both', quickPanel: true, trackButton: true, productButton: true }; }
  }

  async setPrefs(p: Partial<Prefs>): Promise<Prefs> {
    const cur = await this.getPrefs();
    const next: Prefs = { badge: isBadgeMode(p.badge) ? p.badge as BadgeMode : cur.badge, quickPanel: p.quickPanel ?? cur.quickPanel, trackButton: p.trackButton ?? cur.trackButton,
      productButton: p.productButton ?? cur.productButton };
    await this.kv.set(PREFS_KEY, JSON.stringify(next));
    return next;
  }

  async handle(msg: Msg): Promise<unknown> {
    switch (msg.type) {
      case 'state': return this.state();
      case 'sign-in': return this.signIn(msg.email, msg.password);
      case 'sign-up': return this.signUp(msg.email, msg.password, msg.displayName);
      case 'sign-out': return this.signOut(msg.switching === true);
      case 'discard-held': return this.discardHeld();
      case 'google-available': return this.googleAvailable();
      case 'sign-in-google': return this.signInWithGoogle();
      case 'libraries': return this.libraries();
      case 'create-library': return this.createLibrary(msg.name);
      case 'set-default-library': return this.pickLibrary(msg.library_id);
      case 'current-library': return this.currentLibrary(msg.fresh);
      case 'video-brief': return this.videoBrief(msg.video_id);
      case 'library-extras': return this.libraryExtras(msg.library_id, msg.fresh);
      case 'save': return this.save(msg.request);
      case 'save-url': return this.saveUrl(msg.url, msg.library_id);
      case 'save-urls': return this.saveUrls(msg.text, msg.library_id);
      case 'recent': return this.recent();
      case 'dismiss-queued': return this.dismissQueued(msg.client_id);
      case 'save-cover': return this.saveCover(msg.video_id, msg.cover);
      case 'save-transcript': return this.saveTranscript(msg.video_id, msg.transcript);
      case 'lookup': return this.lookup(msg.platform, msg.platform_id, msg.fresh);
      case 'alerts': return this.alerts();
      case 'mark-alerts-read': return this.markAlertsRead(msg.ids);
      case 'profile-snapshot': return this.profileSnapshot(msg.snapshot);
      case 'get-ai': return this.getAi();
      case 'set-ai': return this.setAi(msg.settings);
      case 'set-web-app': return this.setWebApp(msg.url);
      case 'video-for-ai': return this.videoForAi(msg.video_id);
      case 'save-breakdown': return this.saveBreakdown(msg.video_id, msg.library_id, msg.breakdown, msg.provider);
      case 'patch-video': return this.patchVideo(msg.patch);
      case 'search': return this.search(msg.q, msg.library_id);
      case 'inbox-count': return this.inboxCount();
      case 'account-status': return this.accountStatus(msg.url);
      case 'track-account': return this.trackAccount(msg.url, msg.library_id);
      case 'get-prefs': return this.getPrefs();
      case 'set-prefs': return this.setPrefs(msg.prefs);
      case 'save-product': return this.saveProduct(msg.request);
      case 'save-products': return this.saveProducts(msg.request);
      case 'creator-info': return this.creatorInfo(msg.url);
      case 'creator-send': return this.sendCreatorStats(msg.request);
      case 'creator-check': return this.creatorCheck(msg.accountId);
      default: throw new Error('Unknown message');
    }
  }
}
