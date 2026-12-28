# Video Library v0.2

Save competitor videos from YouTube, Shorts, TikTok and Instagram Reels into libraries you share with friends,
then study them, track the creators and plan your own versions. Free to run: Supabase free tier, a free static
host, and free AI (Chrome's built-in AI, a free Gemini key, or Ollama on your computer).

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
   `20261224000001_core.sql`, then `20261225000002_phases_2_to_5.sql`, then `20261225000003_realtime_more.sql`.
   (If you already ran the first file for v0.1, run only the other two.)
3. **Authentication > Sign In / Providers**: Email is on. To let friends in without a confirmation email, turn off **Confirm email**.
4. **Project Settings > API**: copy the **Project URL** and the **anon public** key. These are safe to give your friends; the database rules protect the data.

### 2. Load the extension in Chrome
1. Unzip `video-library-extension-0.2.0.zip` into a folder you will keep.
2. Go to `chrome://extensions`, turn on **Developer mode**, press **Load unpacked**, pick that folder.
   (Updating from v0.1: replace the folder's files and press the reload icon. Chrome asks to allow notifications.)
3. Click the icon, paste the Project URL and anon key (and your web app address once you have it), and create your account.

### 3. Put the web app online
Upload the contents of `video-library-web-0.2.0.zip` to a static host, for example Cloudflare Pages
(**Workers & Pages > Create > Pages > Upload assets**). Open it, paste the same two values, sign in.
Then put its address in the extension's **Settings** tab so "Open in library" links work.
Invite friends from the web app's **Members** page: create a link and send it to them yourself.

### 4. AI breakdowns (pick any, all free)
- **Chrome built-in AI**: works in the extension when your Chrome has Gemini Nano (a recent Chrome on a computer that supports it). Nothing to set up.
- **Gemini key**: get a free key at aistudio.google.com and paste it in Settings (web app and extension each keep their own copy, on that computer only; it is never saved to the shared library).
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
   npx supabase functions deploy track-accounts
   ```
3. Daily run (Cloudflare Workers free plan), in `workers/cron`:
   ```
   npx wrangler login
   npx wrangler secret put FUNCTION_URL   # https://YOUR-PROJECT-REF.supabase.co/functions/v1/track-accounts
   npx wrangler secret put ANON_KEY       # the anon public key
   npx wrangler secret put CRON_SECRET    # the same text as above
   npx wrangler deploy
   ```
   It runs once a day at 20:00 UTC. Track channels on the web app's **Competitors** page by pasting a `youtube.com/channel/UC…` link.

### 6. Telegram alerts (optional)
1. In Telegram, message **@BotFather**, send `/newbot`, and copy the bot token.
2. `npx supabase secrets set TELEGRAM_BOT_TOKEN=THE-TOKEN`
3. Each person who wants alerts opens the bot and presses **Start**, finds their chat id (for example by messaging **@userinfobot**), and puts it in the web app under **Settings > Profile**.
Alerts are sent after the daily run.

## Limits to know
- TikTok and Instagram numbers come from the page you are looking at when you save or open a profile. Nothing crawls those sites in the background.
- Instagram profiles can't be tracked yet (saving Reels works). YouTube channel links must be the `/channel/UC…` form.
- AI breakdowns read words (caption, title, YouTube captions), not the video picture or TikTok audio.
- "Usual views" needs at least 5 earlier posts of the same format from that creator before alerts start.

## For developers
```
npm install
npm test                      # core (readers, AI, maths), extension, web, cron worker
./scripts/test-db.sh          # all migrations + role rules on a throwaway local Postgres 16
npm run build                 # extension (apps/extension/.output/chrome-mv3) and web (apps/web/dist)
```
Full local checks (Docker): `npx supabase start`, then `node scripts/mock-youtube.mjs &`,
`MOCK_YOUTUBE=1 node --test scripts/integration.test.mjs`, `node e2e/run.mjs` (extension in Chromium) and
`node e2e/web.mjs` (web app with screenshots in light and dark). All tests use made-up data only.

## Layout
- `packages/core`: page readers, profile reader, captions, AI breakdown and providers, maths, design system CSS
- `apps/extension`: WXT Chrome extension (on-page button, background worker, popup)
- `apps/web`: React web app
- `supabase/migrations`: schema with row-level security
- `supabase/functions`: `enrich-video` (YouTube API, TikTok oEmbed) and `track-accounts` (daily tracking, Telegram)
- `workers/cron`: Cloudflare Worker that starts the daily tracking
- `e2e`, `scripts`, `supabase/tests`: browser tests, live checks, database role tests
