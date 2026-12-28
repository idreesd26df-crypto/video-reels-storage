# Shared competitor video library: plan v1

Dec 24, 2026 · project owner

## Overview

Version 1 is a Chrome extension plus a small web app that saves competitor videos and accounts from YouTube, Shorts, TikTok and Instagram Reels into a library that a few friends share in real time, at zero cost. It runs on free tiers and open-source tools, sized for personal use by a handful of people, with no billing and no public launch.

## Requirements

Features picked (all from the suggestion list except the script generator):

1. **One-click save** from YouTube, Shorts, TikTok and Reels, with views, likes, date and caption as shown on the page.
2. **Tagging and filters** by hook type, format (talking head, faceless, slideshow, review) and product.
3. **AI breakdown** of hook, structure, call to action and why it likely worked, from the transcript.
4. **Shared boards** with owner, editor and viewer roles, and comments on each video.
5. **Competitor tracking** with an alert when a post beats that account’s usual views.
6. **TikTok Shop layer** linking a video to its product, price and commission notes.
7. **Content pipeline** moving an idea through saved, scripted, made and posted, with a calendar view.

Constraints:

- Completely free to run: open-source code and free tiers only. Where “free” means a free tier with limits, the Free stack section says so.
- A few users (the owner and friends). Free-tier limits are far above that scale.
- No crawling of TikTok or Instagram. Data comes from the page the user is viewing when they press save, from official APIs, or from public embed (oEmbed) endpoints.
- No copying of NexLev’s code, name, branding or design. We match what it does, with our own build.

Success means two friends can save from all four surfaces, see each other’s saves within a few seconds, filter by hook and format, get an AI breakdown, and receive an outlier alert, all with no bill.

## What NexLev does that matters

NexLev’s extension is a YouTube-only research layer, and its Swipe File is the closest thing to our core feature. NexLev’s terms (clauses 8.A.1, 8.A.7 and 8.A.11) forbid reverse engineering, decompiling and scraping its app, so this study uses only its public pages, its Chrome Web Store listing and an independent review. Its code was not inspected.

| NexLev feature | What it does | What we take |
| --- | --- | --- |
| Swipe File | Saves videos, thumbnails, Shorts and channels; shares with a team | Our core library, extended to TikTok and Reels, with real team boards |
| Outlier score | Flags videos beating their own channel’s average, over 30, 60 and 90 days | Outlier ratio per video and the alert trigger |
| Views per hour, 48-hour count | Live speed of a video and a channel | Views per hour on each save and each tracked post |
| Real-time channel tracker | Follows chosen channels | Competitor tracking |
| Transcript, summary, topics | Copies a video’s script and summarises it | Feeds our AI breakdown |
| Comment sentiment | Share of positive and negative comments, ideas from them | Later phase, YouTube only |
| Similar channels and videos | Finds channels in the same niche | Later phase, YouTube only (expensive in API quota) |
| Thumbnail download, homepage filters | Saves thumbnails; filters the feed by views against subscribers | Later phase overlay on YouTube |

What we skip: revenue and monetisation estimates (users report wrong flags), ad placement and YouTube Studio tools. Those serve channel owners, not a swipe library.

Where NexLev is weak, and our gap: YouTube only, no team plans (each member pays), and features break when YouTube changes its page. Reviews report broken buttons and filters after YouTube interface changes, which is the main lesson for our page reading.

Public facts as of this date: about 100K users, 3.9 stars from 160 ratings, version 4.4.0, updated Dec 17, 2026. Reported price is about $13 a month for Lite and $42 for Pro.

Not checked: how its Swipe File organises items (folders, tags, notes) and how its tracker alerts. Those sit behind a paid account, and the public guide doesn’t describe them.

Sources: [NexLev extension page](https://www.nexlev.io/chrome-extension), [NexLev extension guide](https://www.nexlev.io/nexlev-chrome-extension-guide), [NexLev terms](https://www.nexlev.io/terms-conditions), [Chrome Web Store listing](https://chromewebstore.google.com/detail/nexlev-youtube-research-a/ddlgficaecdmmddmjmnhcmlidjokcijd), [Toolsurf review](https://www.toolsurf.com/nexlev-extension-2026/).

## What open-source projects teach us

Six maintained open-source projects cover parts of what we’re building, and one of them, the Linkwarden browser extension, is MIT-licensed, so its save form and tag picker can be reused directly with its licence notice kept. The other five are GPL or AGPL: we learn their approach and write our own code, because copying their code would put our whole tool under their licence. Each was read as source, and LikeVault was also run through REA’s static analysis.

| Project | Licence, last commit | What it does | What we borrow |
| --- | --- | --- | --- |
| [Linkwarden browser extension](https://github.com/linkwarden/browser-extension) | MIT, Sep 2026 | Save-to-collection popup in React, Radix and TanStack Query | Reuse its tag picker, save form, keyboard shortcut and right-click save. Same stack as ours |
| [Linkwarden](https://github.com/linkwarden/linkwarden) | AGPL, Dec 2026 | Self-hosted bookmarks with shared collections | Collections nested inside collections (folders in a library); members get separate create, edit and delete rights |
| [Karakeep](https://github.com/karakeep-app/karakeep) | AGPL, Dec 2026 | Bookmarks with AI tagging, OpenAI or Ollama | Each tag records whether AI or a member added it, and re-tagging replaces only AI tags. AI is told to pick from the library’s existing tags. Output forced into a fixed schema. Skips items with no real content |
| [LikeVault](https://github.com/netCrunch/LikeVault) | GPL, May 2026 | Local archive of a member’s own TikTok likes | Read TikTok’s link-preview tags and structured data first (caption, author), page numbers second. Its approach of reading TikTok’s own data calls is more fragile and we leave it out |
| [maze-utils](https://github.com/ajayyy/maze-utils) (used by SponsorBlock) | GPL, Dec 2026 | Shared helpers for YouTube extensions | YouTube swaps pages without reloading, so re-run our reader on YouTube’s page-change event and watch for the video element |
| [TubeArchivist](https://github.com/tubearchivist/tubearchivist) | GPL, Dec 2026 | Self-hosted YouTube archive with channel subscriptions | Track Shorts and long videos separately per channel, with a per-channel limit on how many recent posts to check |

Found but left out: SnapStash (MIT, no commits since May 2023) and several closed-source swipe-file extensions on the Chrome Web Store, whose code isn’t open.

## Platform data approach

YouTube gets full, reliable data from its official API; TikTok and Instagram get what the page shows at the moment of saving, plus public embed data, and tracking there works from repeat visits. This keeps the tool free and stops it breaking accounts.

| Platform | On save | Tracking and outliers | Transcript |
| --- | --- | --- | --- |
| YouTube and Shorts | Video ID from the page; stats, title, channel, publish date from YouTube Data API v3 (free key, default 10,000 units a day; one video lookup costs 1 unit) | Daily job reads each tracked channel’s uploads list and stats (about 2 to 3 units a channel), outlier ratio against the channel median | Caption track the page already loads for the viewer |
| TikTok | Views, likes, comments, caption, author read from the page in view; title, author and thumbnail from TikTok’s public oEmbed endpoint | Snapshot of the profile’s visible counts each time a member opens it; outliers against stored snapshots. No background crawling | Captions on the page when present; otherwise optional local Whisper on audio the member plays (tab audio capture) |
| Instagram Reels | Same page reading as TikTok; embed data needs a free Meta app token | Optional: Instagram Business Discovery API returns followers and per-post like, comment and view counts for other professional accounts, through a member’s own professional account and a free Meta app. Personal accounts fall back to on-visit snapshots | Same as TikTok |

Rules for every page reader:

- It runs only when a member presses save or opens a profile they track, never in the background.
- Each platform’s reader lives in its own small module with test fixtures, because these pages change often (NexLev’s main complaint).
- If a number can’t be read, the save still goes through with that field blank and marked “not read”. Readers try the page’s link-preview tags and structured data first, then visible numbers, because metadata changes less often than layout.

Not checked: Meta app review needs and Business Discovery rate limits, and TikTok oEmbed limits. Both need testing in Phase 4.

## Free stack

The stack is WXT for the extension, React for the web app, Supabase for sync, login and alerts, and a pluggable AI layer that defaults to free on-device models. Every repo below was checked for its licence and a commit this month, except Plasmo, which is left out because its last commit was May 2025.

| Need | Tool | Licence | What “free” means |
| --- | --- | --- | --- |
| Extension framework | WXT (Manifest V3, TypeScript, hot reload) | MIT | Fully free |
| Web app | Vite, React, shadcn/ui, TanStack Query | MIT | Fully free |
| Database, login, live sync, roles | Supabase (Postgres, Auth, Realtime, row-level security) | Apache 2.0 | Free tier: 500 MB database, 50,000 monthly users, 2 projects, realtime 200 connections and 2 million messages a month. Pauses after 1 week with no activity |
| Scheduled jobs | Supabase Edge Functions, triggered daily by a Cloudflare Workers cron (also keeps Supabase from pausing) | Apache 2.0 / free plan | Free tiers: 500,000 function calls a month; Workers 100,000 requests a day |
| Web hosting | Cloudflare Pages | Free plan | Free tier, plenty for a few users |
| Offline cache in extension | Dexie (IndexedDB) | Apache 2.0 | Fully free |
| Board and calendar | dnd-kit, FullCalendar (standard) | MIT | Fully free |
| AI, option 1 | Chrome built-in Gemini Nano (Prompt API) | Built into Chrome 138+ | Free, on device. Needs 16 GB RAM, more than 4 GB graphics memory and 22 GB free disk |
| AI, option 2 | Gemini API with a member’s own key | Google free tier | Free with daily limits shown in AI Studio; Google may use free-tier prompts to improve its products (to confirm on Google’s data page) |
| AI, option 3 | Ollama on a member’s laptop | MIT | Free, runs on own hardware |
| Local speech to text | transformers.js running Whisper | Apache 2.0 | Free, runs in the browser; slow on weak laptops |
| YouTube data | YouTube Data API v3 | Google API | Free, default 10,000 units a day per project |
| Alerts | Chrome notifications, plus an optional Telegram bot | Free | Fully free |

Alternative to Supabase if he wants no third-party cloud: PocketBase (MIT, one file, active), but it needs a machine that stays on. Karakeep (AGPL) is a useful reference for AI tagging of saved links, not a base, since its licence would bind our code.

*Diagram: Browsers save, Supabase syncs everyone and runs the daily tracker (system parts · 8 boxes)*

saves\
sync\
breakdowns\
daily\
Chrome extension · Save button on 4 sites · Page readers, side panel\
Web app · Library, boards, comments · Pipeline and calendar\
AI providers · Gemini Nano, Gemini key, · or Ollama\
Supabase (free tier) · Postgres + row security · Login (Google, email link) · Realtime live sync · Edge Functions: enrich, · track, send alerts\
Cloudflare cron · Daily trigger\
YouTube Data API · Stats, uploads lists\
Instagram API · Optional, pro accounts\
Telegram bot · Optional alerts

The extension and web app talk only to Supabase; API keys for YouTube and Instagram stay in Supabase functions, never in a member’s browser.

## Data model

Everything hangs off a library, and a member’s role in that library decides what they can read and change; Postgres row-level security enforces it on the server, so the extension can’t bypass it.

| Table | Key fields | Notes |
| --- | --- | --- |
| profiles | id, display\_name, telegram\_chat\_id | One per login (Supabase Auth, Google or email link) |
| libraries | id, name, owner\_id, parent\_id | A shared space; parent\_id gives folders inside a library |
| library\_members | library\_id, user\_id, role | Role is owner, editor or viewer |
| invites | library\_id, code, role, expires\_at, used\_by | Join by link |
| accounts | id, library\_id, platform, handle, url, tracked, baseline\_views | A competitor channel or profile |
| account\_snapshots | account\_id, taken\_at, followers, source | source is api or page |
| videos | id, library\_id, account\_id, platform, platform\_id, url, caption, published\_at, thumbnail\_url, saved\_by | Unique on library and platform\_id |
| video\_stats | video\_id, taken\_at, views, likes, comments, shares, source | History drives views per hour and outlier ratio |
| tags | id, library\_id, kind, name | kind is hook, format, product or custom |
| video\_tags | video\_id, tag\_id, added\_by (ai or member) | Rerunning AI replaces only AI-added tags |
| breakdowns | video\_id, transcript, hook, structure, cta, why\_it\_worked, provider, created\_at | One per video, can be rerun |
| products | id, library\_id, name, url, price, currency, commission\_pct, shop\_name, notes | TikTok Shop layer |
| video\_products | video\_id, product\_id | A video can sell several products |
| comments | id, video\_id, user\_id, body, created\_at | Live through Realtime |
| pipeline\_items | id, library\_id, video\_id, stage, title, due\_date, assignee\_id | stage is saved, scripted, made, posted |
| alerts | id, library\_id, video\_id, kind, ratio, created\_at, read\_by | Outlier alerts |

Outlier ratio = a post’s views divided by the median views of that account’s last 20 posts of the same format (Shorts and long videos keep separate baselines) (or of the snapshots we hold). An alert fires at 3x or more, adjustable per library. Views per hour = view change between two stats rows divided by hours between them.

## Implementation phases

Seven phases, each usable on its own (Phase 7 is the phone app): Phase 1 already gives a personal save library, and every later phase adds one feature group on top. Code lives in one repo: `apps/extension` (WXT), `apps/web` (React), `packages/core` (shared types, page readers, maths, AI providers), `supabase/` (migrations and functions) and `workers/cron`.

### Phase 1: Save and browse (minimum viable)

1. **Project skeleton** (Files: `package.json`, `apps/extension/wxt.config.ts`, `apps/web/vite.config.ts`)
   - Action: pnpm workspace with the three packages; shared TypeScript and lint config.
   - Dependencies: none. Risk: low.
2. **Database and login** (Files: `supabase/migrations/001_core.sql`)
   - Action: profiles, libraries, library\_members, accounts, videos, video\_stats, tags, video\_tags with row-level security; Google and email-link login.
   - Dependencies: step 1. Risk: medium, the security rules must be right from day one.
3. **Page readers** (Files: `packages/core/src/readers/youtube.ts`, `tiktok.ts`, `instagram.ts`)
   - Action: from the current page, return platform, video ID, URL, caption, author and visible counts; blanks marked “not read”. The YouTube reader re-runs on YouTube’s page-change event, since YouTube swaps pages without reloading.
   - Dependencies: step 1. Risk: high, pages change; each reader gets fixture tests.
4. **YouTube API and oEmbed lookups** (File: `supabase/functions/enrich-video/index.ts`)
   - Action: server function fills YouTube stats from the Data API (key kept server-side) and TikTok metadata from oEmbed.
   - Dependencies: steps 2 and 3. Risk: low.
5. **Save button** (Files: `apps/extension/entrypoints/*.content.ts`, `entrypoints/popup/`)
   - Action: a small save button on video pages and a popup to pick library and tags; works from the keyboard and the right-click menu too. Start from the Linkwarden extension’s MIT-licensed save form and tag picker, keeping its licence notice.
   - Dependencies: steps 3 and 4. Risk: medium.
6. **Library view** (Files: `apps/web/src/routes/library.tsx`, `components/VideoCard.tsx`)
   - Action: grid of saves with filters by platform, tag kind, account, date and views; search on caption.
   - Dependencies: step 2. Risk: low.

### Phase 2: Shared boards

7. **Invites and roles** (Files: `supabase/migrations/002_sharing.sql`, `apps/web/src/routes/invite.tsx`)
   - Action: invite links with a role; owner can change roles and remove members.
   - Dependencies: Phase 1. Risk: medium, test every role against every table.
8. **Live sync and comments** (Files: `packages/core/src/realtime.ts`, `apps/web/src/components/Comments.tsx`)
   - Action: Supabase Realtime updates both the web app and the extension side panel; comments per video.
   - Dependencies: step 7. Risk: low.

### Phase 3: AI breakdown

9. **Transcript fetch** (File: `packages/core/src/transcripts/`)
   - Action: YouTube caption track from the page; TikTok and Reels on-page captions; optional local Whisper through tab audio capture.
   - Dependencies: Phase 1. Risk: medium.
10. **AI provider layer** (Files: `packages/core/src/ai/providers/nano.ts`, `gemini.ts`, `ollama.ts`)
    - Action: one interface, three free providers, picked in settings; keys stored only in the member’s browser.
    - Dependencies: none. Risk: low.
11. **Breakdown and auto-tags** (Files: `packages/core/src/ai/breakdown.ts`, `apps/web/src/components/Breakdown.tsx`)
    - Action: return hook, structure, call to action and why it worked as fixed JSON; suggest hook and format tags for a member to accept. The AI picks from the library’s own tag list, its tags are marked as AI-added, and a rerun never removes a member’s tags. Skip the breakdown when there’s no transcript or caption.
    - Dependencies: steps 9 and 10. Risk: medium, small models vary in quality.

### Phase 4: Tracking and alerts

12. **Daily tracker** (Files: `supabase/functions/track-accounts/index.ts`, `workers/cron/src/index.ts`)
    - Action: Cloudflare cron calls the function daily; YouTube accounts refreshed by API, optional Instagram Business Discovery; outlier ratios computed separately for Shorts and long videos, with a per-account limit on how many recent posts to check.
    - Dependencies: Phase 1. Risk: medium, API quota.
13. **On-visit snapshots** (File: `apps/extension/entrypoints/profile.content.ts`)
    - Action: when a member opens a tracked TikTok or Instagram profile, store visible counts.
    - Dependencies: step 3. Risk: high, page changes.
14. **Alerts** (Files: `supabase/functions/send-alerts/index.ts`, `apps/extension/entrypoints/background.ts`)
    - Action: alert rows, Chrome notification on next poll, optional Telegram message.
    - Dependencies: step 12. Risk: low.

### Phase 5: TikTok Shop layer and content pipeline

15. **Products** (Files: `supabase/migrations/003_products.sql`, `apps/web/src/routes/products.tsx`)
    - Action: product records linked to videos, with price and commission; the TikTok reader picks up a product link when one shows on the page.
    - Dependencies: Phase 1. Risk: low.
16. **Pipeline board and calendar** (Files: `apps/web/src/routes/pipeline.tsx`, `components/Calendar.tsx`)
    - Action: drag cards through saved, scripted, made, posted; calendar by due date.
    - Dependencies: Phase 2. Risk: low.

### Phase 6: YouTube extras (optional)

17. **Overlay on YouTube** (File: `apps/extension/entrypoints/youtube-overlay.content.ts`)
    - Action: outlier badge and views per hour on video cards, thumbnail download, then similar channels (API search costs 100 units a call, so cached and limited).
    - Dependencies: Phase 4. Risk: medium.

### Phase 7: Mobile (Android and iPhone), built in v0.4 on Dec 27

Phones get the same library as an installable web app (a PWA) plus a few ways to save that need no Share button; nothing goes in an app store and everything stays free. Planned only, not built yet. Order:

18. **7a, save from phones:** make the web app installable and phone-sized; add an Inbox; add a personal save key (made in Settings, can be cancelled) behind one small server function that saves a link straight to the Inbox. Android: the installed app appears in the Share menu. iPhone: one free Apple Shortcut in the Share menu saves in the background, or opens the save screen for details.
19. **7b, save without the Share button:** Copy link, then the app offers the copied link when you open it; on iPhone, Back Tap or the Action button runs a Save copied link shortcut; anyone can send a link to the Telegram bot, which replies with tag buttons.
20. **7c, imports from saves you already made inside the apps:** a YouTube playlist checked every day, and uploads of your TikTok and Instagram data downloads (favourites and saved posts), with duplicates skipped.
21. **7d, phone features:** Inbox swiping, AI tag suggestions, push alerts with an app badge, voice notes, offline saving and a friend activity feed.
22. **7e, only if 7a to 7c aren’t enough:** a small Android helper app you install yourself (a Quick Settings tile that saves the copied link). Google’s developer check reaches sideloaded apps in 2027; its free limited account covers up to 20 phones.

Each step is tested in Chromium with phone-sized screens on made-up data. The Share menus, Shortcuts, Back Tap and push alerts can only be tested on your real phones.

## Mobile: ways to save from a phone

The fastest everyday path is the Share menu on Android and Back Tap on iPhone; the Telegram bot works for everyone, and the imports catch what you saved inside the apps. Every way lands in the library’s Inbox, and phone saves carry only the link, so YouTube details come from the YouTube API, TikTok’s title and creator from its free oEmbed, and TikTok and Instagram view counts only when someone opens the video with the desktop extension.

| Way | Android | iPhone | Steps | Checked against |
| --- | --- | --- | --- | --- |
| Share menu | Yes: the installed web app shows in Share (Chrome, Samsung Internet) | Yes, through a free Shortcut in Share; Safari web apps can’t be share targets | Share, pick Video Library (2 taps) | [Chrome share target](https://developer.chrome.com/docs/capabilities/web-apis/web-share-target), [caniuse](https://caniuse.com/mdn-manifests_webapp_share_target) |
| Copy link, open the app | Yes; Chrome asks once to allow reading the clipboard | Yes; you tap Paste in a small bubble each time | Copy link, open app, tap Save copied link (3 to 4 taps) | [WebKit clipboard](https://webkit.org/?p=10855) (Android prompt not checked) |
| Back Tap | No | Yes: double or triple tap the back runs Save copied link | Copy link, tap the back twice | [Apple Back Tap guide](https://support.apple.com/guide/shortcuts/apd897693606/ios) |
| Action button | No | iPhone 15 Pro or later | Copy link, press the button | [Apple Action button guide](https://support.apple.com/guide/shortcuts/apdfea15680b/ios) |
| Telegram bot | Yes | Yes | Paste or share the link to the bot, tap tag buttons in its reply | [Telegram bot buttons](https://core.telegram.org/api/bots/buttons) |
| YouTube playlist | Yes | Yes | Save to your unlisted Swipe playlist in the YouTube app; imported once a day | [playlistItems.list](https://developers.google.com/youtube/data/reference/rest/v3/playlistItems/list) |
| TikTok favourites | Yes | Yes | Tap Favourite in TikTok; now and then, download your data (Full Archive) and upload it on the Import page | [TikTok data types](https://developers.tiktok.com/docs/en/data-portability-data-types) |
| Instagram saved | Yes | Yes | Tap Save in Instagram; now and then, download your information and upload it | [Data download guide](https://redact.dev/blog/instagram-data-file-download) (links not confirmed) |
| Helper app tile (7e) | Optional: copy link, pull down Quick Settings, tap the tile | No | Copy link, swipe down, tap | [Android 10 clipboard rule](https://developer.android.com/about/versions/10/privacy/changes), [developer check timeline](https://en.wikipedia.org/wiki/Keep_Android_Open) |

Details that shape the build:

- **Android Share:** links usually arrive in the text field, not the url field, so the save screen reads all three fields ([Chrome docs](https://developer.chrome.com/docs/capabilities/web-apis/web-share-target)).
- **iPhone clipboard:** a web app reads the clipboard only after a tap, and iOS then shows a Paste bubble the user taps once more ([WebKit](https://webkit.org/?p=10855)); the Shortcut reads it without that bubble.
- **YouTube playlist:** public and unlisted playlists need no Google sign-in to read; Watch Later and watch history come back empty, so a playlist of your own is the way ([Google docs](https://developers.google.com/youtube/data/reference/rest/v3/playlistItems/list)).
- **TikTok download:** Favourite Videos and Like List come with a date and the video’s link, in the Full Archive download ([TikTok](https://developers.tiktok.com/docs/en/data-portability-data-types)).
- **Android helper app:** since Android 10 only the app on screen (or the keyboard) can read the clipboard, so the tile opens a small screen for a moment; a floating bubble would hit the same rule ([Android](https://developer.android.com/about/versions/10/privacy/changes)).
- **Not planned:** the desktop extension in Firefox for Android only helps when you watch in the phone’s browser, not the apps.

## Mobile: phone features

The phone app is built for saving fast and sorting later, so every save lands in the Inbox and the sorting happens in a few swipes.

| Feature | What you get | Android | iPhone |
| --- | --- | --- | --- |
| Save screen | One tap for Save to Inbox, or details: library, folder, hook, format and product tags, a note; remembers your last choices | Yes | Yes |
| Duplicate check | Says “Sam saved this on Tue” before you save it again; short links (vm.tiktok.com, youtu.be) are opened and tracking bits like ?si= and ?igsh= removed | Yes | Yes |
| Inbox swiping | One card at a time: right files it to a folder, left skips it, up adds it to the pipeline; tag several at once | Yes | Yes |
| AI tag suggestions | Suggests hook and format tags from the title, caption and captions; one free Gemini key saved on the server can serve all of you, so friends need no key of their own | Yes | Yes |
| Push alerts | Outliers and, if you want, friends’ saves; a count on the app icon; Telegram stays as a backup | Yes | iOS 16.4 or later, after Add to Home Screen, allowed with a tap |
| Voice notes | Hold to record a thought on a video; everyone in the library can play it; text version when an AI key is set | Yes | Yes |
| Offline saving | Saves wait on the phone and send when you’re back online, or the next time you open the app | Yes | Yes |
| Friend activity | A feed of who saved, tagged or commented, filterable by person | Yes | Yes |
| Study mode | Full-screen vertical scroll through a folder, with hook and notes on top, to study formats like a feed | Yes | Yes |
| Home screen shortcuts | Long-press the icon for Paste link or Inbox | Yes | Not checked |

Voice notes use Supabase Storage on the free plan; check its current storage limit before relying on it for many recordings. Push alerts on iPhone follow Apple’s rules for home screen web apps ([WebKit](https://webkit.org/?p=13878)), which also allow the icon count.

## Mobile: not confirmed yet

These points could not be confirmed from the pages read on Dec 27, 2026, so the build checks them first:

- Whether Instagram’s data download lists saved posts with their links; the importer will read any post links it finds, and your first real export settles it.
- How long TikTok and Instagram take to prepare a data download.
- Chrome on Android’s prompt for reading the clipboard, and whether iPhone web apps support home screen shortcuts.
- Which iPhone models have Back Tap (Apple’s page lists only iOS versions).
- Instagram’s oEmbed for filling a phone-saved Reel’s title and creator; it needs a Meta app and may need Meta’s review, so Reels saved from a phone may show only their link until someone opens them on a computer.

Sources read: [Chrome share target](https://developer.chrome.com/docs/capabilities/web-apis/web-share-target), [caniuse share\_target](https://caniuse.com/mdn-manifests_webapp_share_target), [WebKit clipboard](https://webkit.org/?p=10855), [WebKit web push](https://webkit.org/?p=13878), [Apple Back Tap](https://support.apple.com/guide/shortcuts/apd897693606/ios), [Apple Action button](https://support.apple.com/guide/shortcuts/apdfea15680b/ios), [YouTube playlistItems](https://developers.google.com/youtube/data/reference/rest/v3/playlistItems/list), [TikTok data types](https://developers.tiktok.com/docs/en/data-portability-data-types), [Instagram data guide](https://redact.dev/blog/instagram-data-file-download), [Android 10 privacy changes](https://developer.android.com/about/versions/10/privacy/changes), [Telegram bot buttons](https://core.telegram.org/api/bots/buttons), [Keep Android Open](https://en.wikipedia.org/wiki/Keep_Android_Open).

## Testing

- **Unit tests:** page readers against saved, made-up page fixtures; outlier ratio and views per hour maths; AI breakdown JSON parsing.
- **Database tests:** every role (owner, editor, viewer, outsider) against every table’s row-level security.
- **End to end:** two test accounts in two browsers; one saves, the other sees it live, comments, and gets an alert from a seeded outlier.
- **Manual checks per release:** save once on each of YouTube, Shorts, TikTok and Reels in real Chrome, since page layouts change.

## Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| TikTok and Instagram terms forbid automated data collection; heavy reading can get accounts flagged | Read only on a member’s own click or visit, never crawl; no proxies or fake accounts |
| Page layouts change and readers break | One small reader per platform, fixture tests, blank fields instead of failed saves |
| Supabase project pauses after 1 week idle | Daily Cloudflare cron call keeps it active |
| YouTube API daily quota | About 2 to 3 units per tracked channel; similar-channel search cached and capped |
| Gemini Nano missing on weaker laptops | Fall back to a free Gemini key or Ollama, set per member |
| Free-tier rules change | Nothing locks us in: Postgres can move to PocketBase or self-hosted Supabase |

Not checked yet: Cloudflare Workers free-plan limits as of today, Meta app review for Business Discovery, TikTok oEmbed limits.

## Success criteria

- [ ] Save works from YouTube, Shorts, TikTok and Reels in one click
- [ ] A friend sees a new save within 5 seconds
- [ ] Viewers can’t edit; editors can’t remove members
- [ ] AI breakdown returns hook, structure and call to action for a saved video
- [ ] A tracked account’s 3x post creates an alert the next day
- [ ] Monthly bill stays at zero

## Open decisions

Defaults chosen in this plan, each changeable before the architect stage:

- Supabase cloud free tier over self-hosted PocketBase.
- AI order: Gemini Nano, then a free Gemini key, then Ollama.
- Alerts through Chrome notifications plus optional Telegram.
- Build order as in the phases, with Phase 1 and 2 as the first usable release.

Also open: fixed roles (owner, editor, viewer) are kept for version 1; Linkwarden-style separate create, edit and delete rights per member can come later if a friend needs them.

## Architecture

The approved plan’s architecture, with the tested database schema, is in Doc. One change from this plan: folders are a separate table inside a library, not nested libraries.
