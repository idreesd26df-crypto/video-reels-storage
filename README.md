# Video Library v0.9

Save competitor videos from YouTube, Shorts, TikTok and Instagram Reels into libraries you share with friends,
then study them, track the creators and plan your own versions. Free to run: Supabase free tier, a free static
host, and free AI (Chrome's built-in AI, a free Gemini key, or Ollama on your computer).

Plan, architecture, changelog and schema notes are in [docs/](docs/README.md).

Working on the code: start with [docs/GETTING-STARTED.md](docs/GETTING-STARTED.md) and [CLAUDE.md](CLAUDE.md). Every built version is in [releases/](releases/README.md).

What's new in v0.8:
- **Hook swipe file.** Tick hooks on the Hooks page (or use everything shown) and export them grouped by hook type:
  **Copy all**, Markdown, CSV, or a printable page (save as PDF). **Suggest type** asks the server's free Gemini key for a
  hook type (one call per press, inside the daily limit of 100 tag suggestions).
- **Save idea and Week plan.** From any video: angle, product, owner, status (Idea → Scripted → Made → Posted) and a day,
  on the pipeline tables. **Week plan** shows each person's ideas by day (a list on phones) and ideas without a day.
- **Products from the page (extension).** On a TikTok video showing a TikTok Shop product, or a TikTok product page,
  **Save product** puts it in Products (name, price as shown, clean link) and links it to the video (saving the video
  first if needed). Only what the open page shows is read; nothing is fetched. The web app pastes a product by link and name.
- **Phone-first web app:** library picker on phones, 44 px tap targets, bottom-sheet dialogs, Save kept in reach.

What's new in v0.13:
- **Pipeline for bulk work.** Each idea has a type (social video, AI ad / UGC, AI film / drama, shop video) with its own
  steps, a series or campaign, a shot list with prompts for AI tools, and how it did once posted. **Add many** makes up to
  200 ideas at once; **Channels** shows which of your own accounts
  needs videos; **Select** changes many; **Next step** groups ideas by the job they need; **Results** ranks them.
- **Team.** Access per person (Manager, Editor, Team member with only the parts you switch on, Viewer; pause any time),
  enforced by the database (`role_in`, `in_area`, `can_add`, `can_manage`). **Work** gives out tasks and collects the results
  by link: approve or send back. Everything says who added it.
- **Find channels** in Competitors: YouTube channels about the same thing (official search, 20 a day each).

What's new in v0.10:
- **Download** on TikTok and Instagram videos: one tap saves the video without the added watermark; the arrow next to it
  offers every quality the site has (up to 1080p), the cover at full size and the caption. Files come straight from the
  site to your computer, not through the library. YouTube is left out: it has no free, allowed way to do it.
- **Auto scroll** on TikTok, Reels, YouTube Shorts and creator profiles: set the speed, the wait after each scroll and
  whether each video plays to its end first. You start it and stop it (button or Esc).

What's new in v0.7:
- **Extension: tag while you save.** After the instant save, **+ Tag & note** on the page opens a small panel with your
  library's hook and format chips, a new-tag box, folder and note. The save never waits for it.
- **Extension: Track a creator from their profile** (YouTube channel, TikTok or Instagram profile; **Alt+Shift+T**). It goes to
  Competitors through the same official-API checks as the web app (Instagram stays on Business Discovery; nothing is scraped).
- **Extension: search your library** from the popup (titles, captions, notes, creators, tags), an **Inbox count** on the
  toolbar icon (unread alerts first), a **settings page** and a shortcut list (Alt+Shift+V popup, S save, L library, T track).
- **Android app 0.7.0:** recent saves with how each went, **Add note** right after sharing, dark mode.
- **Hooks** are real opening lines only: long YouTube videos use their title (or a kept AI hook), never a description line;
  Shorts, TikToks and Reels use the caption's first sentence only when it reads like a hook.
- **Shorts** are told apart by the player's shape (YouTube's own answer), not by length: a 19-second horizontal clip is a video.
- **Faster web app:** each page downloads when first opened (initial JavaScript 768 KB to 473 KB).

What's new in v0.4 (phones):
- **Phone app**: the web app installs on Android, iPhone and computers. A bottom tab bar on phones: Inbox, Library, Save, Alerts, More.
- **Save from the Share menu**: on Android the installed app shows up in every app's Share menu; on iPhone a Shortcut you make once does the same.
- **Save without the Share menu**: copy a link and tap **Paste copied link**; on iPhone double-tap the back of the phone (Back Tap) or press the Action button; on Android tap a Quick Settings tile (optional Android app); send it to the **Telegram bot**; save to an unlisted **YouTube playlist** (imported daily); or **import** your TikTok favourites and Instagram saved posts from their data downloads.
- **Inbox**: every phone save lands here. Swipe right to file it in a folder, left to archive, up to add it to the pipeline, or tag several at once. Saving a video that's already there says who saved it.
- **AI tag suggestions** from one free Gemini key on the server, so friends need no key of their own.
- **Push alerts** for outliers (and, if you want, friends' saves) with a count on the app icon; **voice notes** on videos; **offline saving**; a **friend activity** feed; **study mode** (full-screen vertical scroll through a folder with hooks and notes on top).

What's in v0.3:
- **YouTube @name links**: track a channel by pasting `youtube.com/@name` (or an old `/user/` link). It finds the channel and merges it with the same channel if you already saved its videos.
- **Instagram profile tracking**: Business and Creator accounts are checked once a day through Instagram's official free API (Business Discovery): followers, recent Reels and their views, with the same outlier alerts.
- **Google sign-in** in the web app and the extension, next to email and password.
- The Competitors page shows when each account was last checked and what went wrong, with a **Check now** button.

What's in v0.2:
- **Save** from the on-page button, the toolbar popup (tags, folder, notes), right-click, or **Alt+Shift+S**. Saves made offline send later.
- **Library** web app: search, filters (platform, format, tag, folder, product), sort by views, likes or biggest outliers, live updates when a friend saves.
- **Video panel**: tags (yours and AI-suggested, shown dashed), notes, folder, linked products, comments, add to pipeline, delete.
- **AI breakdown**: hook, structure, call to action and why it worked, from the caption, title and YouTube captions. Free providers, tried in your order.
- **Shared libraries**: invite links (editor or viewer, one use, 7 days), change roles, remove people, leave, rename, delete. Viewers can browse and comment.
- **Competitors and outlier alerts**: track YouTube channels (checked daily) and TikTok profiles (updated when anyone in the library opens the profile with the extension). A post with 3x (your choice) the creator's usual views raises an alert in the web app, the extension badge, a Chrome notification, and optionally Telegram.
- **Products**: TikTok Shop and affiliate products with price, commission and what you earn per sale; link them to videos and filter by them.
- **Pipeline and calendar**: a drag-and-drop board from saved idea to posted, with due dates, owners and a month calendar.
- Light and dark themes (follows your system, or pick one in Settings).

## Set up your own copy (about 30 minutes, all free)

### 1. Make the database (Supabase)
1. Create a free project at supabase.com.
2. Open **SQL Editor**. Paste and **Run** each file in `supabase/migrations/`, one at a time, in this order:
   `20261224000001_core.sql`, `20261225000002_phases_2_to_5.sql`, `20261225000003_realtime_more.sql`, `20261225000004_v03.sql`, `20261227000005_v04_mobile.sql`, `20261228000006_v06_creator_tools.sql`, `20261229000007_v07_format_check.sql`, `20261230000008_v08_ideas_products.sql`, `20261231000009_v082_resave.sql`, `20261231000010_v084_product_source.sql`, `20270101000011_v090_creator_stats.sql`, then `20270102000012_v091_alert_limits.sql`.
   (Coming from v0.9.0: run only `20270102000012_v091_alert_limits.sql`. From v0.8.4: the last two. From v0.8.2 or v0.8.3: the last three. From v0.8.0 or v0.8.1: the last four. From v0.7: the last five. From v0.6: the last six. From v0.4 or v0.5: the last seven. From v0.3: the last eight. From v0.2: the last nine.)
3. **Authentication > Sign In / Providers**: Email is on. To let friends in without a confirmation email, turn off **Confirm email**.
4. **Project Settings > API**: copy the **Project URL** and the **anon public** key. The apps never ask anyone for them: the Project URL is built into
   each app and the key is served by a small config worker (see **Built-in library** below). Set that up, then build the apps.

### 2. Load the extension in Chrome
1. Unzip `video-library-extension-0.19.0.zip` into a folder you will keep.
2. Go to `chrome://extensions`, turn on **Developer mode**, press **Load unpacked**, pick that folder.
   (Updating: replace the folder's files and press the reload icon. v0.3 has a fixed extension ID, `aimilfijkimeccbcamhalplfhclaeehb`, so Chrome may show it as a new extension: remove the old one, load this one, and sign in again. Your library is safe in Supabase.)
3. Click the icon and sign in with **Continue with Google**, or with an email and password (**New here? Create an account** the first time). There is nothing to paste.

### 3. Put the web app online
Upload the contents of `video-library-web-0.19.0.zip` to a static host with an https address, for example Cloudflare Pages
(**Workers & Pages > Create > Pages > Upload assets**). Open it and sign in with Google or email and password.
The extension's "Open in library" links use the web app address built into it (`WXT_WEB_APP_URL`); change it in the extension's **Settings** tab if yours differs.
Invite friends from the web app's **Members** page: create a link and send it to them yourself. They open it and sign in with Google or email, or create an account.

### 4. AI breakdowns (pick any, all free)
- **Chrome built-in AI**: works in the extension when your Chrome has Gemini Nano (a recent Chrome on a computer that supports it). Nothing to set up.
- **Gemini key**: get a free key at aistudio.google.com and paste it in Settings (web app and extension each keep their own copy, on that computer only; it is never saved to the shared library). The model used is `gemini-3.5-flash-lite` (new keys no longer get `gemini-2.5-flash`).
- **Ollama**: install Ollama, run `ollama pull llama3.2`, and start it with web access allowed:
  `OLLAMA_ORIGINS="chrome-extension://*,https://YOUR-WEB-APP-ADDRESS" ollama serve`. Put `http://localhost:11434` in Settings; the extension asks once for permission.

### 5. YouTube details and daily competitor tracking (optional)
1. In Google Cloud Console, enable **YouTube Data API v3** and create an **API key** (free quota is plenty for a few dozen channels).
2. With Node.js installed, in this folder:
   ```
   npx supabase login
   npx supabase link --project-ref YOUR-PROJECT-REF
   npx supabase secrets set YOUTUBE_API_KEY=YOUR-KEY CRON_SECRET=ANY-LONG-RANDOM-TEXT
   npx supabase functions deploy enrich-video
   npx supabase functions deploy track-accounts --no-verify-jwt
   npx supabase functions deploy quick-save --no-verify-jwt
   npx supabase functions deploy suggest-tags
   npx supabase functions deploy ai-assist
   ```
   `quick-save` is how phones save (it checks the member's login or a save key itself, hence `--no-verify-jwt`).
3. Daily run (Cloudflare Workers free plan), in `workers/cron`:
   ```
   npx wrangler login
   npx wrangler secret put FUNCTION_URL   # https://YOUR-PROJECT-REF.supabase.co/functions/v1/track-accounts
   npx wrangler secret put ANON_KEY       # the anon public key
   npx wrangler secret put CRON_SECRET    # the same text as above
   npx wrangler deploy
   ```
   It runs once a day at 20:00 UTC. Track channels on the web app's **Competitors** page by pasting a `youtube.com/@name` or `youtube.com/channel/UC…` link.

### 6. Telegram alerts (optional)
1. In Telegram, message **@BotFather**, send `/newbot`, and copy the bot token.
2. `npx supabase secrets set TELEGRAM_BOT_TOKEN=THE-TOKEN`
3. Each person who wants alerts opens the bot and presses **Start**, finds their chat id (for example by messaging **@userinfobot**), and puts it in the web app under **Settings > Profile**.
Alerts are sent after the daily run.

### 7. Instagram tracking (optional, free)
Instagram only lets apps read other accounts through its official Graph API, from your own Business or Creator account, and only for other Business or Creator accounts (most brands and creators who sell are). Personal accounts can't be tracked this way, and this app doesn't scrape Instagram.
1. In the Instagram app, switch your account to **Professional** (Creator or Business) and link it to a **Facebook Page** (Instagram: Settings > Account type and tools; or from the Page's settings).
2. At developers.facebook.com, **Create app** (type **Business**), and add the **Instagram** product with **Facebook Login** (the "Instagram API with Facebook Login" setup). The app can usually stay in development mode: you are its admin, and Meta lets admins use their own app without App Review. If Meta asks for review anyway, that step is theirs to approve.
3. Open **Tools > Graph API Explorer**, pick your app, press **Generate Access Token**, and allow `instagram_basic`, `instagram_manage_insights`, `pages_show_list` and `pages_read_engagement` for your Page.
4. In the Explorer, run `me/accounts?fields=instagram_business_account` and copy the `instagram_business_account` id (a long number). That is your IG user ID.
5. Open **Tools > Access Token Debugger**, paste the token, and press **Extend Access Token** to get one that lasts about 60 days.
6. `npx supabase secrets set IG_USER_ID=THE-ID IG_ACCESS_TOKEN=THE-LONG-TOKEN` and deploy again: `npx supabase functions deploy enrich-video` and `npx supabase functions deploy track-accounts`.
7. On **Competitors**, paste `instagram.com/username`. The app checks it at once; a personal account shows "Not found as a Business or Creator account".
Renew the token every 60 days (repeat steps 3, 5 and 6). When it expires, the Competitors page says so on each Instagram account.

### 8. Google sign-in (optional, free)
1. At console.cloud.google.com, create a project. Open **APIs & Services > OAuth consent screen**: choose **External**, fill in the app name and your email, and add yourself and your friends as **test users** (in testing mode, up to 100 people can sign in without Google's review).
2. **APIs & Services > Credentials > Create credentials > OAuth client ID**, type **Web application**. Under **Authorized redirect URIs**, add `https://YOUR-PROJECT-REF.supabase.co/auth/v1/callback`. Copy the client ID and secret.
3. In Supabase: **Authentication > Sign In / Providers > Google**: turn it on and paste the client ID and secret.
4. **Authentication > URL Configuration > Redirect URLs**: add your web app's address with `/**` at the end (for example `https://your-library.pages.dev/**`) and the extension's address `https://aimilfijkimeccbcamhalplfhclaeehb.chromiumapp.org/**`.
5. "Continue with Google" now shows in the web app and the extension. If someone already has a confirmed email account with the same Gmail address, Supabase normally links the two into one account.

### 9. Phone app and saving from phones
1. Open the web app on the phone. **Android (Chrome):** menu, **Install app**. **iPhone (Safari):** Share, **Add to Home Screen**.
2. In the app open **More > Save from your phone**. It walks through each way, with your save address filled in:
   - **iPhone:** make a save key in **Settings > Save keys**, then build one Shortcut (Share menu, AssistiveTouch, Back Tap or the Action button). Apple only imports Shortcut files that were shared through iCloud, so you build them from the steps (about 5 minutes).
   - **Android:** the installed app is already in the Share menu. For one-tap saving, downloads, a floating icon with auto scroll and Quick Settings tiles, install `video-library-android-0.19.0.apk` (Android asks once to allow installs from Chrome or Files), open it, press **Connect this phone**, and press **Connect** in the library that opens.
3. **YouTube playlist import** (library owner): in **Settings**, paste a playlist link. Make the playlist Unlisted in YouTube; Watch Later can't be read.
4. **Import** (More > Import): pick the .zip from TikTok's **Download your data** or Instagram's **Download your information** (JSON format). It is read on the device; only video links are sent.

### 10. Push alerts and AI tag suggestions (optional, free)
1. Run `node scripts/make-vapid-keys.mjs` and run the command it prints (put your email in it). Also `npx supabase secrets set APP_URL=https://YOUR-WEB-APP-ADDRESS/`.
2. For tag suggestions, make a free key at aistudio.google.com and `npx supabase secrets set GEMINI_API_KEY=THE-KEY`. The default model is `gemini-3.5-flash-lite`; set `GEMINI_MODEL` to use another.
3. Deploy again: `npx supabase functions deploy track-accounts --no-verify-jwt`, `quick-save --no-verify-jwt`, `enrich-video` and `suggest-tags`.
4. Each person turns on alerts in **Settings > Push alerts on this device**. On iPhone this works from the Home Screen app, iOS 16.4 or later.

### 11. Telegram bot for saving (optional, free)
Uses the bot from step 6.
1. `npx supabase secrets set TELEGRAM_WEBHOOK_SECRET=ANY-LONG-TEXT TELEGRAM_BOT_USERNAME=YourBotName` (the secret may use only letters, digits, `_` and `-`).
2. `npx supabase functions deploy telegram-webhook --no-verify-jwt`
3. Tell Telegram where to send messages (one time, in a browser or terminal):
   `https://api.telegram.org/botTHE-TOKEN/setWebhook?url=https://YOUR-PROJECT-REF.supabase.co/functions/v1/telegram-webhook&secret_token=THE-SAME-SECRET`
4. Each person taps **Settings > Link Telegram** and sends the code to the bot. After that, any video link sent or shared to the bot is saved, with tag buttons in the reply. Linking also sends that person's outlier alerts to the same chat.

## Limits to know
- Phone saves carry only the link. YouTube details come from the YouTube API; TikTok's title and creator come from TikTok's free oEmbed; Instagram Reels saved from a phone show only their link until someone opens them with the extension. View counts for TikTok and Instagram still come from the extension.
- The extension's own buttons on a phone need a browser that takes extensions (Vivaldi on Android, Orion on iPhone, a beta); steps on `/download`.
- iPhone gets the Home Screen web app plus Shortcuts, not an App Store app: publishing a native iPhone app needs Apple's paid developer program, which breaks the free rule.
- Saves made with no connection go out the next time the app is open and online (not in the background).
- The Android app is installed outside the Play Store. Google plans developer checks for such apps from 2027 (a free account covers a small group of devices); if it stops installing, the installable web app still works. Each build is signed with a key made on the computer that built it, so a newer build from another computer needs the old app removed first (then paste the save key again).
- Instagram's data download may not include links for saved posts; the importer reads whatever post links it finds.
- TikTok and Instagram numbers come from the page you are looking at when you save or open a profile. Nothing crawls those sites in the background; Auto scroll moves only the page you are looking at, while you have it on.
- Instagram tracking works only for Business and Creator accounts, needs your own Professional account and a token you renew every 60 days, and keeps Reels and videos only (not photos). Instagram's API may not give view counts for every post; posts without views can't raise an alert.
- YouTube `/c/` custom links can't be looked up by the API; open the channel and copy its `@name` link instead.
- TikTok has no free official API for other people's accounts, so TikTok numbers still come from the page you are viewing.
- AI breakdowns read words (caption, title, YouTube captions), not the video picture or TikTok audio.
- "Usual views" needs at least 5 earlier posts of the same format from that creator before alerts start.

## For developers
```
npm install
npm test                      # core (readers, AI, maths), extension, web, cron and config workers
./scripts/test-db.sh          # all migrations + role rules on a throwaway local Postgres 16
npm run build                 # extension (apps/extension/.output/chrome-mv3) and web (apps/web/dist)
```
Full local checks (Docker): `npx supabase start`, then `node scripts/mock-youtube.mjs &`,
`MOCK_YOUTUBE=1 node --test scripts/integration.test.mjs`, `node e2e/run.mjs` (extension in Chromium) and
`node e2e/web.mjs` (web app with screenshots in light and dark) and `node e2e/phone.mjs` (phone-size screens: Share,
paste, Inbox swiping, offline saving, import, settings). Each e2e script first builds the web app and extension against the
local Supabase (`e2e/build-local.mjs`): `VITE_SUPABASE_URL` / `WXT_SUPABASE_URL` set to `http://127.0.0.1:54321` and
`VITE_SUPABASE_ANON_KEY` / `WXT_SUPABASE_ANON_KEY` set to the local anon key (from `SUPABASE_ANON_KEY` or `.env.local`), so
the apps skip the config worker and open on sign-in. Those two key variables are for local test and dev builds only: they are
never set in `.env.production`, and no real key goes in the repo. `E2E_SKIP_BUILD=1` reuses the last build. Run `npm run build`
again afterwards for a production build.
Android app: `ANDROID_JAR=path/to/android.jar apps/android/build.sh` (`SUPABASE_URL= CONFIG_URL=` gives a build with no save address).
Its screens are checked on Android 14's own code, with Docker only: see the first lines of `apps/android/docker/check.sh`.
The web app in Safari's engine, as on an iPhone: `npx playwright-core install webkit`, then `WEBKIT=1 ONLY=phone,small-phone node e2e/render-v09.mjs`.
All tests use made-up data only.

## Built-in library (since v0.4.2)
Every build talks to one library only, so nobody pastes a Project URL or key, and there is no connect form:
- The **project URL** is public and set at build time: `apps/web/.env.production` (`VITE_SUPABASE_URL`),
  `apps/extension/.env.production` (`WXT_SUPABASE_URL`, plus `WXT_WEB_APP_URL`) and `apps/android/build.sh` (`SUPABASE_URL`).
- The **public (anon) key** is never in the repo or a build. A tiny Cloudflare Worker, `workers/config`, serves
  `{"supabaseUrl", "anonKey"}` at `/config` (address in `VITE_CONFIG_URL` / `WXT_CONFIG_URL` / `CONFIG_URL`).
  Set it up once: **Workers & Pages > Create > Worker**, name it `video-library-config`, paste the single-file build of
  `workers/config/src/index.ts`, then under **Settings > Variables and Secrets** add `SUPABASE_URL` (your Project URL) and
  `ANON_KEY` (the **anon public** key, never the service role key). Opening `/config` should show both; until then it answers
  `503 {"error":"not configured"}` and the apps show "Couldn't reach Video Library. Check your connection." with **Try again**.
- Each app accepts a fetched key only when `supabaseUrl` equals its built-in URL exactly and the key looks like a public key
  (a JWT or `sb_publishable_…`), then keeps it on the device so later starts need no network.
- After that the web app and extension open straight on sign-in: **Continue with Google**, or email and password
  (sign in or create an account). Invite links carry only the invite code; older links with a `?c=` part still work (that part
  is ignored and removed from the address).
- Your own copy: put your Project URL and config worker address in `apps/web/.env.production`, `apps/extension/.env.production`
  (also `WXT_WEB_APP_URL`) and the `SUPABASE_URL` / `CONFIG_URL` defaults in `apps/android/build.sh`, then build.

## Fixes from live testing (v0.9.1)
- **Busy AI** (`supabase/functions/_shared/gemini.ts`): `askGemini` retries 429/500/502/503/504 and network failures up
  to 3 times (0.8 s, 2 s, 4 s, up to 25% jitter; `Retry-After` honoured; at most 10 s of waiting in all, so the function
  stays inside its time limit; a timeout isn't retried). Still busy: `{ code: 'ai_busy', note: 'The AI is busy right
  now. Try again in a minute.' }`, sent by `ai-assist` (HTTP 503) and `suggest-tags`. The web app maps that code, and any
  raw "Gemini answered 429/5xx" or "model is overloaded", to the same sentence (`aiErrorMessage` in
  `packages/core/src/errors.ts`; `friendlyError` does too).
- **Alert limits** (migration 12, `20270102000012_v091_alert_limits.sql`): the outlier trigger alerts only when the
  creator already had 5 or more videos with readings from an earlier run (`account_has_baseline`), only for videos
  published (or first seen, without a date) in the last 14 days, and at most 3 new alerts per creator per run. The two
  scans (`upsert_tracked_videos` for the daily run and Check now, `record_creator_stats` for the extension) hold the
  trigger back (`vl.defer_alerts`) and call `pick_scan_alerts(accounts)` at the end, which picks the best 3 by ratio.
  Existing alerts are kept. Tested on local Postgres (`scripts/test-db.sh`).
- **Engagement %** (`percent` in `creator-stats.ts`): ≥1% one decimal, 0.1–1% two decimals, <0.1% two significant
  digits, 0 → "0%", unknown → "—".
- **Instagram counts** (`readInstagramCreator`): header text is read piece by piece (no `li` needed), numbers before
  posts / followers / following in any case of k/m/b, exact followers from the `title`, and missing ones from the page
  description when it is this profile's (`og:url`, else "(@name)" in the description).
- **Page buttons beside TikTok's comments** (`avoidSidePanel`, `sidePanels` in `apps/extension/lib/placement.ts`): a
  right-side column over the bottom-right corner (found by TikTok's `data-e2e` comment names and by what is under the
  corner) moves the button stack left of it through `--vl-right` / `--vl-left`.
- **Products once** (`page-products.ts`): `cleanProductTitle` drops web addresses, stock words and the shop's name from
  names; `cleanProductUrl` drops srsltid, gbraid, wbraid, gad_source, `_gl`, `fp=ggl`, `source=shoppingads` and the
  like; entries with the same page or name (or a link-less one whose name starts another's) are merged.
- **Week plan**: names wrap (`.week-name`) in a 128–168 px column.
- Render check: `ICU_DATA=… CHROME=/path/to/chrome node e2e/render-v091.mjs` (the built extension on made-up TikTok video,
  Instagram reel and profile pages: buttons beside the comments panel, unchanged on a reel window, the 2026 Instagram
  header's counts); `e2e/render-v08.mjs` now also checks a long name on the Week plan.
- Deploy: migration 12; functions `ai-assist` and `suggest-tags`; the web build; the extension. Android 0.9.1 (code 13)
  has no code changes.

## Creator stats and sorting (v0.9.0)
- **Reading what the page shows** (`packages/core/src/creator-stats.ts`, no fetching): `readTikTokCreator` reads TikTok's
  `__UNIVERSAL_DATA_FOR_REHYDRATION__` → `webapp.user-detail.userInfo` (`stats`/`statsV2`: followerCount, followingCount,
  heartCount, videoCount; only when `user.uniqueId` is the open profile) with the header as fallback;
  `readInstagramCreator` reads the profile header ("32,325 posts 266m followers", exact followers from its `title`) or the
  page description when `og:url` is this profile; `readTikTokTiles` / `readInstagramTiles` read the grid tiles (views on
  TikTok tiles and on Instagram's Reels tab). `parseCompactCount` reads "4.2m", "1.2M views", "12,345", "4,2M".
- **The page's own lists** (`apps/extension/entrypoints/feed.content.ts`, `lib/feed-hook.ts`): a MAIN-world script at
  `document_start` wraps `fetch` and `XMLHttpRequest` and reads a copy of the answers the page itself asked for
  (TikTok `/api/post/item_list`; Instagram GraphQL / clips / feed lists, only while a profile is open) with
  `parseTikTokItemList` / `parseInstagramFeed`. It never sends, repeats or schedules a request, never scrolls and never
  reloads; it posts only parsed ids and numbers to the page script, which checks them again (`FeedStore`). If the
  extension was loaded after the page, likes and comments appear once the page loads more as you scroll (or after a reload you do).
- **Extension UI** (`lib/creator-panel.ts`): on profiles the page button shows only the Track pill and **Creator stats &
  sort** (the shadow root now has `[hidden] { display: none !important }`: the buttons' own `display` used to beat the
  hidden attribute, which showed "+ Tag & note" on profiles). The panel shows the totals with "—" and a reason where
  unknown, "N videos loaded — scroll the page to load more", a table sortable by views, likes, comments, shares, saves,
  engagement % and date (most or fewest first, unknown always last), a minimum-views filter, and **Save selected to
  Inbox**, **Save top 10**, **Send stats to Competitors** (one `creator-send` message → one `record_creator_stats` call).
  YouTube channel pages show what the library has from the YouTube Data API (`creator-info`) with **Check now**. The popup's
  profile card shows the same totals and **Sort videos on the page**. `profilePage` / `parseAccountLink` treat
  `/<name>/reels/`, `/<name>/tagged/` … as profiles; a code after `reel/`, `reels/`, `p/` or `tv/` is a video.
- **Database** (migration 11): `accounts.followers, following, total_likes, video_count, total_views, stats_source,
  stats_checked_at, uploads_scanned_at`; `account_snapshots` gets the same counts; `video_stats.saves`; `videos.views,
  likes, comments, shares, saves, counts_source, counts_checked_at` kept by the `keep_latest_counts` trigger (an API answer
  is taken as is; a page reading never replaces a known number with an unknown one). `record_creator_stats(p)` (security
  invoker, can_write) stores totals and up to 300 loaded videos as tracked rows (links built from handle and id) and moves
  only `save_ids` to the Inbox; `only_tracked` skips creators nobody tracks (the automatic send on profile visits).
  `creator_top_videos(lib, n)` gives each creator's top and lowest videos by views. `upsert_tracked_videos` and
  `expire_old_youtube_stats` are for the service key only.
- **Server** (`_shared/creator.ts`, `_shared/creator-run.ts`): a tracked YouTube channel costs `channels.list` (1 unit)
  plus the uploads playlist and `videos.list` (1 unit per 50 each): the newest 200 once a week (9 units), the newest
  `post_limit` other days (3 units). `search.list` is never used. Instagram's Business Discovery call adds `media_count`.
  The daily run refreshes YouTube numbers 25+ days old (`videos.list` statistics, 1 unit per 50, up to 500 a day) and then
  drops YouTube API numbers older than 30 days (YouTube API policy). "Check now" (`enrich-video` with `accountId`) reads
  the channel the same way, totals only when pressed again within 10 minutes.
- **Web app:** Library orders (newest/oldest, most/fewest views and likes, most comments, engagement %, outlier score;
  unknown last) and a YouTube Shorts filter; Competitors cards with totals, source and time, Top 5 / Lowest 5; a creator's
  page (`#/accounts/<id>`) with every known video sortable either way. Engagement and anything added up are labelled
  "calculated by Video Library". Before migration 11 the Competitors page falls back to followers only.
- Free data limits: TikTok has no free API for other creators (page only, no total views); Instagram's API gives views
  for Reels only and no account totals of likes or views, and only for Business/Creator accounts; YouTube rounds
  subscribers, hides them when the owner does, and has no shares or saves.
- Deploy: migration `20270101000011_v090_creator_stats.sql`; functions `enrich-video` and `track-accounts`; the web build;
  the extension (new page-world script, so reload open TikTok and Instagram tabs). Android 0.9.0 (code 12) has no code
  changes (same signing key).

## Products from YouTube and Instagram, and fixes (v0.8.4)
- **Reading products from the page** (`packages/core/src/page-products.ts`): `readYouTubeProducts` reads the product shelf,
  the "View products" list and the Shorts product panel (several fallbacks: `ytd-merch-shelf-item-renderer`,
  `ytd-product-list-item-renderer`, `yt-product-list-item-view-model` and class names with product-list-item, price,
  merchant), and shop links in the description (`looksLikeShopLink`: known shops and shorteners, Shopify `/products/`,
  Amazon `/dp/`, eBay `/itm/`, Etsy `/listing/`; never the video sites, social profiles or link pages), named by their
  line. On a watch page it reads only once `ytd-watch-flexy[video-id]` shows the video in the address.
  `readInstagramProducts` reads only inside an open dialog or product sheet (product pages `/shopping/product/<id>/` and
  shop links). `unwrapRedirect` reads `youtube.com/redirect?q=` and `l.instagram.com/?u=` from their own address. Nothing
  is fetched. Tests use made-up HTML fixtures in `packages/core/test/fixtures/` (`youtube-products.html`,
  `youtube-shorts-products.html`, `instagram-products.html`).
- **Extension:** the page button shows **Products (N)** (YouTube, Instagram, TikTok with several) and opens a tick list
  (`openPickPanel` in `apps/extension/lib/product-page.ts`) with Save N, Look again and Add product by hand. The popup's
  Products section asks the page (`read-products`). `save-products` saves the video once, then each product
  (`Service.saveProducts`); `save-product` is kept for TikTok's one-click button.
- **Database** (migration 10): `products.source_video_id` (same library only, enforced by a trigger that runs as the
  member) and `products.source`; `save_product` sets them; `save_link_core` answers "saved" for the same save sent twice
  (same `client_id`) and adds `needs_details`.
- **Saves:** the web outbox leases a new save to the tab that adds it, so another open tab never sends it too; a late
  "exists" never replaces "saved" for the same save. Details are asked for when `needs_details` is true. `enrich-video`'s
  TikTok lookup (`tiktokOembed` in `_shared/enrich-run.ts`) is tested with a mocked fetch.
- **Titles** (`supabase/functions/_shared/titles.ts`): `tidyTitle`, `tidyHashtags`, `cutText` and `stripTrailingTags`,
  used by the page reader, `enrich-video` and every place that shortens a title.
- **Accounts:** `savingLine` (core) gives "Saving to <library> · signed in as <name> (Google)" in the popup, the web
  sidebar and the Save page; the provider comes from the login's `app_metadata.provider`.
- Not possible with official data: the YouTube Data API has no product data; Instagram's Graph API only returns product
  tags for the connected account's own media.
- Deploy: migration `20261231000010_v084_product_source.sql`; functions `quick-save`, `enrich-video`, `track-accounts`,
  `telegram-webhook`; the web build; the extension. Android 0.8.4 (code 11) has no code changes (same signing key).

## Faster saving on the Save page (v0.8.3, web app only)
- **Full video links go straight to the database.** The Save page reads the link in the browser with the same reader the
  server uses (`supabase/functions/_shared/links.ts`) and calls the logged-in `save_link(p)` (migration 5) through the
  database API: one round trip to a server that is always running. It used to POST every save to the `quick-save` Edge
  Function, which can take 1 to 3 seconds to start when it hasn't run for a while, before the answer came back.
  YouTube watch, Shorts, youtu.be and live links, TikTok `/video/` links and Instagram `/reel/` and `/p/` links go this
  way. Share links (`vm.tiktok.com`, `vt.tiktok.com`, `tiktok.com/t/`, `instagram.com/share/`) must be opened by the server
  first and still go through `quick-save`, as do imports, the Android app, Shortcuts and Telegram.
- Both ways send the same payload, built by `buildSavePayload` in `supabase/functions/_shared/save-payload.ts`
  (platform, platform_id, format, url, library_id, folder_id, client_id, notes, saved_via, inbox, tags), and show the
  same words (`saveMessage`). With no library chosen, the server saves to the current library (`profiles.default_library_id`).
- After a new save the browser asks `enrich-video` for the title, thumbnail and views (and friends' push alerts) without
  anyone waiting; a failed ask is tried once more 20 s later. If a database has no `save_link` yet, the save goes through
  `quick-save` instead.
- The row shows **Saving…** with the platform and the video's ID the moment Save is pressed, then the library's answer;
  the button says Saving… and then Saved (or "Will send by itself" with no connection; the outbox keeps saves offline as
  before). Development builds log the time from the press to the answer (`console.debug`, `[save] rpc saved in … ms`).
- Saves use the stored login when it is good for another 30 s instead of waiting for supabase-js's lock; the app opens
  with a stored login that is good for another minute and with the last library list read on this browser (kept per
  account in `vl-libraries-cache`, cleared on sign-out) while both are checked again in the background.
- `quick-save` now tells browsers to remember its CORS preflight for 2 hours (`Access-Control-Max-Age: 7200`), so share
  links don't pay an extra round trip each time.
- Deploy: upload the web build. `quick-save.js` (0.8.3) includes the 0.8.2 change (whoami) plus the preflight header; if
  0.8.2's `20261231000009_v082_resave.sql` and `quick-save` aren't deployed yet, do those first. No new migration.

## Accounts and fixes from real use (v0.8.2)
- **Extension accounts:** the popup's round account button (and the Settings tab and options page) shows the display name
  (from `profiles.display_name`, read again every 10 minutes) and email, with **Switch account** and **Sign out**. Sign-out
  is `scope: 'local'` (only this browser; the default revoked every device's login and did nothing offline) and removes the
  stored login even when the library can't be reached. It drops everything cached for the account: libraries, "already
  saved" answers, folders and tags, the popup's picked library, `defaultLibraryId`, pending details requests, TikTok profile
  snapshot times and the notified-alerts list; the badge is cleared and open tabs reset their page button (they watch
  `vl-account`). The same happens when supabase-js reports `SIGNED_OUT` (a login that can't be renewed), and the sign-in
  screen then says the sign-in ran out. Google sign-in passes `prompt=select_account`, so Switch account can pick another
  Google account (chrome.identity otherwise signs the last one straight back in).
- **Outbox owners:** each queued save (extension IndexedDB, web localStorage) records the member who made it and is only
  sent with that member's login; signed out, nothing is sent. Saves from before 0.8.2 go to whoever is signed in first.
  Another account's waiting saves are counted ("held") but never listed, and can be removed on a shared computer.
- **Who may send what:** the extension's background answers sign-in, sign-out, settings, AI keys and search only from its
  own pages (popup, options page); scripts inside YouTube, TikTok and Instagram may only save, look up, tag and track.
  Every message gets an answer (opening a tab that failed used to leave the caller waiting).
- **Web accounts:** **Switch account** next to Sign out (sidebar; on phones under More and at the top of Settings). Sign-out
  turns off this device's push subscription for the account, keeps unsent saves for it (asks once when some wait),
  clears its remembered choices (`vl-web-library`, `vl-save-last`, `vl-assist-last`, `vl-last-folder`, pending invite),
  signs out locally and reloads. The sign-in screen says who was signed out.
- **Android:** after a key is saved the app asks `quick-save` with `{"whoami": true}` and shows "Connected as <name>
  (a•••@example.com) · saves go to <library>". **Remove save key** (and pasting a different key while saves wait) asks
  first, then removes the key, its waiting saves and the recent list. Version 0.8.2 (code 10), same signing key.
- **Re-saving brings a video back** (`20261231000009_v082_resave.sql`): `save_video` and `save_link_core` un-archive a
  removed video and turn a tracked competitor post into a saved one (saved by the member, in the Inbox for phone saves);
  a note typed when saving again goes under the old one. The extension's "already saved" check ignores removed and
  tracked-only videos, and a save of a video the Library already showed says "Already in".
- **Plain words:** `friendlyError` (in `@vl/core`) for raw messages in the extension and in the web app's error toasts and
  sign-in form. The popup no longer waits up to 30 s offline (the stored login is read after 4 s); the web app does the same
  on start, and shows Try again instead of a spinner when the library list can't be read. Search, the toolbar count and
  Track use the account's library right after sign-in.
- Deploy: run `20261231000009_v082_resave.sql`, deploy `quick-save` (adds whoami; nothing else changes), upload the web
  build, then the extension zip and APK on `/download`.

## Fixes from real use (v0.8.1)
- **One current library:** `profiles.default_library_id` is the current library for every app. The web app opens it on
  start (else the one this browser showed last, which then becomes it) and writes it on every switch to a library the
  member can save to. The extension follows it on each popup open and save (asked at most every 15 s, 1.5 s wait, the
  last one known when offline) unless a library was picked in the popup during this browser session
  (`chrome.storage.session`). Android, Shortcuts and Telegram already used it on the server. Settings > phone still sets it.
- **Video links:** `#/video/<id>?lib=<library>` (extension popup, page button, Recent, alerts). The app switches to the
  named library, or looks up the video's library by id (RLS limits this to the member's libraries) and switches with a toast. The
  panel shows loading until the answer (it showed "This video is gone" while loading), offers **Switch to …** for a video in
  another of the member's libraries, and says not found only when it can't be seen. Live lists also reload on focus (at most every 10 s).
- **YouTube titles:** after YouTube moves to another video without a reload, the old `ytInitialPlayerResponse` is ignored
  (as before) and the title comes from the watch page itself once `ytd-watch-flexy[video-id]` names the video in the
  address (heading, else the tab title, never the Up next list; a title equal to the stale player data is never used),
  or head tags that name the video. Details requests (`enrich-video`) are written down before they are sent and sent again by
  the 1-minute timer (3 tries within an hour), so a stopped service worker no longer loses them. The popup reads the saved
  video back until its title is filled.
- **Page button:** on watch pages it sits on the player (top left, below YouTube's bar; bottom left once the player is
  scrolled away), names the video, says "Saved to <library> · Open" and opens it there. A save always reads the `v=` of
  the address at the moment of the click.
- Deploy: no migration and no function changes. Upload the web build, then the extension zip on `/download`; the APK is
  unchanged (0.8.0).

## Ideas, products and the phone pass (v0.8.0)
- **Hooks swipe file:** tick hooks (a bar appears; on phones above the tab bar), **Swipe file** groups them by first hook
  type (biggest group first, untyped last, most views first) as Copy all, Markdown (`.md`), CSV (formula-safe) or a
  printable page. **Suggest type** (per hook, or up to 10 ticked hooks) calls `suggest-tags` and offers its hook tags;
  a tap adds one as an AI tag (dashed). It stops at the daily limit.
- **Save idea** (video panel) opens the idea dialog with the title, kept AI hook (or the video's own hook), first linked
  product and you as owner filled in; ideas have an **angle** (new `pipeline_items.angle`). Stage names read Idea,
  Scripted, Made (Filmed before 0.13), Posted. **Week plan** (`#/week`): owners and editors by day, "Nobody yet" for unassigned ideas or
  people who left, previous/next week, + on each day, ideas without a day.
- **Products:** `save_product(p jsonb)` (security invoker, owners and editors only): finds the product by link (any
  case) or, without a link, by name; fills only empty price, currency, price text and shop (what someone typed is
  kept); links it to a video in the same library. The extension's content script reads TikTok Shop links on TikTok
  pages (`/view/product/ID`, `/shop/pdp/slug/ID`) and product pages (heading, or og:title only when og:url names that
  product; first price that isn't struck through). Tracking parameters are dropped; affiliate tags and `ref` stay.
  Settings has an on/off switch. The web app pastes a product by link + name (name guessed from the link's words).
- **Phone pass:** library picker at the top on phones (with more than one library) and on More; 44 px buttons, fields
  and tabs (chips 36 px with a 44 px touch area); dialogs as bottom sheets with sticky actions; sticky Save; board
  columns snap; toasts stay clear of sticky bars.
- **Fixed:** music-video labels anywhere in a title hid its hook; stale TikTok/Instagram head tags after moving to
  another video without a reload; the video panel could show the previous video after quick moves; the video panel was
  wider than a 360 px phone; the swipe file sheet clashed with an Inbox class; Android queued non-video shares and
  refused them later; extension timers could be lost on a Chrome restart; extension settings needed a page reload.
- Deploy, in this order: run `supabase/migrations/20261230000008_v08_ideas_products.sql` (additive, safe to run twice);
  no function changes, no new secrets; then the web build, and the extension and APK on `/download`.
- Render check: `ICU_DATA=… CHROME=/path/to/chrome node e2e/render-v08.mjs` (every v0.7 check, plus the v0.8 features and
  every page at 360 and 390 px with no sideways scroll, dialogs included, and 44 px tap targets). Needs `npm run build` first.

## Extension, Android and fixes (v0.7.0)
- **Extension 0.7.0**
  - **+ Tag & note** on the page button after a save (and on videos already in the library): hook and format chips from the
    library (most used first), a new-tag box (Enter adds), folder, note. Done patches the saved video; a note goes under any
    note already there. Keys typed in the panel never reach the site's shortcuts. Esc closes, Ctrl+Enter is Done.
  - **Track** on YouTube channel, TikTok and Instagram profile pages (any channel tab): adds the creator to Competitors of the
    default library (`accounts` upsert, `tracked = true`), then asks `enrich-video` to find the channel / check the Instagram
    account once, like the web app. **Tracked in Competitors** opens the page. Shortcut Alt+Shift+T.
  - **Popup:** a Search tab (title, caption, notes, creator name or handle, tags; up to 20 newest, arrow keys and Enter open
    the web app; `/` from anywhere outside a text box), "N waiting in your Inbox" with a link, a Track card on profiles.
  - **Toolbar count:** unread alerts (red), else videos waiting in the default library's Inbox (purple). Choose alerts only,
    Inbox only or nothing in Settings.
  - **Settings page** (right-click the icon > Options): default library, toolbar count, page button extras on or off, web
    app address, AI, and every keyboard shortcut with a **Change** link to `chrome://extensions/shortcuts`.
  - The page script is 33 KB instead of 77 KB (the shared package no longer drags its validation library into it).
- **Android 0.7.0** (versionCode 8, same signing key): the main screen lists the last 20 saves with Saved / Already saved /
  Waiting to send / Refused and when (tap opens the video, Clear empties it; offline saves update once they go). Sharing
  shows a small card with the answer and **Add note** for a few seconds, then closes by itself. Follows the phone's dark theme.
- **Hooks:** one rule everywhere (Hooks page, product best hook): long YouTube videos use the title or a kept AI hook, never
  a description line; Shorts/TikTok/Reels use the caption's first sentence if it reads like a hook (3 to 30 words, mostly
  letters, no link, not a run of hashtags or mentions, no credits, "subscribe", codes or social handles), else the title.
  The same line is listed once (the version with more views) and the source reads AI breakdown, Caption opening line or
  Video title.
- **Shorts:** `videos.list` now also asks for `player` with a size, whose shape follows the video's (taller than wide is a
  Short). Length alone never makes a Short any more (it used to: up to 3 minutes counted). A watch?v= link shows as a YouTube
  video at once; the daily run rechecks 50 older Shorts a day in one API call and turns only those YouTube says are wider
  than tall back into long videos (no blind update of existing rows). Refresh details does the same for one video.
- **Web app:** pages load on demand (initial JavaScript 767,790 to 472,585 bytes; 215 KB to 136 KB gzipped; React and
  Supabase in their own cached files); a page that can't load says why and offers Reload.
- **Fixed:** Calendar Undo could fail after a second move (it guessed the version); Settings started its profile read
  during render and could stay disabled after a failed read; the alert level didn't follow changes; Import could run with
  nothing ticked; Study mode downloaded every view reading of 200 videos; the Products board scanned every link per
  product; a TikTok profile tracked with capitals never matched a visit (handles now lower-case and matched in any case);
  a note sent with a link that was already saved was dropped when the video had a note (now added under it).
- Deploy, in this order: run `supabase/migrations/20261229000007_v07_format_check.sql`; redeploy `track-accounts`,
  `enrich-video`, `quick-save` and `telegram-webhook` (single-file builds in the v0.7.0 folder; JWT settings unchanged);
  then the web build, and the extension and APK on `/download`. No new secrets.
- Render check: `ICU_DATA=… CHROME=/path/to/chrome node e2e/render-v07.mjs` (every v0.6 check, plus the new pages and the
  extension popup and settings page with `chrome.*` stubbed; made-up data only). Needs `npm run build` first.

## Creator tools and fixes (v0.6.0)
- **Hooks** (new page): every opening line the team saved, from kept AI breakdowns and the first line of captions (and long
  video titles), best performers first, with views and outlier score. Filter by hook type, format, platform or words; see
  which hook types (hook tags) get the most views; **Copy**, **Use this hook** (a new pipeline idea with the hook filled in),
  **Make my version**, and **Export CSV**.
- **Make my version** (video panel, Hooks page): the free Gemini key on the server writes three hook options, a beat-by-beat
  outline (voiceover and what's on screen), text overlays, a call to action, caption and hashtags in the saved video's format,
  for your product, niche, platform and length. **Save to pipeline** keeps it on a new Scripted idea.
- **Creator brief** (video panel): a UGC brief to send a creator (or follow for a faceless edit): persona, hook, shot list with
  timings, b-roll, call to action, do's and don'ts, deliverables. Copy or Print.
  Both use the server's key with a daily limit per person (30 scripts, 30 briefs, 100 tag suggestions); the video's text is
  fenced off as data so it can't steer the AI. New function `ai-assist`.
- **Products** is a research board: per product what a sale pays, linked videos (most viewed first), total and average views,
  number of creators, **views gained in the last 7 days** (from the readings the app keeps), the best hook, and a
  **winning angle** you write (used by Make my version and Creator brief). Sort by momentum, views, earnings or videos.
- **Competitor insights** (Competitors > Insights): posts a week, usual (middle) views, how often a post is an outlier, the
  weekday and 3-hour window whose posts do best (in your time zone), formats and top tags.
- **Pipeline and calendar:** each idea has a hook, notes, product, where it gets posted (TikTok, Reels, Shorts, YouTube) with
  a **Posted** tick per platform (the repurpose checklist), and any AI script or brief. Quick dates (Today, Tomorrow, +1 day,
  +1 week). Drag items between days on the calendar (with Undo), a + on each day, filter by platform. **Export CSV**.
- **Share a folder read-only** (Library > pick a folder > Share folder): a link for a client or a creator, no sign-in, 7/30/90
  days or until turned off, notes shown only if you choose. They see links, titles, thumbnails, views, hooks and format tags;
  never comments, voice notes, members or other folders. Only a hash of the link is stored.
- **Refresh details** on a video (panel, card button when details are missing, or several at once from the bulk bar), and the
  daily run now retries saved videos that never got a title (25 a day, 3 tries each).
- **Export CSV** of the library view (what's filtered), the pipeline and the hooks, safe to open in Excel or Google Sheets.
- **Polish:** toasts with **Undo** for archive and calendar moves, an offline bar, loading placeholders instead of spinners,
  Escape closes only the top dialog, focus returns where it was, fits 360 px phones, light and dark checked.
- **Fixed:**
  - billions showed wrong in the extension popup (no "B": 6283M) and could read wrong elsewhere; one formatter for the web
    app and the extension now gives 6.28B, 1.98B, 32.5M, 12.3K, and counts that arrive as text are read as numbers;
  - videos saved before the YouTube key existed kept only their id: Refresh details and the daily retry fill them in;
  - typing a note (or keeping an AI breakdown) in the video panel and moving to the next video with j/k saved it on the
    wrong video; the panel now starts fresh for each video;
  - a live update (a friend saving) pulled the cursor out of the comment or note you were typing;
  - Escape in a dialog opened from the video panel closed the panel too;
  - the Library fetched tracked posts with saved ones and stopped at 2,000, so busy tracked accounts pushed older saves out
    of view; tracked posts now load only when shown, each video brings only its latest readings, and a note says when the
    list is cut;
  - overdue dates used the UTC date (wrong every morning in Australia);
  - Inbox Undo after filing didn't put the video back in its folder state; arrow keys still swiped while a dialog was open;
  - the same tag could be saved twice with different capitals (Save page, bulk tag, AI suggestions);
  - Mark all read sent one request per alert (now one);
  - Settings > Profile could show an empty name (blocking Save) until a reload;
  - the AI tag button could crash on an empty answer, and gave up silently when a video had no words yet;
  - a library's owner could be changed by editing the row directly (now refused by the database);
  - enrich-video told viewers nothing useful (now a clear "you can only view this library") and reported fields it hadn't filled;
  - suggest-tags had no limit on the shared Gemini key (anyone who signs up could use it up).
- Deploy, in this order: run `supabase/migrations/20261228000006_v06_creator_tools.sql`; deploy the new function
  `ai-assist` (JWT check on) and redeploy `enrich-video`, `suggest-tags` and `track-accounts`; then the web build and the
  extension and APK on `/download`. No new secrets (it uses `GEMINI_API_KEY`, `GEMINI_MODEL` and `YOUTUBE_API_KEY`).
- Render check: `ICU_DATA=… CHROME=/path/to/chrome node e2e/render-v06.mjs` (360 px dark, 390 px, desktop light and dark;
  every request stubbed with made-up data).

## Extension 0.5.1: works right after an update, popup on any page
- **Fixed after reloading or updating the extension:** tabs that were already open kept the old page script, which Chrome cuts
  off from the extension. Its Save button stayed on "Saving…" (the send threw "Extension context invalidated" before any
  time limit started) and the popup found no script in the tab and said "No video on this page". Now:
  - the popup reads the video from the tab's address first (watch, Shorts, youtu.be, m.youtube, TikTok `/video/`,
    Instagram `/reel/` and `/p/`), uses the page's details when the script answers within 0.8 s, otherwise puts the script
    back into the tab and asks once more, and otherwise saves from the address alone (the server fills in the details);
  - on install and update the extension puts its page script into every open YouTube, TikTok and Instagram tab, so the
    button works without reloading the page; buttons from older copies are removed, so there is only ever one;
  - a page script that has been cut off shows **Extension updated · click to reload page** instead of a dead button;
  - every wait on the button ends: no answer means "Couldn't save: The extension did not answer in time · click to retry".
    The keyboard shortcut and right-click save show a notification when the page can't show the result.
- **Popup on any page:** paste one or many links (up to 50, Ctrl+Enter saves) into the same outbox as the button, your
  last 8 saves (waiting, refused with Remove, or saved with Open in the library), and **Open library**.
- New permission: `scripting` (no install prompt), used only to put the extension's own page script into the video sites it
  already has access to.

## Instant saving and faster browsing (v0.5.0)
- **Save is instant everywhere.** The web app puts each save in an outbox in the browser, clears the box and says Saved at
  once, so the next link can be pasted right away. A sender in the background sends it straight away and retries by itself
  (1 s, 2 s, 4 s … up to 2 minutes, again when the connection is back and when the app opens). **Recent saves** on the Save
  page shows each one: Sending…, Saved (Open), Already in the library (who saved it), or the reason it failed with Retry.
  Paste several links at once (one per line, up to 50) to save them all. Enter saves; Shift+Enter makes a new line.
- **Nothing waits forever.** Every step has a time limit: the sign-in check 4 s (then the login stored in the browser is used),
  the save request 12 s, short TikTok/Instagram share links 5 s in total on the server (then a clear "press Retry" answer),
  each database call in `quick-save` 10 s. Details, AI and friends' push alerts run after the answer.
- **Extension:** the page button saves with what the page shows and says Saved as soon as the library has it; captions
  follow afterwards. A failure shows the reason on the button ("Couldn't save: … · click to retry"); saves that can't go are
  kept and retried every minute. A video already in your library shows **Saved by <name>** (click to open it).
  Right-click any YouTube, TikTok or Instagram link: **Save link to Video Library**, without opening it.
- **Android app:** time limits on every request; saves made with no connection are kept on the phone and sent by themselves
  when the network is back (and when the app opens).
- **Library:** search matches every word across titles, captions, kept AI hooks, notes, creators, savers and tags (press `/`);
  filters for who saved it and when; select several (checkbox, or `x`) to tag, move, archive or add to the pipeline at once;
  `j`/`k` to move, Enter to open, `v` to watch the original, `?` for the list; Copy link and Copy hook/caption on each card.
- **This week:** the biggest outliers and most viewed saves of the week (or 30/90 days), who saved most, and the hooks and
  formats that came up.
- Deploy: the web build and the extension and APK on `/download`; redeploy the `quick-save` function (and `telegram-webhook`
  for the 5 s short-link limit). No database change.
- Render check without Docker: `CHROME=/path/to/chrome node e2e/render-v05.mjs` (all requests stubbed with made-up data).

## Layout
- `packages/core`: page readers, profile reader, captions, AI breakdown and providers, maths, design system CSS
- `apps/extension`: WXT Chrome extension (on-page button, background worker, popup)
- `apps/web`: React web app, installable (manifest, service worker, Share target), with the phone screens
- `apps/android`: optional Android app (Share target, Quick Settings tile), plain Java, built with free tools
- `supabase/migrations`: schema with row-level security
- `supabase/functions`: `enrich-video` (YouTube API, TikTok oEmbed, checking a new competitor), `track-accounts` (daily YouTube and Instagram tracking, playlist import, Telegram and push alerts), `quick-save` (saving from phones), `telegram-webhook` (the saving bot), `suggest-tags` (AI tags) and `ai-assist` (scripts and creator briefs)
- `workers/cron`: Cloudflare Worker that starts the daily tracking
- `workers/config`: Cloudflare Worker that serves the built-in library's public connection
- `e2e`, `scripts`, `supabase/tests`: browser tests, live checks, database role tests
