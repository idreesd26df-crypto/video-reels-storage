# Video Library (Phase 1: save and browse)

Save competitor videos from YouTube, Shorts, TikTok and Instagram Reels into a library you share with friends.
Phase 1 covers: sign-in, libraries, the Save button, the save popup with tags, folders and notes, offline saving,
details filled in from YouTube's API or TikTok's embed data, and a web page to browse and filter the library.

Everything runs on free tiers: Supabase (database, login), and any static host for the web page.

## Set up your own copy (about 20 minutes)

### 1. Make the database (Supabase, free)
1. Create a free project at supabase.com.
2. Open **SQL Editor**, paste all of `supabase/migrations/20261224000001_core.sql`, and press **Run**.
3. Open **Authentication > Sign In / Providers**: Email is on by default. If you want friends to sign in without
   clicking a confirmation email first, turn off **Confirm email**.
4. Open **Project Settings > API** and copy the **Project URL** and the **anon public** key.
   These two values are safe to share with your friends; the database rules protect your data.

### 2. Load the extension in Chrome
1. Unzip `video-library-extension-0.1.0.zip` into a folder you will keep.
2. Go to `chrome://extensions`, turn on **Developer mode**, press **Load unpacked**, and pick that folder.
3. Click the extension's icon, paste the Project URL and anon key, then create your account.
4. Create a library, open any YouTube, Shorts, TikTok or Reels video, and press **Save** (bottom right),
   use the toolbar popup for tags and notes, right-click > **Save video to library**, or press **Alt+Shift+S**.

To update later, replace the folder's files and press the reload icon on `chrome://extensions`.

### 3. Put the web page online (optional, free)
Upload the contents of `video-library-web-0.1.0.zip` to any static host, for example Cloudflare Pages
(**Workers & Pages > Create > Pages > Upload assets**). Open it, paste the same two values, and sign in.
To try it on your computer instead: unzip it and run `npx serve` in that folder (needs Node.js).
Paste the web page's address into the extension's settings to get an **Open library** link.

### 4. Fill in YouTube details (optional, free)
Without this, saves still work with what the page shows. With it, YouTube saves get exact stats and the channel.
1. In Google Cloud Console, create a project, enable **YouTube Data API v3**, and create an **API key**.
2. On your computer, with Node.js installed, in this folder run:
   ```
   npx supabase login
   npx supabase link --project-ref YOUR-PROJECT-REF
   npx supabase secrets set YOUTUBE_API_KEY=YOUR-KEY
   npx supabase functions deploy enrich-video
   ```
TikTok embed details need only the function deploy, no key.

## For developers
```
npm install
npm test                      # readers, maths, server helpers (packages/core)
npm test -w apps/extension    # offline queue and save logic
npm test -w apps/web          # library filters
./scripts/test-db.sh          # migration + role rules on a throwaway local Postgres 16
npm run build                 # extension (.output/chrome-mv3) and web (apps/web/dist)
```
All tests use made-up data only.

## Layout
- `packages/core`: page readers, save types, counting maths (shared, tested without a browser)
- `apps/extension`: WXT Chrome extension (content script, background worker, popup)
- `apps/web`: React library page
- `supabase/migrations`: database schema with row-level security
- `supabase/functions/enrich-video`: fills details from YouTube's API and TikTok's oEmbed
- `supabase/tests`: role tests and a local stand-in for Supabase's login schema
