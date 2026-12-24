import { SavePayloadSchema, type SavePayload } from '@vl/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import { loadConfig, saveConfig, validateConfig, type Config } from './config';
import { counts, enqueue, flush, PermanentError, type QueueDB } from './queue';
import type { KV } from './storage';
import type { Folder, Library, Msg, SaveOutcome, SaveRequest, State, Tag } from './messages';

export type ClientFactory = (config: Config, kv: KV) => SupabaseClient;

/** Background logic, kept free of chrome.* so it can be tested with a fake client. */
export class Service {
  private client: SupabaseClient | null = null;
  private flushing: Promise<import('./queue').FlushResult> | null = null;
  constructor(private kv: KV, private db: QueueDB, private makeClient: ClientFactory, private uuid = () => crypto.randomUUID()) {}

  private async sb(): Promise<SupabaseClient> {
    if (this.client) return this.client;
    const config = await loadConfig(this.kv);
    if (!config) throw new Error('Connect the extension to your Supabase project first');
    this.client = this.makeClient(config, this.kv);
    return this.client;
  }

  async state(): Promise<State> {
    const config = await loadConfig(this.kv);
    const queue = await counts(this.db);
    if (!config) return { configured: false, signedIn: false, queue };
    const { data } = await (await this.sb()).auth.getSession();
    return {
      configured: true, signedIn: !!data.session, email: data.session?.user.email,
      defaultLibraryId: config.defaultLibraryId, webAppUrl: config.webAppUrl, queue,
    };
  }

  async configure(config: Config): Promise<void> {
    const problem = validateConfig(config);
    if (problem) throw new Error(problem);
    await saveConfig(this.kv, config);
    this.client = null;
  }

  async signIn(email: string, password: string) {
    const { error } = await (await this.sb()).auth.signInWithPassword({ email: email.trim(), password });
    if (error) throw new Error(error.message);
  }

  async signUp(email: string, password: string, displayName: string) {
    const { data, error } = await (await this.sb()).auth.signUp({
      email: email.trim(), password, options: { data: { display_name: displayName.trim() } },
    });
    if (error) throw new Error(error.message);
    return { needsConfirmation: !data.session };
  }

  async signOut() { await (await this.sb()).auth.signOut(); }

  async libraries(): Promise<Library[]> {
    const sb = await this.sb();
    const { data: u } = await sb.auth.getUser();
    if (!u.user) throw new Error('Sign in first');
    const { data, error } = await sb.from('library_members')
      .select('role, libraries(id, name)').eq('user_id', u.user.id);
    if (error) throw new Error(error.message);
    return (data ?? []).flatMap((r: any) => (r.libraries ? [{ id: r.libraries.id, name: r.libraries.name, role: r.role }] : []))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async createLibrary(name: string): Promise<Library> {
    const sb = await this.sb();
    const { data: u } = await sb.auth.getUser();
    if (!u.user) throw new Error('Sign in first');
    const id = this.uuid();
    const { error } = await sb.from('libraries').insert({ id, name: name.trim(), owner_id: u.user.id });
    if (error) throw new Error(error.message);
    await this.setDefaultLibrary(id);
    return { id, name: name.trim(), role: 'owner' };
  }

  async setDefaultLibrary(library_id: string) {
    const config = await loadConfig(this.kv);
    if (config) await saveConfig(this.kv, { ...config, defaultLibraryId: library_id });
  }

  async libraryExtras(library_id: string): Promise<{ folders: Folder[]; tags: Tag[] }> {
    const sb = await this.sb();
    const [f, t] = await Promise.all([
      sb.from('folders').select('id, name, parent_id').eq('library_id', library_id).order('name'),
      sb.from('tags').select('id, kind, name').eq('library_id', library_id).order('name'),
    ]);
    if (f.error) throw new Error(f.error.message);
    if (t.error) throw new Error(t.error.message);
    return { folders: (f.data ?? []) as Folder[], tags: (t.data ?? []) as Tag[] };
  }

  /** Validates, queues, then tries to send at once. A save is never lost if the network is down. */
  async save(req: SaveRequest): Promise<SaveOutcome> {
    const config = await loadConfig(this.kv);
    const library_id = req.library_id ?? config?.defaultLibraryId;
    if (!library_id) return { ok: false, error: 'Pick a library in the extension first' };
    const libs = await this.libraries().catch(() => null);
    const lib = libs?.find((l) => l.id === library_id);
    if (libs && !lib) return { ok: false, error: 'That library is no longer yours to save into' };
    if (lib && lib.role === 'viewer') return { ok: false, error: 'You can view this library but not save to it' };

    const parsed = SavePayloadSchema.safeParse({
      ...req.read, client_id: this.uuid(), library_id,
      folder_id: req.folder_id || undefined, notes: req.notes?.trim() || undefined,
      tags: req.tags?.length ? req.tags : undefined,
    });
    if (!parsed.success) return { ok: false, error: `Couldn't read this video: ${parsed.error.issues[0]?.message ?? 'invalid'}` };

    await enqueue(this.db, parsed.data);
    const r = await this.flush();
    const sent = r.sent.find((s) => s.client_id === parsed.data.client_id);
    const libraryName = lib?.name ?? 'your library';
    if (sent) return { ok: true, status: 'saved', libraryName, videoId: sent.video_id };
    const left = await this.db.queue.get(parsed.data.client_id);
    if (left?.status === 'failed') {
      await this.db.queue.delete(parsed.data.client_id);
      return { ok: false, error: `The library refused this save: ${left.last_error ?? 'unknown reason'}` };
    }
    return { ok: true, status: 'queued', libraryName };
  }

  /** One flush at a time, so an alarm and a save never send the same item twice. */
  async flush() {
    while (this.flushing) await this.flushing.catch(() => undefined);
    this.flushing = this.doFlush();
    try { return await this.flushing; } finally { this.flushing = null; }
  }

  private async doFlush() {
    const sb = await this.sb();
    return flush(this.db, async (p: SavePayload) => {
      const { data, error } = await sb.rpc('save_video', { p });
      if (error) {
        // Postgres and PostgREST codes mean the server refused it; anything else is treated as a network problem.
        if (error.code && /^(42|22|23|P0|PGRST)/.test(error.code)) throw new PermanentError(error.message);
        throw new Error(error.message);
      }
      // Fill details from official sources; a failure here doesn't undo the save.
      sb.functions.invoke('enrich-video', { body: { videoId: data } }).catch(() => undefined);
      return data as string;
    });
  }

  async handle(msg: Msg): Promise<unknown> {
    switch (msg.type) {
      case 'state': return this.state();
      case 'configure': return this.configure(msg.config);
      case 'sign-in': return this.signIn(msg.email, msg.password);
      case 'sign-up': return this.signUp(msg.email, msg.password, msg.displayName);
      case 'sign-out': return this.signOut();
      case 'libraries': return this.libraries();
      case 'create-library': return this.createLibrary(msg.name);
      case 'set-default-library': return this.setDefaultLibrary(msg.library_id);
      case 'library-extras': return this.libraryExtras(msg.library_id);
      case 'save': return this.save(msg.request);
      default: throw new Error('Unknown message');
    }
  }
}
