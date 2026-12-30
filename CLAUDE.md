# Video Library: notes for Claude Code

A free, personal tool for saving and sharing competitor videos (TikTok, Instagram Reels, YouTube and Shorts),
creators, hooks, formats and TikTok Shop products in libraries shared by 2-3 friends.
Not for sale. Everything must stay on free tiers and free / open-source tools.

Current version: see `package.json` (`version`). Full history: `docs/CHANGELOG.md`.
First-time setup on a new computer: `docs/GETTING-STARTED.md`.

## Layout
- `apps/extension`: Chrome extension (WXT, Manifest V3, React). Content scripts per site in `entrypoints/`
  (`video.content.ts` = Save / Tag & note / Products buttons, `feed.content.ts` = passive TikTok / Instagram feed reader,
  `profile` code in `lib/`), popup, options page, background worker. Fixed extension ID comes from the `key` in the manifest:
  `aimilfijkimeccbcamhalplfhclaeehb` (do not change the key, Google sign-in redirects depend on it).
- `apps/web`: React 19 + Vite installable web app (PWA, hash routes like `#/library`, `#/accounts`, `#/week`).
  `public/sw.js` is the service worker: bump its `CACHE` name when caching rules change.
- `apps/android`: native Android app (Share targets, floating icon with auto scroll, Download, Quick Settings tiles). Plain Java,
  built by `build.sh` without Gradle. `page/grab.ts` becomes `assets/grab.js`, which runs in the video's own page. `docker/check.sh`
  runs the screen tests (Robolectric), `docker/plain.sh` the rest.
- `packages/core`: shared TypeScript used by all apps (link parsing, page readers for TikTok / Instagram / YouTube,
  creator stats, product readers, formatting, error messages). Most logic and most tests live here.
- `supabase/migrations`: Postgres schema, RLS rules and RPCs, numbered `YYYYMMDDHHMMSS_vXYZ_name.sql`.
  `supabase/tests/rls_test.sql` checks the role rules. `supabase/functions`: Deno edge functions
  (`quick-save`, `enrich-video`, `track-accounts`, `telegram-webhook`, `suggest-tags`, `ai-assist`), shared code in `_shared/`.
- `workers/config`: Cloudflare Worker that serves the public Supabase URL + anon key at `/config` (so no build holds a key).
  `workers/cron`: Cloudflare Worker that calls `track-accounts` once a day at 20:00 UTC.
- `e2e/`: headless Chromium checks against a local Supabase (made-up data). `scripts/`: DB tests, bundling, packaging.
- `packaging/download.html`: the download page served at `/download`. `releases/`: every built version handed over.
- `docs/`: plan, architecture, changelog, research.

## Commands (run from the repo root)
```
npm install
npm test                         # all unit tests (core, extension, web, cron, config workers)
npm run test -w packages/core    # one workspace
./scripts/test-db.sh             # all migrations + RLS checks on a throwaway local Postgres 16
npm run build                    # extension -> apps/extension/.output/chrome-mv3, web -> apps/web/dist
npm run dev -w apps/web          # web app dev server
npm run dev -w apps/extension    # extension dev mode (WXT opens a Chrome with it loaded)
npm run typecheck -w apps/extension
scripts/bundle-functions.sh [name]   # single-file edge functions into dist-functions/ (for the dashboard editor)
scripts/package-release.sh [apk]     # all release files into release-out/<version>/
ANDROID_JAR=/path/android.jar apps/android/build.sh   # Android APK (needs JDK + Android build tools)
```

## Live services (all free tier)
- Supabase project `video-library`, ref `uscxrjuwvhhoufkdkpnf`, region eu-west-1. Auth: Google + email/password.
- Web app: https://reels-video-library.pages.dev (Cloudflare Pages project `reels-video-library`, direct upload).
  Download page: https://reels-video-library.pages.dev/download
- Config worker `video-library-config`, cron worker `video-library-cron` (Cloudflare).
- GitHub: this repo (private). Branch `function-bundles` holds single-file function builds and SQL used for dashboard deploys.

## Secrets: never in the repo
All keys live only in the Supabase dashboard (Edge Functions > Secrets) and the Cloudflare dashboard (worker variables).
Names only are listed in `supabase/functions/.env.example`, `workers/*/.dev.vars.example` and `apps/*/.env.local.example`.
- Never commit `.env`, `.env.local`, `supabase/functions/.env`, `.dev.vars`, the Android `signing.keystore`, or any token.
- `apps/*/.env.production` holds public values only (project URL, config worker URL). Never add the anon key there:
  apps fetch it at run time from the config worker. Never use the service role key outside edge functions.
- Tests and fixtures use made-up data only. No real names, emails or account data in code, tests or docs.

## How changes are made here
- Version bump on every release: root `package.json`, `apps/extension/package.json`, `apps/web/package.json`,
  `apps/android/build.sh` (`VERSION`, and `VERSION_CODE` + 1), `packaging/download.html`; add a `docs/CHANGELOG.md` entry.
- New database change = a new migration file (never edit an old one). It must be idempotent (`create or replace`,
  `if not exists`) and safe to run twice; `scripts/test-db.sh` checks that. Add RLS checks to `supabase/tests/rls_test.sql`.
- Page readers (TikTok / Instagram / YouTube DOM) live in `packages/core`, each with an HTML fixture test in `packages/core/test/fixtures`.
  Sites change their markup often: when a reader breaks, add a fixture of the new markup first, then fix.
- Read only what a page has already loaded. No crawling or scraping, no extra accounts or proxies.
  Exceptions the owner asked for, each only on the user's own press: **Download** (0.10.0) fetches the video or cover being
  watched, from addresses the page listed; **Auto scroll** (0.10.0) moves the visible page and pauses in a background tab;
  **Download all** (0.11.0) scrolls a creator's visible profile and fetches the files its own lists hold; the web app's
  **Download** and **Refresh** (0.11.0) open the picked videos or profiles one after the other in one visible window.
  **Continue** (0.15.0) goes on with a stopped download, also after Chrome was closed: offered, never started by itself.
  **Download on other sites** (0.16.0, `lib/any-video.ts`, `anywhere.ts`): only from the popup, only what the open page has loaded;
  encrypted (`#EXT-X-KEY`) and live streams are refused, never decrypted.
  **Android app** (0.19.0): Download opens the shared video's page in a visible panel (`GrabActivity`) and fetches the file it lists;
  auto scroll swipes in the open video app (`HelperService`), started from the floating icon, stopped when you leave the app.
  Never start any of them by itself or on a timer, never run them hidden, and add nothing meant to hide them from the sites or
  get past their challenge or sign-in pages. No YouTube downloads: its page lists
  no file that opens (403, checked in 0.17.1), and yt-dlp (0.17.0 only) met the "not a robot" question and can't run on phones.
- The extension also has to run in phone browsers (Vivaldi, Orion): Chrome functions they may lack get a stand-in in `lib/phone.ts`.
- Edge functions: keep shared logic in `_shared/*.ts` with vitest tests (`*.test.ts` run by the core workspace).
- Deploy order for a release: migration, then changed functions, then web, then extension / APK.
- Before calling something done: `npm test`, `./scripts/test-db.sh` (if SQL changed), `npm run build`, and check it in a real browser.

## Deploying (see docs/GETTING-STARTED.md for details)
- Migrations: Supabase dashboard SQL editor (paste and Run), or `npx supabase link --project-ref uscxrjuwvhhoufkdkpnf` then `npx supabase db push`.
- Functions: `npx supabase functions deploy <name> --project-ref uscxrjuwvhhoufkdkpnf` (keep "Verify JWT" off for
  `quick-save`, `telegram-webhook`, `track-accounts`: add `--no-verify-jwt`), or paste `dist-functions/<name>.js` in the dashboard editor.
- Web: `scripts/package-release.sh`, then upload `video-library-web-<v>.zip` in Cloudflare Pages, or
  `npx wrangler pages deploy <unzipped folder> --project-name reels-video-library`.
- Workers: `npx wrangler deploy` inside `workers/config` or `workers/cron`.

## Claude Code helpers in this repo
- `.claude/agents/`: planner, architect, code-reviewer, typescript-reviewer, database-reviewer, security-reviewer,
  tdd-guide, build-error-resolver (from ecc, MIT, see THIRD_PARTY_NOTICES.md).
- `.claude/commands/`: `/test-all`, `/new-migration`, `/release`, `/fix-reader`.
- `.claude/settings.json`: permissions only (no hooks). It blocks reading `.env` files and the keystore.
