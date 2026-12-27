// Builds the web app and the extension against the local Supabase for the browser tests.
// The local project URL and its public (anon) key go in at build time (VITE_SUPABASE_ANON_KEY, WXT_SUPABASE_ANON_KEY),
// so the apps skip the config worker and go straight to sign-in. These are only ever set here, for local test runs:
// .env.production never sets the key, and no real key belongs in the repo. Set E2E_SKIP_BUILD=1 to reuse the last build.
import { execSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

export function buildForLocalSupabase({ sbUrl, anon, webAppUrl = 'http://127.0.0.1:5173' }) {
  if (process.env.E2E_SKIP_BUILD === '1') return;
  if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(sbUrl)) throw new Error('The e2e builds are for a local Supabase only');
  execSync('npm run build', {
    cwd: root, stdio: 'inherit',
    env: {
      ...process.env,
      VITE_SUPABASE_URL: sbUrl, VITE_SUPABASE_ANON_KEY: anon, VITE_CONFIG_URL: 'off',
      WXT_SUPABASE_URL: sbUrl, WXT_SUPABASE_ANON_KEY: anon, WXT_CONFIG_URL: 'off', WXT_WEB_APP_URL: webAppUrl,
    },
  });
}
