# Video Library changelog

## 0.19.0 (Android app, web app, extension, database, functions), December 2026

- **Android app: a floating icon** over TikTok, Instagram, Douyin, RedNote and other video apps. Tap it to start auto scroll
  (your own waiting times, stop after so many), save or download the copied link, or add its creator to Competitors. It uses
  Android's accessibility service, only over those apps. Drag it anywhere; drop it on the ✕ to close it, and bring it back in
  the app or with the "Floating icon" Quick Settings tile.
- **Download on the phone**, from the Share menu or the icon: TikTok, Instagram, Douyin, RedNote, Facebook, X, Pinterest and
  Kwai, into the gallery (Movies/Video Library). It opens the video's own page in a small panel and saves the file that page
  lists. If the site shows a puzzle or sign-in page, you answer it yourself. Not YouTube or Snapchat; Weibo, Kuaishou,
  Likee and Bilibili are not proven.
- **Connect this phone**: one press in the app, one in your library; no key to find or copy. The app takes a key only with its
  own one-time code (15 minutes), keeps it locked with Android Keystore, and Disconnect cancels it in the library. The key can
  only add videos and competitors.
- **Links of ten more apps** can be saved: Douyin, Kuaishou, RedNote, Bilibili, Weibo, Facebook, X, Pinterest, Snapchat and Likee.
- **Add to Competitors from a phone** (Android and the iPhone Shortcut). YouTube and Instagram numbers are read at once
  instead of at the next daily run; TikTok's come with the extension; the other sites' creators are listed without numbers.
- **iPhone**: one Shortcut saves or adds a competitor, and AssistiveTouch can start it from any app. Apple lets no app put its
  own icon over other apps or scroll them.
- Competitors: an Instagram creator the official connection never read says so, and Get stats reads it with the extension.
- Checked on a virtual Android 14 phone (auto scroll in the real TikTok app) and in Chrome with made-up data; not on a real
  Android phone or an iPhone.

## 0.18.0 (extension), December 2026

- **The extension runs in phone browsers** that take Chrome extensions: Vivaldi on Android, Orion on iPhone (beta). It fills in
  the Chrome functions they may lack (`lib/phone.ts`), signs in with Google in a tab, and lets the page save files itself.
- **Auto scroll on YouTube's phone page**: 6 moves in 30 seconds on real Shorts.
- "Desktop site" has to be on for Instagram downloads: its phone page, signed out, lists no video file (the message says so).
- Checked in Chromium at phone size with those functions removed, on real pages; not on a real phone.

## 0.17.1 (extension), December 2026

- **yt-dlp is out again**, with its setup files and the `nativeMessaging` permission: YouTube often answered it with a "not a
  robot" question, every computer needed a setup, and it can't work on phones.
- Looked for a plain file on YouTube's own page, as on TikTok and Instagram: the one address it lists (360p) answers 403, the
  higher qualities have none, and a Short had none at all. So no YouTube download. Your own videos: YouTube Studio.
- Computers that ran 0.17.0's `helper/install.bat` keep one harmless Chrome setting; that version's `uninstall.bat` removes it.

## 0.17.0 (extension), December 2026

- **yt-dlp on your own computer** (Windows): the popup gets a Download button on YouTube videos, up to 4K, and "Another way:
  yt-dlp" on other sites. Chrome starts a small helper (`helper` in the extension's folder) for each video you press; two run
  at once, Stop keeps what arrived, and Download again goes on from there. One-time setup: double-click `helper/install.bat`.
  yt-dlp was picked over cobalt because it needs no server and knows far more sites.
- New permission `nativeMessaging`, only for that helper; it answers only this extension and runs only yt-dlp.
- It uses no cookies or sign-ins. YouTube sometimes asks whether you are a robot; then it says so and you try again later.
  YouTube's terms don't allow downloads without permission: for your own videos and ones you may use.
- **Auto scroll on YouTube Shorts** keeps its place (10 moves in 48 seconds on real Shorts; before, it lost it after one).

## 0.16.1 (not released), December 2026

- **Auto scroll on YouTube Shorts** still lost its place after the first video in 0.16.0: the box around all Shorts leaves
  the screen as you go down. Now checked with the built extension on real Shorts.

## 0.16.0 (extension), December 2026

- **Download from other sites**: on any page with a video, the popup shows it with a quality list and a Download button.
  It reads what the page already loaded (its players, the data they were given, streams the page fetched). A plain file goes
  to Chrome's downloads; a stream (HLS) is put together into one MP4 without re-encoding. Files go to
  `Video Library/<site>`. No new permissions: Chrome lets the popup read the open tab only when you open it.
- Never YouTube. Copy-protected and live streams are left alone, and the page says why. A mark inside the picture stays.
- Tried on X (its data only), Facebook, Threads, Pinterest, Kickstarter, TED, Streamable and Loom. Bilibili is written from its known page data,
  not tried: it refused the visit. A video inside another site's player has to be opened on its own page first.

- **Auto scroll on YouTube Shorts** went on for about five videos, said "Waiting for more videos" and stopped. It took the
  box around all Shorts for the video. It now finds each Short, and glides instead of pressing YouTube's own button.

## 0.15.1 (extension), December 2026

Found by using 0.15.0 on real TikTok:

- After a download the message says the quality the files really have ("480p to 720p"): many videos have no 1080p.
- The small download button no longer covers a video's length, and Start in the menus is no longer covered by other buttons.
- The quality list in the panel works with the arrow keys.

## 0.15.0 (extension and web app), December 2026

Downloads:

- **Quality in the creator panel**, with the size it makes for the ticked videos (or all loaded so far). Before, the panel
  used the last quality picked elsewhere without saying so.
- **One video** straight from a creator's page: a button on the tile under the mouse, and one on each card of the panel.
  **Download all** is in the panel too.
- **A folder for each creator**, inside Chrome's Downloads (Chrome lets no extension save elsewhere; another drive is picked
  in Chrome's own Settings, Downloads). The web app's Download asks for a folder as well.
- **Continue.** What is done is kept on this computer: after Stop, a closed window or a closed Chrome the button offers
  Continue, and starts only when pressed. Without internet a download waits. A file cut off halfway asks only for the rest.
- Web app: up to 50 creators in one go (20 before), **Continue** and **Try again** for the failed ones. A page that stays
  silent is opened once more before it is given up.

Auto scroll:

- **My own times:** up to 20 waits, one for each video, then the same order again or shuffled anew.
- **Stop by itself** after 10 to 200 videos.

## 0.14.0 (web app, database and daily check), December 2026

Tracking:

- **Growth.** Followers and total views gained in 7 and 30 days on each creator's card, and a chart on their page. The daily
  readings were always kept but never shown. YouTube's cover 30 days at most (its rules).
- **Honest 7-day numbers.** A video read only once showed "+0"; it now shows "—" until there are two readings.
- Saved YouTube videos of the last 90 days are read again every day, whether or not the creator is tracked. YouTube videos
  also get their length.
- A notice when the daily check has not read a tracked YouTube channel for 36 hours, with **Check now**.

Competitors and Library:

- Tracked creators first, the others one press away; search, and sort by followers, fastest growing or checked last.
- **Compare** two to four creators side by side.
- **What works for them**: openings, words, length and posting time of their better videos next to the rest (10 videos or more).
- Library: sort by **views per day**; **Save these filters** under a name (kept on the device).

Products:

- **Your cost, shipping and fees** give the profit for one sale, the most an ad may cost and the break-even ROAS. Without a
  cost it shows the affiliate commission, as before.
- **Stages**: Idea, Testing, Winner, Stopped.
- **Your videos**: views, ad spend and sales typed in the Pipeline, added up per product, what is left, and the best video.
- **Suppliers and other shops**: several prices and links for each product.

## 0.13.1 (web app), December 2026

- **Task alerts are easy to find.** The Work page has a **Turn on task alerts** button (on iPhone: how to add the app to the
  Home Screen first). It shows only where alerts can work and once the server has its alert keys (`VAPID_PUBLIC_KEY`,
  `VAPID_PRIVATE_KEY`), and goes away when they are on. The switch in Settings now says it covers tasks too.

## 0.13.0 (web app and database), December 2026

The pipeline, for making videos in bulk:

- **Types and steps.** An idea is a social video, an AI ad / UGC, an AI film / drama or a shop video, each with its own steps
  (brief, script, characters, shots, pictures, clips, voices, edit, claims and AI label check...). When the steps of a stage
  are ticked the idea moves on by itself. Ideas from before are social videos and need no ticking.
- **Add many.** Up to 200 ideas at once: a list (typed, or from any AI chat with a ready prompt), numbered episodes, or ad
  versions (every hook with every angle). Spreads them over days, with or without weekends, and between people.
- **Channels.** Add all the channels and accounts you post on at once (pasted links or names), each with its videos a week.
  The Channels view shows which one is running out: planned in the next 7 days against its goal, ready to post, late, and
  planned until when. Ideas go on one or many channels, each with its own Posted tick; Add many and Select share ideas out
  (one channel each, every channel with its own days) or put every video on all of them. The app does not post by itself.
- **Series or campaign** on each idea, to filter by. **Next episode** adds the one after the last, with the same look;
  **Make another** repeats an idea that worked.
- **Shots.** What each picture shows, what moves, what is said, how long. The look (characters, place, light) goes into every
  prompt, and can be put into the whole series. Copies prompts for any AI picture, video and voice tool; reads an AI
  chat's answer; starts from the script. No AI runs on the server for this.
- **Next step** view: ideas by the job they need next, so all voices or all edits are done in one go.
- **Results** view: views, ad spend and sales of posted ideas, the best first in each series (by sales for each 1 spent).
- **Select** many ideas: move, assign, type, platforms, dates, series, shot lists as a text file, delete.
- Search and filters by type, series, person and late ones. The CSV has the type, series and results, and only what is shown.
- **Fixed:** on phones, a finger on a card could not scroll the board (hold a card to drag it). Libraries with more than
  1000 ideas show all of them. The stage "Filmed" is now called "Made".

Working as a team:

- **Access per person** (Members): Manager (changes everything, gives out tasks, approves work), Editor, Team member (only
  their own tasks, plus the parts you switch on: Library, Competitors, Products, Pipeline, or just some of your channels;
  each "can see" or "can see and add") and Viewer. Pause someone without removing them. Invites carry the access. The
  database enforces it, not only the app. Everyone who was in a library keeps the access they had.
- **Names.** Videos, products, ideas, channels and tracked creators say who added them and when.
- **Tasks** (new **Work** page): give a whole idea, or one step of it, to one or more people with a deadline and
  instructions; many ideas at once with Select. They see the idea's script, shots and links with the task, and hand it in
  with a link (Google Drive, Dropbox...) and a note. Approve it, which ticks the step and moves the idea on, or send it back
  with a comment. Files are not uploaded to the library.
- **Results of the team:** approved, on time, sent back, late and waiting for each person, with the views and sales of the
  videos they worked on.
- **Alerts** on phones and computers that have them switched on: a new task, work handed in, work sent back or approved.
- **Find channels** (Competitors): YouTube channels with recent videos about the same thing, with YouTube's own numbers, to
  track with one press. 20 searches a day each, through YouTube's free official search. For TikTok and Instagram it opens
  their own search. Whether a channel is monetized is not shown: only the channel's owner can know that.

To install: run `20270104000014_v0130_pipeline.sql`, then `20270105000015_v0130_team.sql`; deploy `enrich-video`,
`track-accounts`, `quick-save` and `telegram-webhook`; then upload the web build. The extension has no other changes and the
Android app stays at 0.12.0.

## 0.12.0 (web app, Android app and extension), December 2026

- **Film.** Open an idea in the pipeline and press Film: a teleprompter with the hook, the script and the call to action, or
  your own words. Set the speaking speed and text size, mirror it, tap to pause. It says how many seconds it takes and keeps
  the screen on.
- **Post it.** One caption and set of hashtags, fitted to TikTok, Reels, Shorts and YouTube (characters left, Instagram's five
  hashtags, YouTube's title), each with Copy, a link to its upload page and a Posted tick. Posted everywhere: the idea moves to
  Posted by itself.
- **Test the other hooks.** Adds one idea for each other hook of an AI script, to post the same video with different openings.
- **To my calendar.** The Calendar page gives the plan as a file for a phone's, Google's or Outlook's calendar.
- **Folders** can be renamed and deleted (Library, with the folder picked). Deleting one keeps its videos.
- **Android app, fixed:** on Android 14 and newer the app closed with an error when a save had to wait for a connection, so
  nothing confirmed it. Turning the phone while a save was going out sent it twice. New button: Open your library.
- **iPhone, fixed:** a long product name made the Library page wider than the screen. Month buttons stay together.

To install: upload the web build, then the APK (signed with a new key: remove the old helper app first, then paste a save key
again). The extension has no other changes. No database or function changes.

## 0.11.0 (web app and extension), December 2026

- **Download all videos of a creator.** On a TikTok or Instagram profile, "Download all": all videos or the newest 10 to
  200, in the best or a chosen quality, into Downloads › Video Library › the creator's own folder, four at a time. Shows how
  many, MB and speed; skips videos downloaded before; Stop ends it. "Creator stats & sort" got "Download selected".
- **Downloads in the web app.** "Download" on a video, on ticked videos in the Library, on a creator, and "Download
  creators" for up to 20 creators at once (ticked or pasted links). The extension opens them one after the other in a window
  and the web app shows how it goes. Needs the extension on the same computer.
- **Best quality first.** One tap now takes the highest quality the site offers (it was the best one every player opens). The
  menu lists every quality and format, also Instagram's 360p to 640p, which were left out.
- **Fresher numbers.** "Refresh" on each TikTok and Instagram creator, and "Refresh TikTok & Instagram" for all tracked
  ones, read the real profiles again. Opening a tracked profile now updates it once an hour (was 6), and a visit just before
  tracking no longer holds back the first update. Numbers older than 3 days say so.
- **Posts a day.** Insights and "Creator stats & sort" show posts a day. Posts a week was too high when a creator's older
  posts were known (8 posts in 90 days read as 0.9 a week instead of 0.6), and too low with old pinned videos.
- **Fixed:** a download whose server went quiet waited for ever; it now tries the next address after 20 seconds.
- New Chrome permission: downloads, to save into folders without asking for each file. No YouTube downloads.

To install: upload the web build, then reload the extension. No database or function changes. Android stays at 0.9.1.

## 0.10.0 (extension), December 2026

- **Download.** On TikTok and Instagram videos (TikTok's For You and Following too): one tap saves the video without the
  added watermark. The arrow beside it lists each quality the site offers (TikTok 1080p, 720p, 540p; Instagram 1080p, 720p
  and small ones), the cover at full size and "Copy caption". Your last choice becomes the one-tap quality; the first time
  it is the best one every player opens. Instagram's 1080p comes as separate picture and sound, joined on your computer.
- **Auto scroll.** Goes to the next video by itself on TikTok, Instagram Reels and YouTube Shorts, or down a creator's
  profile so more videos load for sorting. Set the speed (slow, normal, fast), the wait after each scroll (0 to 60 seconds)
  and whether each video finishes first. It pauses while you type, pause the video or leave the tab, gives way when you
  scroll yourself, and stops with its button or Esc.
- No YouTube downloads: its rules don't allow them. No new Chrome permission is needed.

To install: reload the extension. No database or function changes. Android stays at 0.9.1.

## 0.9.3 (web app and extension), December 2026

- **Covers.** "Send stats to Competitors" copied covers only for a creator's 12 most viewed videos, so saved videos with
  fewer views kept the site's own link, which stops working after a few days. Every saved video is now included, first.
- **Competitors.** Instagram Reels without a caption show as "Reel from" and their date instead of "Untitled video".

To install: upload the web build, then reload the extension. No database or function changes. Android stays at 0.9.1.

## 0.9.2 (web app and extension), December 2026

- **Sorting on TikTok and Instagram.** "Creator stats & sort" now opens a full grid of covers over the profile, sorted
  by views, likes, comments, shares, saves, engagement or date (press again to turn the order round). New videos join
  in the right place as you scroll. Cards show the rank, length, how many times the creator's middle video a video got
  (2× and up), and what share of viewers liked, commented, shared and saved (hover the numbers). A line sums up the
  creator (typical views, engagement, posts a week) and what works best for them (day, part of the day, hashtag).
  **Export CSV** and a List view are there too. The site's own page is never reordered or scrolled for you.
- **Covers.** TikTok and Instagram saves often had no picture, or lost it after a few days because those sites' picture
  links expire. The extension now takes the cover from what the page loaded and keeps a small copy (about 20 KB) in the
  library's own storage. Older saves get theirs when the video, or its creator's page with "Send stats", is opened.
- **Creators.** Picture, bio, link, verified mark and the platform's own category, next to followers, posts and views.
  Without a category the app shows a niche guessed from the bio and captions, marked "(guess)".
- **Likes, comments and saves missing on a creator's page** until you scrolled or reloaded: the first list could arrive
  before the extension was ready for it. It is now kept and used.
- **Wrong Instagram views.** While the mouse was over a Reel, its likes were read as views. Fixed.
- **Lost or doubled work.** Typed notes are saved when a video is closed with Escape or Back. Pressing Save or Post twice
  no longer makes two products or two comments.
- **Save page** starts on the library that is open, not the last one used.
- **Library** keeps its search, filters and sorting when a video is opened and closed, and closing goes back to the page
  it was opened from.
- **Removing a competitor** also deletes the posts tracking collected (the question says how many); saved videos stay.
- Dialogs of the app's own instead of the browser's, clearer messages for bad links, plain wording instead of setup notes,
  and the page buttons no longer cover TikTok's like, comment and share buttons.

To install:
1. Run `supabase/migrations/20270103000013_v092_covers_profiles.sql` (safe to run twice). It adds the creator columns and
   the `covers` storage bucket. Covers are public to anyone who has a picture's exact address; only a library's owner and
   editors can add or replace them.
2. Deploy the functions `enrich-video`, `track-accounts`, `ai-assist`, `suggest-tags`, `quick-save` and `telegram-webhook`.
3. Upload the web build, then reload the extension. The Android app is unchanged and stays at 0.9.1.

## 0.9.1 (web app, extension and Android app), December 2026

Fixes found by testing in a real browser:
- **"Gemini answered 503".** When the free AI is busy (Gemini answers 429, 500, 502, 503 or 504, or doesn't answer),
  the server now tries again up to 3 times (about 0.8 s, 2 s and 4 s apart, a little random, following Gemini's
  Retry-After when it sends one, and never waiting more than 10 s in all). If it is still busy, **Make my version**, the
  **UGC brief** and **Suggest tags** say "The AI is busy right now. Try again in a minute." (code `ai_busy`) instead of
  the raw status. The web app shows the same sentence for an older server's "Gemini answered 503" and for the AI
  breakdown with your own key. A wrong key or model name still shows its status, so you can fix it.
- **29 alerts at once after tracking a channel.** Tracking a new creator compared every video of its back catalogue
  with the others read in the same scan. Now the first scan of a creator only records a baseline and raises no alerts.
  After that, an outlier alert needs a video published (or, when the date is unknown, first seen) in the last 14 days,
  and each creator gets at most 3 new alerts per run, the highest first. The same holds for **Send stats to
  Competitors** from a TikTok or Instagram profile. Alerts you already have are kept.
- **Engagement "0.0%".** A video with 12.2M views and 3.24K likes showed 0.0%. Engagement now shows 1% or more with one
  decimal (9.0%, 12.3%), 0.1–1% with two (0.35%), below 0.1% with two significant digits (0.027%), exactly 0 as 0%, and
  unknown as "—": in the extension's Creator stats panel and the web app's Library cards and creator pages.
- **Instagram profile showed Posts "—" and Following "—".** Instagram's new profile header has no list items, so its
  counts ran together ("32,326 posts266m followers195 following") and only the followers (from the exact number in
  its title) were read. Posts, followers and following are now read wherever they sit in the header (any case of
  k/m/b, commas, simple local digits), and anything the header hasn't shown yet comes from the page description when
  it is this profile's.
- **Save buttons over TikTok's comments.** On a TikTok video with the comments / creator videos panel open, the Save
  and "+ Tag & note" buttons sat on top of it. They now move just left of the panel (or to the left edge when there is
  no room) and go back to the corner when it closes. Instagram reel windows are unchanged.
- **YouTube products listed twice, one with the link in its name.** A product on the shelf and the same product in the
  description ("… Flashlight Unavailable Home Depot homedepot.com/p/…?srsltid=…") are now one entry. Names lose web
  addresses, stock words (Unavailable, In stock, Sold out…) and the shop's own name at the end; product links lose
  click tracking (srsltid, utm_*, gclid, fbclid, gbraid, wbraid, gad_source, fp=ggl, source=shoppingads and the
  like) but keep the product page and its ids; the same product (same page, or the same name ignoring case, spaces and
  punctuation) is listed once, keeping the cleaner name and the price and shop from either. Instagram product tags too.
- **Week plan cut names to "Muhamm…".** Names now wrap onto a second line in a wider column.

Deploy, in this order:
1. Run `20270102000012_v091_alert_limits.sql` in the Supabase SQL editor (safe to run twice; it only replaces
   functions and the outlier trigger, and deletes nothing).
2. Deploy the functions from the 0.9.1 folder: `ai-assist.js` and `suggest-tags.js` (JWT settings unchanged).
   `track-accounts` and `enrich-video` have no changes.
3. Upload the web build (`video-library-web-0.9.1.zip`) to Pages; `/download` then has the 0.9.1 extension and APK.
4. Load the new extension (unzip over the old folder, press reload on `chrome://extensions`, then reload open TikTok,
   Instagram and YouTube tabs). The Android app has no changes besides its version (0.9.1, versionCode 13); installing
   it is optional.

## 0.9.0 (web app, extension and Android app), December 2026

Creator stats and sorting:
- **Creator stats on profiles.** On a TikTok profile, an Instagram profile and a YouTube channel page the extension shows
  **Creator stats & sort** above the Track button. It shows followers (subscribers on YouTube), following, total likes
  (TikTok), videos uploaded (posts on Instagram) and total views (YouTube). The popup shows the same numbers on a profile.
- **Sort a creator's videos.** The panel lists the videos the page has loaded, with views, likes, comments, shares, saves,
  engagement % and upload date. Sort by any column, most or fewest first, and set a minimum number of views. It says "47
  videos loaded — scroll the page to load more" and grows as you scroll. TikTok's own grid is never reordered.
- **Keep what you find.** **Save selected to Inbox**, **Save top 10** (the 10 highest by the column you sorted), and
  **Send stats to Competitors** (the creator's numbers and every loaded video, in one go; it also tracks the creator).
  Loaded videos are kept as the creator's tracked videos: they don't fill your Library, only the ones you pick go to the
  Inbox.
- **Competitors page.** Each creator is a card: followers or subscribers, videos, total likes (TikTok), total views
  (YouTube) or following (Instagram), when it was checked and where the numbers came from, and their **Top 5** or
  **Lowest 5** videos by views. **All videos** opens a page with every known video of that creator, sortable by views,
  likes, comments, shares, saves (TikTok), engagement or date, either way; YouTube channels can show Shorts or long videos
  only.
- **Library sorting.** Newest or oldest saves, most or fewest views, most or fewest likes, most comments, engagement %
  (calculated) and outlier score. Videos with no number yet always go last, whichever way you sort, and the Library says
  how many. Cards also show comments and engagement. New **YouTube Shorts** filter.
- **YouTube channels** now get subscribers, videos and total views every day from YouTube's official API, plus their
  newest 200 uploads once a week (for Top videos) and the newest ones on other days. **Check now** does the same at once.
  **Instagram** Business and Creator accounts get followers, posts, and each recent video's likes, comments and (Reels
  only) views.

What each platform gives for free, and what it doesn't:
- **YouTube** (official Data API, with the existing key): subscribers (rounded by YouTube, hidden when the owner hides
  them), public videos, channel views, and each video's views, likes and comments. No shares, saves or total likes.
  Numbers are refreshed within 30 days and anything older isn't shown, as YouTube's rules ask. YouTube pages are never
  read for numbers.
- **Instagram** (official Graph API, Business and Creator accounts only): followers, posts, and each video's likes and
  comments; views for Reels only. There is no account total of likes or views. On a profile page the extension reads
  what the page shows (followers, following, posts, the views on the Reels tab, and likes and comments as the page loads
  them).
- **TikTok** has no free API for other creators. Numbers come only from the profile page you have open: followers,
  following, total likes, videos, and each loaded video's views, likes, comments, shares and saves. There is no total
  views figure.
- Nothing is crawled or scrolled for you: the extension reads only what the open page has already loaded, including the
  video lists the page itself fetched as you scrolled. A number that isn't known shows "—" with the reason, never 0.
  Engagement % = (likes + comments + shares + saves) ÷ views, calculated by Video Library.

Fixed:
- **"+ Tag & note" cut off at the right edge on TikTok profiles.** The page button's hidden buttons were never really
  hidden (their own style beat the hidden attribute), so "+ Tag & note" and an empty product button showed on profiles.
  Hidden now means hidden, every page button fits the window (at most the window's width less 40 px), and profiles show
  only the Track pill and **Creator stats & sort**.
- **No Track button on an Instagram profile's Reels tab** (instagram.com/name/reels/). That address was taken for a
  video page. A Reel or post has a code after reel/, reels/, p/ or tv/; /name/, /name/reels/ and /name/tagged/ are the
  profile. Pasting a /name/reels/ link on the Competitors page works too.

Deploy, in this order:
1. Run `20270101000011_v090_creator_stats.sql` in the Supabase SQL editor (safe to run twice). It adds the totals and
   counts columns, the trigger that keeps each video's latest counts, `record_creator_stats`, `creator_top_videos`, and
   two functions for the daily run only (`upsert_tracked_videos`, `expire_old_youtube_stats`). It fills the new columns
   from the numbers you already have.
2. Deploy the functions from the 0.9.0 folder: `track-accounts.js` and `enrich-video.js` (JWT checking stays off for
   track-accounts as before).
3. Upload the web build (`video-library-web-0.9.0.zip`) to Pages; `/download` then has the 0.9.0 extension and APK.
4. Load the new extension (unzip over the old folder, press reload on `chrome://extensions`, then reload open TikTok,
   Instagram and YouTube tabs; the new page-world reader starts with the page). The Android app has no changes besides
   its version (0.9.0, versionCode 12, same signing key); installing it is optional.
Before step 1, the Competitors page shows followers only and says the update is needed, and the extension's Send buttons
say so too; everything else keeps working.

## 0.8.4 (web app, extension and Android app), December 2026

Products from YouTube and Instagram:
- **Products (N) on YouTube videos and Shorts.** The extension reads the products YouTube shows for the video you're
  watching: the product shelf under the video, the **View products** list and the Shorts product panel once it's open
  (name, price as shown, shop, picture and link), and shop links in the video's description (Amazon, amzn.to, Etsy, eBay,
  AliExpress, Temu, Walmart, Shopify stores, TikTok Shop and other shop or product pages), named by the words on their
  line ("Keyboard I type on: amzn.to/…"). YouTube's own `youtube.com/redirect?q=` links are unwrapped from their own
  address; nothing is opened or fetched. The creator's social links, other videos and hashtags are never listed.
- **Products (N) on Instagram Reels and posts.** Once you open the product tags list (**View products**, the shopping
  bag), the extension reads each tagged product's name, price, shop and link (`l.instagram.com` links unwrapped the same
  way). Nothing is read while the list is closed.
- **Tick and save.** The orange **Products (N)** button on the page (under the Save button; on the player on YouTube
  watch pages) and a **Products (N)** section in the popup list every product with a tick (all ticked). **Save N
  products** saves them to Products in your current library and links them to the video (the video is saved first if it
  isn't yet). TikTok videos with several TikTok Shop products use the same list; one product keeps its one-click button.
- **Nothing found?** It says "No tagged products shown on this page. Open the video's product list and try again.",
  with **Look again** and **Add product by hand** (name, link, price; the video's link is filled in as "Found in").
- **Products remember where they were found.** New columns `products.source_video_id` (the video, same library only)
  and `products.source` (TikTok page, YouTube product list, YouTube description link, Instagram product tag, pasted, by
  hand). The Products page shows "Found in <video> · YouTube product list".
- **Web app, Paste a product:** accepts YouTube and Instagram redirect product links, and has **Found in video** for the
  YouTube, Instagram or TikTok video it came from (that video must already be in the library). Pasting a copied
  description with both links fills both boxes. A video link in the product box says where to put it instead.
- Settings: the "Save product" choice now covers TikTok, YouTube and Instagram.

What can't be read, and why:
- **The YouTube Data API has no product data.** Products tagged on a YouTube video (YouTube Shopping) are only on the
  watch page, so they're read from the page you have open, and only when YouTube shows them there.
- **Instagram's official API only returns product tags for the signed-in account's own posts**, not for other people's.
  Other accounts' tags can only be read from the page, and only once their product list is open.
- Neither site is scraped or crawled: the extension reads only the page you're looking at, and the server uses only
  YouTube's Data API and TikTok's public oEmbed as before.

Fixed:
- **"Already in viral, saved by you" on a brand new save.** The same save could go out twice: the web app's outbox
  added a new save as "due now" in the shared browser storage, so a second open tab of the app (or the installed app
  next to a browser tab) could pick it up and send it at the same moment. The second send found the row the first had
  just made and answered "Already in …", and that answer could replace the first "Saved". Now the tab that adds a save
  holds it from the start, a late "exists" never replaces "Saved" for the same save, and the database answers "saved"
  for the same save sent twice (same `client_id`), from every path (web, Android, Shortcuts, Telegram). Only a real
  second save of a video says "Already in".
- **A TikTok link saved from the web app got no title or thumbnail.** Details are asked for only after an answer of
  "saved", so the wrong "Already in" above meant they were never asked for. Now the database also says when a video
  still has no title (`needs_details`), and the app and `quick-save` ask for its details then too. The TikTok lookup
  itself was made sturdier: it asks TikTok's public oEmbed about the video's own page without tracking parameters, sends
  a plain client name and asks for JSON, reads an error answered as 200, and fills the title and thumbnail even when the
  creator's account can't be written (before, a failed account write lost both). The browser's details request falls
  back to a plain request when the browser refuses a `keepalive` one. To fix a video saved without details, save its
  link again or press **Refresh details** on it.
- **Garbled hashtags in titles** ("I bought the first 3 … I saw… #c#carterpcstech #"). Titles are now tidied the same
  way wherever they're read (the extension's page reader, the YouTube Data API, TikTok oEmbed): a cut-off hashtag glued
  to the one it came from goes, glued hashtags are split, a lone "#" goes and the same hashtag twice is kept once. Every
  place that shortens a title or caption (popup, search, alerts, hooks, the page button) now cuts on a whole word and
  never leaves half a hashtag. Hooks drop trailing hashtags whole. Refresh details puts the tidy title on a video saved
  before.

Which account, which library:
- The extension popup and the web app (sidebar and Save page) say where a save goes and who is signed in, together:
  "Saving to yt viral · signed in as Sam (Google)". The account button and Settings say whether the account signs in
  with Google or email.
- The sign-in screens (extension and web) explain that a Google account and an email-and-password account are
  different accounts with their own libraries, and the extension always offers **Continue with Google** unless the
  library says Google is off (it used to hide it whenever the settings couldn't be read, e.g. offline).

Deploy, in this order:
1. Run `20261231000010_v084_product_source.sql` in the Supabase SQL editor (safe to run twice). It adds the two product
   columns and a same-library check, updates `save_product` and `save_link_core` (same save twice answers "saved";
   answers `needs_details`). If 0.8.2's `20261231000009_v082_resave.sql` isn't in yet, run that first.
2. Deploy the functions from the 0.8.4 folder: `quick-save.js`, `enrich-video.js`, `track-accounts.js` and
   `telegram-webhook.js` (each is one file; keep JWT checking off for quick-save, track-accounts and telegram-webhook as
   before).
3. Upload the web build (`video-library-web-0.8.4.zip`) to Pages; `/download` then has the 0.8.4 extension and APK.
4. Load the new extension (unzip over the old folder, press reload on `chrome://extensions`, then reload open YouTube,
   TikTok and Instagram tabs). The Android app has no changes besides its version (0.8.4, versionCode 11, same signing
   key); installing it is optional.
Older parts keep working before step 1: saves answer as before, products save without a source, and the Products page
loads without the new columns.

## 0.8.3 (web app only), December 2026

Saving on the Save page is much faster:
- **A video link is saved in one quick step.** YouTube (watch, Shorts, youtu.be, live), TikTok video and Instagram Reel or
  post links are read in the browser and saved straight into the library database, which is always running. Before,
  every save went through the `quick-save` server function, which can take 1 to 3 seconds to start when it hasn't run
  for a while, plus an extra round trip to Europe and back. TikTok and Instagram *share* links (vm.tiktok.com,
  vt.tiktok.com, tiktok.com/t/, instagram.com/share/) still go through `quick-save`, which opens them first; so do
  imports, the Android app, Shortcuts and Telegram.
- **You see it at once.** The save shows straight away as **Saving…** with the platform and the video's ID, then
  **Saved** (or "Already in …"). The button says Saving… and then Saved, and offline "Will send by itself" (saves made
  offline still wait and send by themselves). Title, thumbnail and views are asked for right after, without holding the
  save, and asked again once if the first ask fails. Friends who turned on alerts are still told.
- **Same library, folder, tags and note as before.** Both ways send exactly the same details; with no library picked the
  server uses your current library.
- **The app opens faster** on a device you've used before: it no longer waits for the network to confirm your sign-in or
  to read your libraries before showing them (both are checked again right after).
- `quick-save` lets browsers remember its "may I send?" check for 2 hours instead of 5 seconds (one round trip less for
  share links).

Deploy, in this order (0.8.2's steps 1 and 2 are included if they haven't been done yet):
1. If not done yet: run `20261231000009_v082_resave.sql` (from 0.8.2) in the Supabase SQL editor. No new migration in 0.8.3.
2. Deploy the `quick-save` function from `v0.8.3/quick-save.js` (it has 0.8.2's "Connected as" change plus the 2-hour
   preflight header; use it instead of 0.8.2's file).
3. Upload the web build (`video-library-web-0.8.3.zip`) to Pages. `/download` keeps the 0.8.2 extension and APK, which
   are unchanged.

## 0.8.2 (web app, extension and Android app), December 2026

Accounts:
- **Extension: Sign out and Switch account.** The round button at the top right of the popup shows who is signed in
  (name and email) with **Switch account** and **Sign out**; the Settings tab and the extension's settings page show the
  same. The settings page now has its own sign-in form when you're signed out.
- **Google shows its account list** (in the extension and the web app), so Switch account can pick another Google
  account instead of signing the last one straight back in.
- **Nothing of one account is used for the next.** Signing out clears the extension's remembered libraries, "Saved"
  labels, picked library, alert notifications and the icon count; open YouTube, TikTok and Instagram tabs drop their
  "Saved" label at once. Saves that hadn't sent yet stay on the computer for the account that made them and are only sent
  when that account signs in again (another account sees how many wait and can remove them).
- **Signing out of one place no longer signs you out everywhere,** and it works offline (before, the extension's or the web
  app's Sign out ended every device's sign-in, and did nothing without a connection).
- **Web app: Switch account** next to Sign out in the sidebar, under More on phones and at the top of Settings. Signing out
  turns off push alerts for that account on this device and clears this browser's remembered choices (library, last
  folder and tags). If saves are still sending, it says they stay for you and asks once more. The sign-in screen says who
  was signed out.
- **Android app: "Connected as …"** shows whose account the save key saves to, and **Remove save key** lets you use another
  account's key (it asks first when saves are still waiting, since they'd go to the old account's library).
- When a sign-in runs out (or is ended on another device), the extension says so on its sign-in screen and fills in your
  email.

Fixed:
- **Saving a video again brings it back.** A video removed from the Library, or one that came in from competitor
  tracking, answered "Saved" but stayed hidden, so nothing new showed in the Library. Saving it now puts it back (phone
  saves put it in the Inbox). The page button and the popup only say "Saved" for videos the Library shows, and saving one
  that's already there says "Already in …". A note typed when saving again is kept under the old one (it was dropped).
- Plain words instead of raw errors ("Wrong email or password." instead of "Invalid login credentials", "Couldn't reach
  Video Library" instead of "Failed to fetch"), in the extension and in the web app's error messages.
- The extension popup could show "Loading…" for up to 30 seconds offline; it now opens within 4 seconds. The web app did
  the same on start and could spin forever when your libraries couldn't be read; it now offers Try again.
- Right after signing in, the toolbar count, popup search and the Track button showed nothing until the popup's Save tab
  had been opened.
- A save made while signed out went into the outbox and was later refused, or sent by whoever signed in next; it now
  says to sign in first.
- Saves waiting in the outbox were marked as refused if you signed out before they went.
- Scripts inside YouTube, TikTok and Instagram pages can now only save, look up and track; signing in or out, settings
  and AI keys answer only the extension's own popup and settings page. Every request to the extension gets an answer
  (opening a tab that failed left the page button waiting).

Deploy, in this order:
1. Run `20261231000009_v082_resave.sql` in the Supabase SQL editor (safe to run twice).
2. Deploy the `quick-save` function from `quick-save.js` (adds "Connected as" for the Android app; everything else is
   unchanged).
3. Upload the web build (`video-library-web-0.8.2.zip`) to Pages; `/download` then has the new extension and APK.
4. Load the new extension (unzip over the old folder, press reload on `chrome://extensions`) and install the APK over the
   old app (same signature, the save key stays).

## 0.8.1 (web app and extension), December 2026

Fixes for what happened when saving a YouTube video with the page button:

- **One library everywhere.** The library you pick in the web app is now the one the extension, the Android app,
  Shortcuts and Telegram save into. Picking another library in the extension popup changes it for that browser until
  you close it. (Before, the extension kept its own choice, so a save could land in "yt viral" while the web app showed
  "viral".)
- **Video links open the right library.** Opening a saved video from the extension (Open, Recent saves, alerts) now
  switches the web app to the library the video is in. The video panel shows loading while it loads (it used to say
  "This video is gone" until the answer came), offers **Switch to …** for a video in your other library, and only says
  "not found" when it really can't be seen. The Library list also refreshes when you come back to the tab.
- **Titles instead of codes.** A YouTube video reached by clicking around YouTube (no page reload) is now saved with its
  title and channel, read from the video's own heading on the page, never from the list of other videos. The popup reads
  the saved video back and shows its title once the server fills it in. If Chrome stops the extension's background
  worker before the server answered, the details request is sent again a minute later.
- **Clear Save button on YouTube.** It sits on the video you're watching (top left of the player, bottom left once you
  scroll down), never over the list of other videos on the right. It names the video ("Save “One Punch Man vs…”"), and
  after saving says "Saved to yt viral · Open"; clicking it then opens the video in that library.

Deploy: no database or function changes. Upload the new web build to Pages, then the extension zip (also on
`/download`). The Android app is unchanged (0.8.0).

## 0.8.0 (web app, extension and Android app), December 2026

Web app:
- **Hook swipe file.** On Hooks, tick the hooks you like (or use everything shown) and get them grouped by hook type:
  **Copy all**, Markdown, a spreadsheet, or a page to print or save as PDF.
- **Suggest type.** A hook with no hook type gets a **Suggest type** button: the free AI on the server says which type it
  is and you tap to add it. Up to 10 ticked hooks at once. Each press counts toward your daily AI limit.
- **Save idea.** On any video, plan your own version: angle, product, who makes it, status (Idea, Scripted, Filmed,
  Posted) and a day. Title and hook are filled in for you.
- **Week plan.** Who is making what, day by day, with ideas that still need a day underneath. A simple list on phones.
- **Paste a product** by its link (and a name) on Products or on a video. The same link twice stays one product.
- **Made for phones.** Switch library on your phone, bigger buttons and fields, dialogs that slide up from the bottom
  with their buttons always in view, and Save that stays in reach while you pick tags.

Extension:
- **Save product.** On a TikTok video that shows a TikTok Shop product, or on a TikTok product page, press **Save
  product**. It goes to Products with the price as the page shows it, linked to the video (the video is saved too if it
  wasn't yet). Only what that page already shows is read. Turn it off in Settings.
- Settings now apply in tabs that are already open, without reloading them.

Android app:
- Sharing a web page, a product or some text now says at once that it isn't a video link, instead of keeping it as an
  offline save and refusing it later.

Fixed:
- Music-video titles like "Singer - Song (Official Video) (4K Remaster)" or "SONG M/V" gave no hook at all. Labels like
  these are now removed wherever they are in a title before it's judged.
- On TikTok and Instagram, moving to another video without reloading could save the first video's caption, counts or
  picture with the new link.
- Moving quickly between videos could leave the video panel showing the previous video.
- The video panel was wider than a small phone's screen and scrolled sideways.
- The extension's retries for offline saves and its alert checks could stop after Chrome restarted, until the extension
  was reloaded.

Deploy: run `20261230000008_v08_ideas_products.sql` (adds the idea angle, the product's price as shown and
`save_product`; safe to run twice), then the web build, and the extension zip and APK on /download. No function or
secret changes.

## 0.7.0 (web app, extension and Android app), 28 December 2026

Extension:
- **Tag while you save.** After the instant save, press **+ Tag & note** on the page: pick hook and format chips from your
  library, type a new tag, pick a folder or add a note. The save itself never waits for it. Works on videos already saved too.
- **Track a creator from their profile.** On a YouTube channel, TikTok profile or Instagram profile, press **Track** (or
  Alt+Shift+T) and they're in Competitors, checked the same free, official way as before. **Tracked** opens Competitors.
- **Search your library from the toolbar**: titles, captions, notes, creators and tags. Arrow keys and Enter open it in the library.
- **The icon's count** shows unread alerts, else how many videos wait in your Inbox. Pick what it shows in Settings.
- **New settings page** with every keyboard shortcut and a Change link: Alt+Shift+V opens the popup, S saves, L opens the
  library, T tracks the creator.

Android app:
- **Recent saves** on the main screen, with how each went (Saved, Already saved, Waiting to send, Refused). Tap one to open it.
- After you share, a small card shows the answer with **Add note**. Leave it and it closes by itself.
- Dark mode, following your phone.

Web app:
- **Hooks are real opening lines.** Long YouTube videos use their title (or the AI hook you kept), never a line from the
  description full of links, credits or "subscribe". Shorts, TikToks and Reels use the caption's first sentence only when
  it reads like a hook. Each hook says where it came from.
- **Opens faster.** Each page downloads the first time you open it (the start-up download is about 40% smaller).

Fixed:
- A short horizontal YouTube video (like a 19-second clip from a watch link) was called a Short. Shorts are now told apart by
  their shape, which YouTube reports, not by length. Older ones are rechecked by the daily run (50 a day) or by Refresh
  details; only the ones YouTube says are wider than tall change.
- A TikTok profile tracked with capital letters never picked up posts when someone opened it.
- A note sent with a link that was already saved was dropped if the video had a note; it's now added underneath.
- Calendar Undo could fail after moving the same idea twice.
- Settings could leave the Telegram field greyed out after a failed load; the alert level didn't update when changed elsewhere.
- Import could start with nothing ticked. Study mode and the Products page downloaded far more than they showed.

To install: run the database update `20261229000007_v07_format_check.sql` first, then redeploy `track-accounts`,
`enrich-video`, `quick-save` and `telegram-webhook`, then put the web app online and update the extension and the Android
app. No new keys or secrets are needed. Chrome may ask you to allow the new keyboard shortcuts.

## 0.6.0 (web app, extension and Android app), 28 December 2026

New things for making content:
- **Hooks page.** Every opening line the team has saved, from AI breakdowns and from the first line of captions, sorted by
  how well the video did. Filter by hook type, format, platform or words. See which hook types get the most views.
  Copy a hook, or press **Use this hook** to start a new pipeline idea with it.
- **Make my version.** On any saved video, the free AI writes three hook options, a beat-by-beat outline (what to say and
  what to show), text for the screen, a call to action, a caption and hashtags, for your product, niche, platform and
  length. Save it straight to the pipeline.
- **Creator brief.** A brief you can send to a UGC creator, or follow yourself for a faceless edit: who they play, the hook,
  a shot list with timings, b-roll, the call to action, do's and don'ts and what to hand in. Copy or print it.
- Each person can make 30 scripts, 30 briefs and 100 tag suggestions a day with the shared free AI key.
- **Products page is now a research board.** For each product: what one sale pays you, the videos selling it, total and
  average views, how many creators sell it, views gained in the last 7 days, the best hook, and a "winning angle" you write.
  Sort by momentum, views, earnings or number of videos.
- **Competitor insights.** For each creator: posts a week, their usual views, how often a post becomes an outlier, the day
  and time of day their posts do best (in your own time zone), their formats and top tags.
- **Posting plan.** Pipeline ideas now hold the hook, notes, product, an AI script or brief, and where it will be posted
  (TikTok, Reels, Shorts, YouTube) with a tick for each one once it's posted. Quick dates (today, tomorrow, next week).
  On the calendar, drag an idea to another day (with Undo), press + on a day to plan something, filter by platform; on a
  phone the month also shows as a list.
- **Share a folder read-only** with a client or a creator. They open the link without signing in and see the videos, views,
  hooks and format tags only. Links can end after 7, 30 or 90 days, or be turned off at any time.
- **Export to a spreadsheet (CSV)** from the Library (what's filtered), the Pipeline and the Hooks page.
- **Refresh details** on a video, or on several at once, and the daily check now fills in videos that were saved before
  their title and thumbnail could be read.
- Small things: Undo after archiving, an offline bar, grey placeholders while lists load, Escape closes only the top
  window, works on narrow phones (360 px) and in light and dark.

Fixed:
- Very big numbers: the extension showed "6283M" instead of "6.28B". The web app and extension now share one way of
  showing counts (6.28B, 1.98B, 32.5M, 12.3K) and read counts correctly even when they arrive as text.
- A YouTube video saved before the YouTube key was set showed only its id ("jNQXAC9IVRw", no views). It now fills in by
  itself in the daily check, or straight away with Refresh details.
- Typing a note in the video panel and moving to the next video with j/k could save the note on the wrong video.
- When a friend saved something, the cursor could jump out of the comment or note you were typing.
- The Library loaded tracked posts together with saved ones and stopped at 2,000, so busy tracked accounts could hide
  older saves. It also downloaded every view reading ever taken for each video. Both are fixed, and it says when a list
  is cut short.
- "Overdue" used the UTC date, which was wrong every morning in Australia.
- Inbox Undo after filing a video didn't put it back properly; arrow keys still swiped cards while a window was open.
- The same tag could be saved twice with different capital letters.
- Mark all read sent one request per alert.
- The profile name in Settings could appear empty until a reload.
- The AI tag button could crash, and stayed silent when a video had no words yet.
- Opening the download page could replace the app's saved copy used when offline.
- A library's owner could be changed by editing the database row directly; the database now refuses it.
- Refreshing as a viewer now says plainly that viewers can't change videos.
- The shared AI key had no limit per person.

To install: run the database update `20261228000006_v06_creator_tools.sql` first, then deploy the new `ai-assist`
function and the updated `enrich-video`, `suggest-tags` and `track-accounts` functions, then put the web app online and
update the extension and the Android app. No new keys or secrets are needed.

## 0.5.1 (extension), 27 December 2026

- Fixed: after updating the extension, open tabs kept the old page script. The page's Save button stuck on "Saving…" and
  the popup said "No video on this page". Now the extension puts its script back into open YouTube, TikTok and Instagram
  tabs by itself, the popup reads the video from the page address when it has to, and every wait has a time limit with a
  clear message and Retry.
- The popup works on any page: paste one or many links to save them, see your last 8 saves, and open the library.
- Uses Chrome's "scripting" permission (no new install prompt), only for its own page script on the video sites.

## 0.5.0 (web app, extension and Android app), 27 December 2026

- Saving is instant everywhere. The web app keeps each save in a queue on the device, says Saved straight away, and sends
  it in the background with automatic retries. Recent saves shows how each one went (sending, saved, already in the
  library and who saved it, or why it failed, with Retry).
- Paste up to 50 links at once to save them all.
- Nothing waits forever: every step has a time limit and a clear message.
- Extension: Saved as soon as the library has it, "Saved by <name>" on videos already in your library, a clear reason
  and Retry when something fails, and right-click any video link to save it without opening it.
- Android app: time limits on every request, and saves made with no signal are sent once you're back online.
- Library: search every word, filter by who saved it and when, select several videos to tag, move, archive or add to the
  pipeline, keyboard shortcuts, and Copy link / Copy hook on each card.
- This week: the week's biggest outliers and most viewed saves, who saved most, and the hooks and formats that came up.
