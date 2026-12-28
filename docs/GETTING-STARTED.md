# Getting started on your own computer

This gets you from a fresh clone to running tests, the web app, the extension and a release.
Everything here is free. Commands are for Windows (PowerShell or Git Bash), macOS or Linux; shell scripts (`.sh`) need
Git Bash or WSL on Windows.

## 1. Tools to install
| Tool | Version used | What for |
|---|---|---|
| Git | any recent | clone and push |
| Node.js | 22 LTS (tested on 22.24) | everything in `apps/`, `packages/`, `workers/` |
| Google Chrome | current | loading and testing the extension |
| Claude Code | current | working on the repo with Claude |
| Docker Desktop | optional | a full local Supabase (`npx supabase start`) for the e2e checks |
| PostgreSQL 16 | optional | `scripts/test-db.sh` (migration + RLS tests without Docker); on Windows use WSL |
| JDK 17+ and Android build tools | optional | building the Android APK (`apps/android/build.sh`) |

The Supabase CLI and Wrangler (Cloudflare) come with `npm install` / `npx`; nothing to install globally.

## 2. Clone and install
```
git clone https://github.com/idreesd26df-crypto/video-reels-storage.git
cd video-reels-storage
npm install
npm test
```
`npm test` should pass with no setup: all tests use made-up data and no network.

Open the folder in Claude Code (`claude` in the repo folder). It reads `CLAUDE.md` first.

## 3. Run the web app locally
Against the live library (public values come from `apps/web/.env.production` and the config worker):
```
npm run dev -w apps/web          # http://localhost:5173
```
Google sign-in only redirects to addresses listed in Supabase (Authentication > URL Configuration > Redirect URLs).
To sign in with Google on localhost, add `http://localhost:5173/**` there once. Email + password works without it.

Against a local Supabase instead (Docker running):
```
npx supabase start               # prints the local API URL and anon key
cp apps/web/.env.local.example apps/web/.env.local   # then paste the LOCAL anon key into it
npm run dev -w apps/web
```

## 4. Load the extension in Chrome
```
npm run build -w apps/extension
```
Chrome > `chrome://extensions` > turn on Developer mode > Load unpacked > pick `apps/extension/.output/chrome-mv3`.
Remove any older copy first (same extension ID). After each rebuild press the reload icon on the card, then reload the
TikTok / Instagram / YouTube tab (content scripts in open tabs stop working after an extension reload).
`npm run dev -w apps/extension` gives live reload in a separate Chrome profile.

## 5. Tests and checks
```
npm test                                  # unit tests
npm run typecheck -w apps/extension
./scripts/test-db.sh                      # needs PostgreSQL 16 (set PG_BIN if not in /usr/lib/postgresql/16/bin)
```
Full browser checks with a local Supabase (Docker): see "For developers" in `README.md` (`e2e/run.mjs`, `e2e/web.mjs`, `e2e/phone.mjs`).

## 6. Change the database
1. Add a new file in `supabase/migrations/`, named with a later timestamp than the newest one. Never edit an old migration.
2. Make it safe to run twice (`create or replace`, `if not exists`, `drop trigger if exists`).
3. Add role checks to `supabase/tests/rls_test.sql` and run `./scripts/test-db.sh`.
4. Put it live (step 8).

## 7. Make a release
1. Bump the version (see the list in `CLAUDE.md`) and add a `docs/CHANGELOG.md` entry.
2. `npm test` and `npm run build`.
3. Build the APK if it changed (step 9).
4. `scripts/package-release.sh path/to/video-library-android-<v>.apk` writes everything to `release-out/<v>/`.
5. Copy that folder to `releases/v<v>/` and commit, so every version stays in the repo.

## 8. Put it live
One-time: `npx supabase login` and `npx wrangler login` (each opens your browser; you sign in yourself).

- **Migration:** `npx supabase link --project-ref uscxrjuwvhhoufkdkpnf` (asks for the database password; type it
  yourself, never save it in the repo), then `npx supabase db push`. Or paste the file into the Supabase dashboard SQL editor and Run.
- **Functions:** `npx supabase functions deploy <name> --project-ref uscxrjuwvhhoufkdkpnf`
  (`supabase/config.jsonc` already turns JWT checks off for quick-save, telegram-webhook and track-accounts).
  Or run `scripts/bundle-functions.sh <name>` and paste `dist-functions/<name>.js` into the dashboard editor.
- **Web:** upload `release-out/<v>/video-library-web-<v>.zip` in Cloudflare > Workers & Pages > reels-video-library >
  Create deployment, or unzip it and run `npx wrangler pages deploy <folder> --project-name reels-video-library`.
  If the app shows a blank page right after a deploy, reload once: the service worker (`apps/web/public/sw.js`) refetches.
- **Workers:** `cd workers/config && npx wrangler deploy` (same for `workers/cron`). Their secrets are set in the
  Cloudflare dashboard or with `npx wrangler secret put NAME`; names are in `workers/*/.dev.vars.example`.
- **Order:** migration, functions, web, then the extension and APK on the download page.

## 9. Android APK
```
ANDROID_JAR=/path/to/android-sdk/platforms/android-34/android.jar apps/android/build.sh
```
Needs a JDK plus `aapt2`, `zipalign`, `apksigner` and `d8` (Android SDK build-tools). The APK is signed with
`apps/android/signing.keystore`. That file is never in the repo. If it is missing, the script makes a new one, and phones
that have the older app must uninstall it once before installing the new build (Android refuses an update signed with
a different key). Keep your keystore backed up outside the repo.

## 10. Secrets: where each one lives
| Name | Where it is set | Used by |
|---|---|---|
| `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` | set by Supabase automatically | edge functions |
| `YOUTUBE_API_KEY` | Supabase > Edge Functions > Secrets | enrich-video, track-accounts |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | Supabase secrets | ai-assist, suggest-tags |
| `CRON_SECRET` | Supabase secrets and the cron worker (same value) | track-accounts, workers/cron |
| `APP_URL` | Supabase secrets | links in alerts |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_WEBHOOK_SECRET` | Supabase secrets (optional) | telegram-webhook, alerts |
| `IG_ACCESS_TOKEN`, `IG_USER_ID` | Supabase secrets (optional) | Instagram tracking |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Supabase secrets (optional, `node scripts/make-vapid-keys.mjs`) | push alerts |
| `SUPABASE_URL`, `ANON_KEY` | Cloudflare > video-library-config > Variables | config worker |
| `FUNCTION_URL`, `ANON_KEY`, `CRON_SECRET` | Cloudflare > video-library-cron > Variables | cron worker |
| Google sign-in client ID / secret | Supabase > Authentication > Providers > Google | sign-in |

For local runs, copy an `.example` file to its real name (`.env`, `.env.local`, `.dev.vars`); those real names are in
`.gitignore`. Never paste a real key into a tracked file, an issue or a commit message.
