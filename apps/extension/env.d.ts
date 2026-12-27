// Build-time values from .env.production (public only; the anon key is fetched at run time)
interface ImportMetaEnv {
  readonly WXT_SUPABASE_URL?: string;
  readonly WXT_CONFIG_URL?: string;
  readonly WXT_WEB_APP_URL?: string;
  /** Dev and test builds only (a local Supabase); never set in .env.production. */
  readonly WXT_SUPABASE_ANON_KEY?: string;
}
