// Build-time values from .env.production (public only; the anon key is fetched at run time)
interface ImportMetaEnv {
  readonly WXT_SUPABASE_URL?: string;
  readonly WXT_CONFIG_URL?: string;
  readonly WXT_WEB_APP_URL?: string;
}
