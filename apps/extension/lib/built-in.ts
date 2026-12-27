import { buildTimeConnection, builtInFrom, type BuiltIn, type Connection } from '@vl/core';

/** Where the extension's library connection comes from. */
export interface LibrarySource {
  /** The library this build connects to by itself: project URL from the build, public key fetched from the config worker. */
  builtIn: BuiltIn | null;
  /** Dev and test builds only: a project URL and key given at build time, used directly with no fetch. */
  build: Connection | null;
  /** The web app, for "Open in library" links. */
  webAppUrl?: string;
}

/** Hosted web apps, or one on this computer for test builds. */
function webAppFrom(web: string | undefined): string | undefined {
  const w = web?.trim().replace(/\/$/, '');
  return w && (/^https:\/\/[^\s/?#]+(\/\S*)?$/.test(w) || /^http:\/\/(127\.0\.0\.1|localhost):\d{2,5}(\/\S*)?$/.test(w)) ? w : undefined;
}

export function sourceFrom(env: { supabaseUrl?: string; configUrl?: string; anonKey?: string; webAppUrl?: string }): LibrarySource {
  return { builtIn: builtInFrom(env.supabaseUrl, env.configUrl), build: buildTimeConnection(env.supabaseUrl, env.anonKey), webAppUrl: webAppFrom(env.webAppUrl) };
}

/**
 * From build-time env: .env.production sets WXT_SUPABASE_URL, WXT_CONFIG_URL and WXT_WEB_APP_URL (public values only).
 * WXT_SUPABASE_ANON_KEY is only ever set for local test builds; production builds fetch the key at run time.
 */
export const SOURCE: LibrarySource = sourceFrom({
  supabaseUrl: import.meta.env.WXT_SUPABASE_URL, configUrl: import.meta.env.WXT_CONFIG_URL,
  anonKey: import.meta.env.WXT_SUPABASE_ANON_KEY, webAppUrl: import.meta.env.WXT_WEB_APP_URL,
});
