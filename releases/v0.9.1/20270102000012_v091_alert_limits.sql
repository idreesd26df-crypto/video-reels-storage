-- Video Library 0.9.1: no alert flood when a creator is first tracked.
-- Before, tracking a channel with 200 videos could raise dozens of "outlier" alerts at once from its back catalogue,
-- because each video's first reading was compared with the others read in the same scan.
-- Now an outlier alert needs all of these:
-- * a baseline: the creator already had at least 5 videos with readings from an EARLIER run (the first scan of a
--   creator only records the baseline and raises nothing);
-- * a recent video: published (or, when the date is unknown, first seen) in the last 14 days;
-- * room: at most 3 new alerts per creator in one run (one call or one batch). A scan (the daily run's
--   upsert_tracked_videos, the extension's record_creator_stats) picks its best 3 by ratio once all its videos are in.
-- Alerts already made are kept (nothing is deleted). Safe to run more than once.

-- ---------- the rules ----------
-- True when the creator had at least 5 videos with a reading taken before this run (transaction).
create or replace function account_has_baseline(acc uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select count(distinct s.video_id) >= 5
  from video_stats s join videos v on v.id = s.video_id
  where v.account_id = acc and s.taken_at < now()
$$;
revoke execute on function account_has_baseline(uuid) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke execute on function account_has_baseline(uuid) from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke execute on function account_has_baseline(uuid) from authenticated'; end if;
end $$;

-- The outlier check on each new reading (replaces the one from phase 2). A scan sets vl.defer_alerts and picks its own.
create or replace function check_outlier() returns trigger
language plpgsql security definer set search_path = public as $$
declare r numeric; th numeric; acc uuid; seen timestamptz; made int;
begin
  if new.views is null then return new; end if;
  if coalesce(current_setting('vl.defer_alerts', true), '') = 'on' then return new; end if;
  select v.account_id, coalesce(v.published_at, v.created_at) into acc, seen from videos v where v.id = new.video_id;
  if acc is null then return new; end if;
  -- Old videos (the back catalogue) never alert
  if seen < now() - interval '14 days' then return new; end if;
  if not account_has_baseline(acc) then return new; end if;
  select outlier_threshold into th from libraries where id = new.library_id;
  r := outlier_ratio(new.video_id);
  if r is null or r < th then return new; end if;
  if exists (select 1 from alerts where video_id = new.video_id) then
    update alerts set ratio = greatest(ratio, round(r, 2)) where video_id = new.video_id;
    return new;
  end if;
  -- At most 3 new alerts per creator in one run
  select count(*) into made from alerts al join videos v on v.id = al.video_id where v.account_id = acc and al.created_at >= now();
  if made < 3 then
    insert into alerts (library_id, video_id, ratio) values (new.library_id, new.video_id, round(r, 2))
    on conflict (video_id) do update set ratio = greatest(alerts.ratio, excluded.ratio);
  end if;
  return new;
end $$;
drop trigger if exists t_check_outlier on video_stats;
create trigger t_check_outlier after insert on video_stats for each row execute function check_outlier();

-- After a scan: for each of the creators given that got readings in this run, the best (highest ratio) recent
-- outliers, at most 3 new alerts per creator. Looks only at readings taken in the current transaction, so calling it
-- on its own (a request of its own) does nothing.
create or replace function pick_scan_alerts(accs uuid[]) returns int
language plpgsql security definer set search_path = public as $$
declare acc record; n int := 0; k int;
begin
  for acc in
    select a.id from accounts a
    where a.id = any(coalesce(accs, '{}'::uuid[]))
      and exists (select 1 from videos v join video_stats s on s.video_id = v.id
                  where v.account_id = a.id and s.taken_at >= now() and s.views is not null)
  loop
    continue when not account_has_baseline(acc.id);
    -- Videos already alerted keep their alert, with the higher ratio
    update alerts al set ratio = greatest(al.ratio, round(c.r, 2))
    from (select v.id, outlier_ratio(v.id) as r from videos v
          where v.account_id = acc.id and exists (select 1 from video_stats s where s.video_id = v.id and s.taken_at >= now())) c
    where al.video_id = c.id and c.r is not null and c.r > al.ratio;
    insert into alerts (library_id, video_id, ratio)
    select b.library_id, b.id, round(b.r, 2) from (
      select c.library_id, c.id, c.r from (
        select v.id, v.library_id, outlier_ratio(v.id) as r
        from videos v
        where v.account_id = acc.id
          and coalesce(v.published_at, v.created_at) >= now() - interval '14 days'
          and exists (select 1 from video_stats s where s.video_id = v.id and s.taken_at >= now() and s.views is not null)
          and not exists (select 1 from alerts al where al.video_id = v.id)
      ) c join libraries l on l.id = c.library_id
      where c.r is not null and c.r >= l.outlier_threshold
      order by c.r desc
      limit greatest(0, 3 - (select count(*) from alerts al join videos v on v.id = al.video_id where v.account_id = acc.id and al.created_at >= now()))
    ) b
    on conflict (video_id) do nothing;
    get diagnostics k = row_count;
    n := n + k;
  end loop;
  return n;
end $$;
revoke execute on function pick_scan_alerts(uuid[]) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke execute on function pick_scan_alerts(uuid[]) from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'grant execute on function pick_scan_alerts(uuid[]) to authenticated'; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant execute on function pick_scan_alerts(uuid[]) to service_role'; end if;
end $$;

-- ---------- the two scans, as in 0.9.0 but picking their alerts at the end ----------
-- record_creator_stats: what an open TikTok or Instagram profile shows (from 0.9.0)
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

  -- 0.9.1: the outlier trigger waits; the best (at most 3) are picked once every video is in
  perform set_config('vl.defer_alerts', 'on', true);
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

  perform set_config('vl.defer_alerts', 'off', true);
  perform pick_scan_alerts(array[acc]);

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

-- upsert_tracked_videos: the daily run's batch write (from 0.9.0)
create or replace function upsert_tracked_videos(items jsonb) returns int
language plpgsql security invoker set search_path = public as $$
declare it jsonb; vid uuid; n int := 0;
begin
  -- 0.9.1: the outlier trigger waits; the best (at most 3 per creator) are picked once every video is in
  perform set_config('vl.defer_alerts', 'on', true);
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
  perform set_config('vl.defer_alerts', 'off', true);
  perform pick_scan_alerts(array(select distinct (x->>'account_id')::uuid from jsonb_array_elements(case when jsonb_typeof(items) = 'array' then items else '[]'::jsonb end) x
                                 where (x->>'account_id') ~* '^[0-9a-f-]{36}$'));
  return n;
end $$;
revoke execute on function upsert_tracked_videos(jsonb) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke execute on function upsert_tracked_videos(jsonb) from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke execute on function upsert_tracked_videos(jsonb) from authenticated'; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant execute on function upsert_tracked_videos(jsonb) to service_role'; end if;
end $$;
