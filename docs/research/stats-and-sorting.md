# Creator stats, sorting and product tags: how other tools do it

Desk research, 28 Dec 2026. Sources are public pages, public docs and open-source code only. No sign-ins and no decompiling.
Labels used below: **[V]** means I checked it in a source (linked). **[I]** means I inferred it and it should be confirmed in DevTools or by a test call.

## 1. Summary table

| Data point | YouTube | TikTok | Instagram |
|---|---|---|---|
| Followers / subscribers | **Free official:** `channels.list` statistics.subscriberCount, 1 unit, rounded down to 3 significant figures, hidden if the owner hides it [V] | **Free official:** none for other creators (Display API covers only the signed-in user) [V]. **In-page:** profile JSON `webapp.user-detail → userInfo.stats` [V path, I field names] | **Free official:** Business Discovery `followers_count` (Business/Creator targets only) [V]. **In-page:** profile header text [I] |
| Total videos | **Official:** statistics.videoCount (public videos only) [V] | **In-page:** `userInfo.stats.videoCount` [V via yt-dlp] | **Official:** `media_count` [V] |
| Total views / likes on the account | **Official:** channel viewCount [V]. Total likes: no field, you would have to add up per-video likes [I] | **In-page:** `stats.heartCount` (total likes) [I name] | No account total. Add up per-media counts, which is a derived figure [I] |
| Per-video views | **Official:** `videos.list` or the new `videos.batchGetStats`, 1 unit per 50 videos [V] | **In-page:** `/api/post/item_list` → `stats.playCount` [V code] | **Official:** `view_count` on Business Discovery media, Reels only, since Jun 2025 [V]. **In-page:** GraphQL `play_count`/`view_count` on the Reels tab only [V code] |
| Per-video likes / comments | **Official:** likeCount and commentCount [V] (likeCount can be missing [I]) | **In-page:** diggCount, commentCount, shareCount, collectCount [V code] | **Official:** `like_count`, `comments_count` [V]. **In-page:** like_count, comment_count [V code] |
| Top videos of a creator | **Official:** page the uploads playlist and sort locally (cheap), or `search.list order=viewCount` (separate 100 calls/day) [V] | **In-page only:** scroll the profile, catch item_list pages, sort locally | **Official:** page Business Discovery media and sort by view_count or like_count. **In-page:** Reels tab |
| Tagged products | **No API** [V] | **No official API for other people's videos** [I]. In-page only (TikTok Shop pages, product anchors) | `product_tags` only works if you are admin of the owner's shop, and never on Reels [V]. In-page only |
| oEmbed | n/a (Data API covers it) | Returns no counts. "Embed Videos will be deprecated soon" [V] | Needs an app token, gives no counts, author fields removed Nov 2025 [V] |

"Paid only" routes: the TikTok and TikTok Shop analytics SaaS tools below (Kalodata, FastMoss, Pentos, Exolyt), the ad-spy tools, and third-party scraping APIs. None of them is free beyond a trial.

## 2. Tool by tool

**Sort Feed – TikTok & Instagram Sorter** (sortfeed.io, store id gabcc…) [V]
- Ranks the posts already loaded in the tab by views, likes, comments, shares or date. Works on profiles, feeds, hashtag pages and IG Reels. Auto-scrolls to load more.
- Free tier: "local sorting of the latest 25 visible posts" plus a light CSV export. Pro costs $12/month or $108/year and adds unlimited sorting, full export and 500 AI credits.
- Needs no TikTok or IG password. A Sort Feed account is optional.
- Its terms forbid reverse engineering.
- Sources: [store](https://chromewebstore.google.com/detail/sort-feed-tiktok-instagra/gabccihfalldbkbafogodoelhknbodbo), [site](https://sortfeed.io/), [privacy](https://sortfeed.io/privacy), [terms](https://sortfeed.io/terms).

**Feed Sorter For TikTok & Instagram** (ovszon.com, store id bmljp…) [V]
- This is a different product from Sort Feed. The brief merged the two names.
- About 100K users, rated 3.6. Sorts posts on profile and search pages by views, likes, comments or date. Only sorts what is loaded, so you scroll first.
- TikTok is free. Instagram needs premium.
- Source: [store](https://chromewebstore.google.com/detail/tiktok-instagram-sorter/bmljpagafjlkebnopbdncpnifkknlobk).

**Open-source sorters** (read on GitHub)
- [andreadorizza/open-feed-sorter](https://github.com/andreadorizza/open-feed-sorter) is MIT licensed and the best reference. Its `docs/PLATFORM-APIS.md` and `ARCHITECTURE.md` explain how it works:
  - A MAIN-world script runs at `document_start` and wraps fetch/XHR. The isolated content script handles the UI. They talk via `postMessage`.
  - The tab reloads so the hook is in place for the first feed request.
  - The extension **never makes feed requests itself**. It scrolls the site's own grid and paces itself, with a watchdog of 4 tries at 3.5 s.
  - **Instagram:** `/graphql/query` and `/api/graphql`. Feed pages are recognised by their key, not the URL: `xdt_api__v1__feed__user_timeline_graphql_connection` for Posts, `fetch__XDTUserDict.clips_connection` or the older `xdt_api__v1__clips__user__connection_v2` for Reels. Per item: like_count, comment_count, play_count/view_count. Reels have no `taken_at`; the date comes from the media id (`(pk >> 23) + 1314220021721` ms).
  - **The Posts grid has no view counts at all.** Their doc says treating a missing value as 0 "is a real bug".
  - **TikTok:** `/api/post/item_list` → `itemList`/`item_list`/`aweme_list`, with stats.playCount, diggCount, commentCount, shareCount and collectCount. Pinned posts are kept out of the outlier baseline.
  - Tiles are cloned rather than rebuilt, because CDN image URLs are signed and expire.
- [Andrei-Alb/ttsorter](https://github.com/Andrei-Alb/ttsorter) and [isorter](https://github.com/Andrei-Alb/isorter) are MIT and use the same MAIN-world hook. They also download videos; skip that part.
- [khodor04/content-sorter-lite](https://github.com/khodor04/content-sorter-lite) is MIT. It reads TikTok's `__UNIVERSAL_DATA_FOR_REHYDRATION__`, `SIGI_STATE` and `__NEXT_DATA__` script tags, plus the DOM through MutationObserver.
- Many smaller ones exist (FeedRank, top-posts-for-instagram, viralspy). They follow the same patterns.

**TikTok profile JSON**
- yt-dlp ([tiktok.py](https://github.com/yt-dlp/yt-dlp/blob/master/yt_dlp/extractor/tiktok.py)) reads `__UNIVERSAL_DATA_FOR_REHYDRATION__ → webapp.user-detail → userInfo.(stats|statsV2).videoCount`, plus `userInfo.user.secUid`. Status code 10222 means the account is private [V].
- The stat names followerCount, followingCount, heartCount, videoCount and diggCount come from the [tiktokapipy UserStats model](https://tiktokpy.readthedocs.io/en/latest/generated/reference/tiktokapipy.models.user.UserStats.html), which uses snake_case. The camelCase names in the page JSON are [I].
- Single videos use `webapp.video-detail → itemInfo.itemStruct` [V yt-dlp].

**TikTok official APIs** [V]
- Display API ([user info](https://developers.tiktok.com/docs/en/tiktok-api-v2-get-user-info), [scopes](https://developers.tiktok.com/docs/en/tiktok-api-scopes)): follower_count, likes_count and video_count need `user.info.stats`, and the token belongs to the user who authorised it. So it only covers your own account.
- [Research API](https://developers.tiktok.com/doc/about-research-api/): only for "independent and academic researchers … non-for-profit". Not available to us.
- [Commercial Content API](https://developers.tiktok.com/products/commercial-content-api): EU ads only, gives ad reach and advertisers, no organic counts.
- [oEmbed](https://developers.tiktok.com/doc/embed-videos): no counts.

**YouTube tools: NexLev, ViewStats, vidIQ, TubeBuddy**
- [NexLev's privacy policy](https://nexlev.io/privacy-policy) says it "uses YouTube API Services". [ViewStats' privacy policy](https://viewstats.com/privacy) also cites YouTube API Services [V].
- Long-term history and estimates (RPM, revenue) are their own stored snapshots and models [I].
- Their extensions also read the open YouTube page [I].

**YouTube quotas** [V] ([quota page](https://developers.google.com/youtube/v3/determine_quota_cost), [revision history](https://developers.google.com/youtube/v3/revision_history))
- The quota model changed on 1 Jun 2026. `search.list` now has **its own bucket of 100 calls/day at 1 unit each**. The old "100 units per search" figure is out of date.
- New on 3 Jun 2026: [`videos.batchGetStats`](https://developers.google.com/youtube/v3/docs/videos/batchGetStats).
  - Up to 50 ids per call; returns viewCount, likeCount, commentCount, duration and publishTime.
  - Its own bucket: 10,000 calls/day, 600/min. An API key is enough.
- `channels.list`, `playlistItems.list` and `videos.list` cost 1 unit each, from the 10,000/day pool.

**TikTok Shop and ad tools** (all paid)
- [Kalodata](https://www.kalodata.com/knowledge.html): "collects publicly available TikTok Shop information", and its sales figures are "model estimates". 7-day trial [V].
- FastMoss: same model, public data plus estimates ([overview](https://www.influencers-time.com/kalodata-and-fastmoss-what-tiktok-shop-estimates-miss/)) [V].
- [Exolyt](https://exolyt.com/about-us): "public posts, public engagement". Free trial only [V].
- [Pentos](https://www.capterra.com/p/10007697/Pentos/): from $99/month, no free plan, no source named [V].
- [Foreplay's extension](https://chromewebstore.google.com/detail/ad-library-save-facebook/eaancnanphggbfliooildilcnjocggjm) saves from Meta Ad Library and TikTok Creative Center [V].
- [Minea](https://www.trendtrack.io/blog-post/minea-review): from $34/month, "scans 921M+ ads", method not stated [V].
- None of these tools has a free API we could use [I].

**Instagram** [V] ([Business Discovery](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-facebook-login/business-discovery), [reference](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/business_discovery), [changelog](https://developers.facebook.com/docs/instagram-platform/changelog), [rate limits](https://developers.facebook.com/docs/graph-api/overview/rate-limiting/))
- `view_count` was added on 16 Jun 2025, is "only available using the Business Discovery API for Instagram Reels", and counts Instagram views only.
- `plays` and `video_views` are deprecated.
- Age-gated accounts return nothing. Media is paged with before/after cursors.
- Rate limit for Instagram Platform Business Use Case: "4800 × Number of Impressions" calls per 24 h. The 200/hour × users figure applies to app tokens.

**Product tags**
- YouTube: there is no Shopping or product-shelf API in [YouTube's API list](https://developers.google.com/youtube/apis.md) [V].
- Instagram [`product_tags`](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-media/product_tags.md) needs an admin role on the owner's shop Business Manager. "Creator accounts are not supported" and "Reels … are not supported" [V].
- So other people's tagged products can only be read from the open page. That also matches what our 0.8.x extension already does.

## 3. Recommended design

**Extension, in-page, on the user's own scroll**
- Add a MAIN-world hook modelled on open-feed-sorter's adapters. MIT allows reuse; keep their notice.
  - On TikTok, catch `item_list` pages.
  - On IG, catch GraphQL feed pages by key.
  - On profile load, read the TikTok rehydration JSON for creator stats.
- Add a "Sort this profile" panel (most/fewest views and likes, newest/oldest). Keep pinned posts out of baselines.
- Never forge feed requests. Only drive the site's own scroll, with pauses, a cap (for example 300 posts) and a Stop button.
- "Track creator" / "Save stats" sends one snapshot (counts plus checked_at) to Supabase.

**Server (Supabase function + daily cron)**
- **YouTube:**
  - `channels.list` (statistics, contentDetails) costs 1 unit.
  - Page the uploads playlist at 50 per call, 1 unit each.
  - Get stats with `batchGetStats` from its own bucket, or `videos.list` at 1 unit per 50.
  - Example: a 1,000-video channel costs about 21 units from the main pool, plus 20 batchGetStats calls. That is roughly 400 full channel scans a day.
  - After that, refresh only the newest 50 videos daily: 2–3 units per channel.
  - Use `search.list order=viewCount` only for a quick "top 50" on huge channels, since that bucket allows just 100 calls/day.
- **Instagram:** Business Discovery from his own Professional account (already in v0.3). Page media and sort locally. Views exist for Reels only.
- **TikTok:** no official route for other creators. Use in-page snapshots only, refreshed when he or a friend visits the profile.

**Showing "not available" instead of 0**
- Make every count column nullable and add `stat_source` (api, page or share) and `stat_checked_at`.
- In the UI, show "—" with a reason, for example "Instagram shows no views for photo posts", "hidden by creator", "not loaded yet" or "TikTok: open the profile to refresh".
- Sort with nulls last in both directions, and say "12 videos have no view count".
- Show YouTube subscribers as "≈1.23M" because they are rounded.
- Label our own figures as "calculated by Video Library, not from YouTube". That covers outlier scores, totals summed from posts, and likes per view.

## 4. Risks

- **Platform terms.**
  - TikTok's terms ban extracting "any data or content … using any automated system or software" ([2023 copy](https://webcf.waybackmachine.org/web/20230708231534/https://www.tiktok.com/legal/terms-of-service?lang=hi-IN)). The live page was blocked to my fetcher.
  - Instagram's terms ban collecting information "in an automated way" without permission ([memo](https://opentermsarchive.org/en/memos/instagram-blocks-data-retrieval-and-clarifies-what-information-it-retrieves/)).
  - Reading responses the page already loaded, on the user's own scroll, is the lowest-risk version. Auto-scrolling is still automation, so treat it as a grey area. Keep it personal, slow and capped.
- **YouTube Developer Policies** ([policies](https://developers.google.com/youtube/terms/developer-policies), [derived metrics](https://developers.google.com/youtube/terms/derived-metrics-policy)) [V]:
  - Stats you pull without the channel owner's sign-in may be stored no more than 30 days, so refresh or delete them.
  - Derived metrics need a disclosure, and policy amendment acceptance for analytics use. They may not replace YouTube's numbers.
  - III.E.2 restricts aggregating data across different content owners. A cross-channel outlier board is a grey area; keep it personal and labelled.
  - Scraping YouTube pages is banned (III.E.6). So use the API for YouTube, not the page.
- **Rate limits.**
  - YouTube: the 10,000/day pool and 100 searches/day.
  - Instagram: limits depend on his own account's impressions, so a small account gets a small quota. Back off on error codes 4/17/32 [I].
  - TikTok/IG pages: too-fast scrolling can trigger checks or blocks [I].
- **Markup and JSON changes.** IG keys have moved before and old and new shapes run side by side for weeks [V open-feed-sorter]. TikTok's list key has 3 spellings. Keep both shapes, match by content rather than URL, keep fixture tests, and fail visibly ("couldn't read counts") rather than show zeros.
- **Data accuracy.** View definitions changed in 2025–26:
  - YouTube Shorts count every replay, and from Nov 2026 co-views are included.
  - Instagram `view_count` includes paid views.
  - Show `checked_at` with every number.
