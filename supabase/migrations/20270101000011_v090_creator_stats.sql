-- Video Library 0.9.0: creator stats and sorting.
-- * Competitors (accounts) keep their latest totals: followers or subscribers, following, total likes, videos (or
--   Instagram posts) and total views, with where they came from and when. Unknown stays NULL (shown as "—"), never 0.
-- * Each reading of an account goes into account_snapshots too (history), with the same new columns.
-- * Videos keep their latest views, likes, comments, shares and saves (filled by a trigger from video_stats, which gets
--   a saves column), with where they came from and when, so lists sort on the server and in the app cheaply.
-- * record_creator_stats: the extension sends what an open TikTok or Instagram profile shows (totals and the videos the
--   page has loaded) in one call. Those videos are stored as tracked rows of the creator (they don't show in the
--   Library unless "Show tracked" is on), and only the ones picked go to the Inbox.
-- * creator_top_videos: each creator's top and lowest videos by views, for the Competitors page.
-- * expire_old_youtube_stats: numbers from the YouTube Data API are kept 30 days at most (YouTube API policy); the daily
--   run refreshes them before then and calls this to drop what couldn't be refreshed.
-- Safe to run more than once. Row-level security is unchanged: these tables keep their library policies.

-- ---------- accounts: latest totals ----------
alter table accounts add column if not exists followers bigint;
alter table accounts add column if not exists following bigint;
alter table accounts add column if not exists total_likes bigint;
alter table accounts add column if not exists video_count bigint;
alter table accounts add column if not exists total_views bigint;
alter table accounts add column if not exists stats_source text;
alter table accounts add column if not exists stats_checked_at timestamptz;
-- When the server last read a YouTube channel's newest uploads (up to 200) for its top videos
alter table accounts add column if not exists uploads_scanned_at timestamptz;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'accounts_stats_source_check') then
    alter table accounts add constraint accounts_stats_source_check
      check (stats_source is null or stats_source in ('youtube_api', 'instagram_api', 'tiktok_page', 'instagram_page'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'accounts_counts_nonneg') then
    alter table accounts add constraint accounts_counts_nonneg check (coalesce(followers, 0) >= 0 and coalesce(following, 0) >= 0
      and coalesce(total_likes, 0) >= 0 and coalesce(video_count, 0) >= 0 and coalesce(total_views, 0) >= 0);
  end if;
end $$;
comment on column accounts.followers is 'Followers (TikTok, Instagram) or subscribers (YouTube, rounded by YouTube); null when unknown or hidden';
comment on column accounts.video_count is 'Videos uploaded (TikTok, YouTube public videos) or posts (Instagram counts photos too)';
comment on column accounts.total_likes is 'TikTok''s total likes (hearts); YouTube and Instagram have no such total';
comment on column accounts.total_views is 'YouTube channel views; TikTok and Instagram have no such total';

-- ---------- account history ----------
alter table account_snapshots add column if not exists following bigint;
alter table account_snapshots add column if not exists total_likes bigint;
alter table account_snapshots add column if not exists video_count bigint;
alter table account_snapshots add column if not exists total_views bigint;
alter table account_snapshots add column if not exists detail_source text;
create index if not exists account_snapshots_account on account_snapshots (account_id, taken_at desc);

-- ---------- video counts ----------
alter table video_stats add column if not exists saves bigint;
alter table videos add column if not exists views bigint;
alter table videos add column if not exists likes bigint;
alter table videos add column if not exists comments bigint;
alter table videos add column if not exists shares bigint;
alter table videos add column if not exists saves bigint;
alter table videos add column if not exists counts_source text;
alter table videos add column if not exists counts_checked_at timestamptz;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'videos_counts_source_check') then
    alter table videos add constraint videos_counts_source_check
      check (counts_source is null or counts_source in ('youtube_api', 'instagram_api', 'tiktok_page', 'instagram_page', 'youtube_page', 'oembed'));
  end if;
end $$;
create index if not exists videos_account_views on videos (account_id, views desc nulls last) where account_id is not null;

-- Each new reading becomes the video's latest counts. An API answer is taken as it is (a missing like count there means
-- hidden); a page reading never replaces a known number with an unknown one. Older readings never overwrite newer ones.
create or replace function keep_latest_counts() returns trigger
language plpgsql security definer set search_path = public as $$
declare plat platform;
begin
  select platform into plat from videos where id = new.video_id;
  update videos set
    views = case when new.source = 'api' then new.views else coalesce(new.views, views) end,
    likes = case when new.source = 'api' then new.likes else coalesce(new.likes, likes) end,
    comments = case when new.source = 'api' then new.comments else coalesce(new.comments, comments) end,
    shares = case when new.source = 'api' then new.shares else coalesce(new.shares, shares) end,
    saves = case when new.source = 'api' then new.saves else coalesce(new.saves, saves) end,
    counts_source = case new.source
      when 'api' then case plat when 'youtube' then 'youtube_api' when 'instagram' then 'instagram_api' else counts_source end
      when 'page' then case plat when 'tiktok' then 'tiktok_page' when 'instagram' then 'instagram_page' else 'youtube_page' end
      else 'oembed' end,
    counts_checked_at = new.taken_at
  where id = new.video_id and (counts_checked_at is null or counts_checked_at <= new.taken_at);
  return new;
end $$;
drop trigger if exists t_keep_latest_counts on video_stats;
create trigger t_keep_latest_counts after insert on video_stats for each row execute function keep_latest_counts();

-- Videos saved before 0.9.0: their latest reading becomes their counts (once; later readings go through the trigger)
update videos v set views = s.views, likes = s.likes, comments = s.comments, shares = s.shares, saves = s.saves,
  counts_checked_at = s.taken_at,
  counts_source = case s.source
    when 'api' then case v.platform when 'youtube' then 'youtube_api' when 'instagram' then 'instagram_api' else null end
    when 'page' then case v.platform when 'tiktok' then 'tiktok_page' when 'instagram' then 'instagram_page' else 'youtube_page' end
    else 'oembed' end
from (select distinct on (video_id) video_id, views, likes, comments, shares, saves, source, taken_at
      from video_stats order by video_id, taken_at desc) s
where s.video_id = v.id and v.counts_checked_at is null;

-- Accounts tracked before 0.9.0: their newest follower reading becomes their followers
update accounts a set followers = s.followers, stats_checked_at = s.taken_at,
  stats_source = case when s.source = 'api' then case a.platform when 'youtube' then 'youtube_api' when 'instagram' then 'instagram_api' end
                      when a.platform = 'tiktok' then 'tiktok_page' when a.platform = 'instagram' then 'instagram_page' end
from (select distinct on (account_id) account_id, followers, source, taken_at from account_snapshots where followers is not null
      order by account_id, taken_at desc) s
where s.account_id = a.id and a.stats_checked_at is null;

-- ---------- the extension's one call for an open TikTok or Instagram profile ----------
-- p: { library_id?, platform: 'tiktok'|'instagram', handle, display_name?, source: 'tiktok_page'|'instagram_page',
--      stats: { followers, following, total_likes, video_count }, items: [{ platform_id, caption, published_at,
--      thumbnail_url, views, likes, comments, shares, saves }], save_ids: [platform_id…], track: bool, only_tracked: bool }
-- Links are built here from the handle and the id, never taken from the page. At most 300 videos per call.
create or replace function record_creator_stats(p jsonb) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  lib uuid := nullif(p->>'library_id', '')::uuid;
  plat platform; h text; src text; acc uuid; was_tracked boolean; item jsonb; pid text; vid uuid; link text;
  n int := 0; stats_rows int := 0; saved int := 0; already int := 0; saved_ids uuid[] := '{}';
  st jsonb := coalesce(p->'stats', '{}'::jsonb); want_track boolean := coalesce((p->>'track')::boolean, false);
  save_list text[] := array(select jsonb_array_elements_text(coalesce(p->'save_ids', '[]'::jsonb)));
  cnt jsonb; last_v bigint; last_at timestamptz;
  bigint_or_null text := '^\d{1,18}$';
begin
  if auth.uid() is null then raise exception 'login required' using errcode = '42501'; end if;
  if lib is null then select default_library_id into lib from profiles where id = auth.uid(); end if;
  if lib is null or not coalesce(can_write(lib), false) then raise exception 'You can only view this library' using errcode = '42501'; end if;
  if coalesce(p->>'platform', '') not in ('tiktok', 'instagram') then
    raise exception 'Only TikTok and Instagram pages send stats; YouTube numbers come from the YouTube Data API' using errcode = '22023';
  end if;
  plat := (p->>'platform')::platform;
  h := lower(ltrim(coalesce(p->>'handle', ''), '@'));
  if (plat = 'tiktok' and h !~ '^[a-z0-9._]{2,30}$') or (plat = 'instagram' and h !~ '^[a-z0-9._]{1,30}$') then
    raise exception 'Not a profile name' using errcode = '22023';
  end if;
  src := case plat when 'tiktok' then 'tiktok_page' else 'instagram_page' end;

  select id, tracked into acc, was_tracked from accounts
  where library_id = lib and platform = plat and lower(handle) = h order by tracked desc, updated_at desc limit 1;
  if coalesce((p->>'only_tracked')::boolean, false) and not coalesce(was_tracked, false) then
    return jsonb_build_object('account_id', null, 'library_id', lib, 'videos', 0, 'skipped', 'not tracked');
  end if;
  if acc is null then
    insert into accounts (library_id, platform, handle, url, display_name, tracked)
    values (lib, plat, h, case plat when 'tiktok' then 'https://www.tiktok.com/@' || h else 'https://www.instagram.com/' || h || '/' end,
            left(nullif(trim(p->>'display_name'), ''), 100), want_track)
    returning id into acc;
  else
    update accounts set tracked = tracked or want_track,
      display_name = coalesce(display_name, left(nullif(trim(p->>'display_name'), ''), 100)), updated_at = now()
    where id = acc;
  end if;

  -- Totals, when the page showed any (a number the page didn't show keeps the last known one)
  if (st->>'followers') ~ bigint_or_null or (st->>'following') ~ bigint_or_null or (st->>'total_likes') ~ bigint_or_null or (st->>'video_count') ~ bigint_or_null then
    update accounts set
      followers = coalesce(case when (st->>'followers') ~ bigint_or_null then (st->>'followers')::bigint end, followers),
      following = coalesce(case when (st->>'following') ~ bigint_or_null then (st->>'following')::bigint end, following),
      total_likes = coalesce(case when (st->>'total_likes') ~ bigint_or_null then (st->>'total_likes')::bigint end, total_likes),
      video_count = coalesce(case when (st->>'video_count') ~ bigint_or_null then (st->>'video_count')::bigint end, video_count),
      stats_source = src, stats_checked_at = now(), updated_at = now()
    where id = acc;
    insert into account_snapshots (library_id, account_id, followers, following, total_likes, video_count, source, detail_source)
    values (lib, acc,
      case when (st->>'followers') ~ bigint_or_null then (st->>'followers')::bigint end,
      case when (st->>'following') ~ bigint_or_null then (st->>'following')::bigint end,
      case when (st->>'total_likes') ~ bigint_or_null then (st->>'total_likes')::bigint end,
      case when (st->>'video_count') ~ bigint_or_null then (st->>'video_count')::bigint end,
      'page', src);
  end if;

  -- Oldest first, so each video's outlier check compares it with the ones before it
  for item in
    select x from jsonb_array_elements(case when jsonb_typeof(p->'items') = 'array' then p->'items' else '[]'::jsonb end) x
    order by nullif(x->>'published_at', '') nulls first
  loop
    exit when n >= 300;
    pid := item->>'platform_id';
    continue when pid is null or (plat = 'tiktok' and pid !~ '^\d{8,25}$') or (plat = 'instagram' and pid !~ '^[A-Za-z0-9_-]{5,40}$');
    link := case plat when 'tiktok' then 'https://www.tiktok.com/@' || h || '/video/' || pid else 'https://www.instagram.com/reel/' || pid || '/' end;
    insert into videos (library_id, account_id, platform, platform_id, format, url, caption, published_at, thumbnail_url, source, saved_via, client_id)
    values (lib, acc, plat, pid, 'short', link,
      left(nullif(trim(item->>'caption'), ''), 5000),
      case when (item->>'published_at') ~ '^\d{4}-\d{2}-\d{2}T' then (item->>'published_at')::timestamptz end,
      case when (item->>'thumbnail_url') ~ '^https://' and length(item->>'thumbnail_url') <= 2048 then item->>'thumbnail_url' end,
      'tracked', 'tracked', gen_random_uuid())
    on conflict (library_id, platform, platform_id) do update set
      account_id = coalesce(videos.account_id, excluded.account_id),
      caption = coalesce(videos.caption, excluded.caption),
      published_at = coalesce(videos.published_at, excluded.published_at),
      thumbnail_url = coalesce(videos.thumbnail_url, excluded.thumbnail_url)
    returning id into vid;

    cnt := jsonb_build_object(
      'views', case when (item->>'views') ~ bigint_or_null then (item->>'views')::bigint end,
      'likes', case when (item->>'likes') ~ bigint_or_null then (item->>'likes')::bigint end,
      'comments', case when (item->>'comments') ~ bigint_or_null then (item->>'comments')::bigint end,
      'shares', case when (item->>'shares') ~ bigint_or_null then (item->>'shares')::bigint end,
      'saves', case when (item->>'saves') ~ bigint_or_null then (item->>'saves')::bigint end);
    if exists (select 1 from jsonb_each(cnt) where value <> 'null'::jsonb) then
      -- The same numbers read again within 30 minutes (a second press, a scroll back) add no new reading
      select views, taken_at into last_v, last_at from video_stats where video_id = vid order by taken_at desc limit 1;
      if last_at is null or last_at < now() - interval '30 minutes' or last_v is distinct from (cnt->>'views')::bigint then
        insert into video_stats (library_id, video_id, views, likes, comments, shares, saves, source)
        values (lib, vid, (cnt->>'views')::bigint, (cnt->>'likes')::bigint, (cnt->>'comments')::bigint, (cnt->>'shares')::bigint, (cnt->>'saves')::bigint, 'page');
        stats_rows := stats_rows + 1;
      end if;
    end if;

    -- Picked to keep: it joins the library in the Inbox (a video already saved stays where it is)
    if pid = any(save_list) then
      update videos set source = 'saved', saved_by = coalesce(saved_by, auth.uid()), archived_at = null, in_inbox = folder_id is null,
        saved_via = case when saved_via = 'tracked' then 'extension' else saved_via end, updated_at = now()
      where id = vid and (source = 'tracked' or archived_at is not null);
      if found then saved := saved + 1; saved_ids := saved_ids || vid; else already := already + 1; end if;
    end if;
    n := n + 1;
  end loop;

  return jsonb_build_object('account_id', acc, 'library_id', lib, 'library_name', (select name from libraries where id = lib),
    'videos', n, 'readings', stats_rows, 'saved', saved, 'already', already, 'saved_video_ids', to_jsonb(saved_ids),
    'tracked', (select tracked from accounts where id = acc));
end $$;
revoke execute on function record_creator_stats(jsonb) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke execute on function record_creator_stats(jsonb) from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'grant execute on function record_creator_stats(jsonb) to authenticated'; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant execute on function record_creator_stats(jsonb) to service_role'; end if;
end $$;

-- ---------- each creator's top and lowest videos by views ----------
-- YouTube API numbers older than 30 days are left out (they are no longer current under YouTube's policy).
create or replace function creator_top_videos(lib uuid, n int default 5)
returns table (account_id uuid, kind text, rank bigint, id uuid, platform platform, format video_format, url text, title text, caption text,
  thumbnail_url text, published_at timestamptz, views bigint, likes bigint, comments bigint, shares bigint, saves bigint,
  counts_source text, counts_checked_at timestamptz)
language sql stable security invoker set search_path = public as $$
  with v as (
    select vi.*,
      row_number() over (partition by vi.account_id order by vi.views desc, vi.published_at desc nulls last) as top_rank,
      row_number() over (partition by vi.account_id order by vi.views asc, vi.published_at desc nulls last) as low_rank
    from videos vi
    where vi.library_id = lib and vi.account_id is not null and vi.archived_at is null and vi.views is not null
      and not (vi.counts_source = 'youtube_api' and vi.counts_checked_at < now() - interval '30 days')
  )
  select v.account_id, 'top', v.top_rank, v.id, v.platform, v.format, v.url, v.title, v.caption, v.thumbnail_url, v.published_at,
         v.views, v.likes, v.comments, v.shares, v.saves, v.counts_source, v.counts_checked_at
  from v where v.top_rank <= least(greatest(n, 1), 20)
  union all
  select v.account_id, 'low', v.low_rank, v.id, v.platform, v.format, v.url, v.title, v.caption, v.thumbnail_url, v.published_at,
         v.views, v.likes, v.comments, v.shares, v.saves, v.counts_source, v.counts_checked_at
  from v where v.low_rank <= least(greatest(n, 1), 20)
  order by 1, 2 desc, 3
$$;

-- ---------- YouTube API numbers older than 30 days (daily run only, with the service key) ----------
create or replace function expire_old_youtube_stats() returns jsonb
language plpgsql security invoker set search_path = public as $$
declare a int; b int; c int; d int;
begin
  update videos set views = null, likes = null, comments = null, shares = null, saves = null, counts_source = null, counts_checked_at = null
  where counts_source = 'youtube_api' and counts_checked_at < now() - interval '30 days';
  get diagnostics a = row_count;
  delete from video_stats s using videos v
  where v.id = s.video_id and v.platform = 'youtube' and s.source = 'api' and s.taken_at < now() - interval '30 days';
  get diagnostics b = row_count;
  update accounts set followers = null, video_count = null, total_views = null, stats_source = null, stats_checked_at = null
  where stats_source = 'youtube_api' and stats_checked_at < now() - interval '30 days';
  get diagnostics c = row_count;
  delete from account_snapshots s using accounts ac
  where ac.id = s.account_id and ac.platform = 'youtube' and s.source = 'api' and s.taken_at < now() - interval '30 days';
  get diagnostics d = row_count;
  return jsonb_build_object('videos', a, 'readings', b, 'accounts', c, 'account_readings', d);
end $$;
revoke execute on function expire_old_youtube_stats() from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke execute on function expire_old_youtube_stats() from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke execute on function expire_old_youtube_stats() from authenticated'; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant execute on function expire_old_youtube_stats() to service_role'; end if;
end $$;

-- ---------- the daily run's batch write (service key only) ----------
-- A tracked creator's newest videos and their counts in one call, oldest first (so outlier checks compare each video
-- with the ones before it). Same rules as upsert_tracked_video: what members saved is never touched.
-- items: [{ library_id, account_id, platform, platform_id, format, url, title, published_at, thumbnail_url, caption,
--           stats: { views, likes, comments, shares, saves } }]
create or replace function upsert_tracked_videos(items jsonb) returns int
language plpgsql security invoker set search_path = public as $$
declare it jsonb; vid uuid; n int := 0;
begin
  for it in
    select x from jsonb_array_elements(case when jsonb_typeof(items) = 'array' then items else '[]'::jsonb end) x
    order by nullif(x->>'published_at', '') nulls first
  loop
    exit when n >= 500;
    vid := upsert_tracked_video(it);
    if vid is not null and it->>'caption' is not null then
      update videos set caption = left(it->>'caption', 5000) where id = vid and caption is null;
    end if;
    if vid is not null and jsonb_typeof(it->'stats') = 'object' and exists (select 1 from jsonb_each(it->'stats') where value <> 'null'::jsonb) then
      insert into video_stats (library_id, video_id, views, likes, comments, shares, saves, source)
      values ((it->>'library_id')::uuid, vid, (it->'stats'->>'views')::bigint, (it->'stats'->>'likes')::bigint, (it->'stats'->>'comments')::bigint,
              (it->'stats'->>'shares')::bigint, (it->'stats'->>'saves')::bigint, 'api');
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function upsert_tracked_videos(jsonb) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke execute on function upsert_tracked_videos(jsonb) from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke execute on function upsert_tracked_videos(jsonb) from authenticated'; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant execute on function upsert_tracked_videos(jsonb) to service_role'; end if;
end $$;
