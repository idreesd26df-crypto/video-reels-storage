// Minimal PostgREST client that forwards the caller's login, so row-level security applies.
// No npm imports: the function starts faster and has nothing to download at runtime.

export class Rest {
  /** timeoutMs: optional limit per request; a request that takes longer fails with code 'timeout'. */
  constructor(private base: string, private apikey: string, private auth: string, private timeoutMs?: number) {}

  async call(method: string, path: string, body?: unknown, prefer?: string) {
    const res = await fetch(`${this.base}/rest/v1/${path}`, {
      method,
      headers: {
        apikey: this.apikey,
        Authorization: this.auth,
        'Content-Type': 'application/json',
        ...(prefer ? { Prefer: prefer } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      ...(this.timeoutMs ? { signal: AbortSignal.timeout(this.timeoutMs) } : {}),
    }).catch((e: unknown) => {
      const timedOut = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');
      const err = new Error(timedOut ? 'The database took too long to answer' : 'Could not reach the database') as Error & { code?: string };
      err.code = timedOut ? 'timeout' : 'network';
      throw err;
    });
    const text = await res.text();
    const data = text ? JSON.parse(text) : null;
    if (!res.ok) { const e = new Error(data?.message ?? `HTTP ${res.status}`) as Error & { code?: string }; e.code = data?.code; throw e; }
    return data;
  }

  select(table: string, query: string) { return this.call('GET', `${table}?${query}`); }
  insert(table: string, row: unknown, returning = false) {
    return this.call('POST', table, row, returning ? 'return=representation' : 'return=minimal');
  }
  upsert(table: string, row: unknown, onConflict: string) {
    return this.call('POST', `${table}?on_conflict=${onConflict}`, row, 'resolution=merge-duplicates,return=representation');
  }
  update(table: string, filter: string, patch: unknown) { return this.call('PATCH', `${table}?${filter}`, patch, 'return=minimal'); }
  rpc(fn: string, args: unknown) { return this.call('POST', `rpc/${fn}`, args); }
}
