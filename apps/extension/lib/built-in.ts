import { builtInFrom, type BuiltIn } from '@vl/core';

/**
 * The library this build connects to by itself. The project URL and the config worker address come from
 * build-time env (.env.production: WXT_SUPABASE_URL, WXT_CONFIG_URL); the public key is fetched at run time.
 * Null in dev and test builds, which show the manual form.
 */
export const BUILT_IN: (BuiltIn & { webAppUrl?: string }) | null = withWebApp(
  builtInFrom(import.meta.env.WXT_SUPABASE_URL, import.meta.env.WXT_CONFIG_URL), import.meta.env.WXT_WEB_APP_URL);

function withWebApp(b: BuiltIn | null, web: string | undefined) {
  if (!b) return null;
  const w = web?.trim().replace(/\/$/, '');
  return w && /^https:\/\/[^\s/?#]+(\/\S*)?$/.test(w) ? { ...b, webAppUrl: w } : b;
}
