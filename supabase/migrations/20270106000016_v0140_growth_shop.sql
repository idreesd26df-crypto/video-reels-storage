-- Video Library 0.14.0: growth over time, honest 7-day numbers, and what a product really earns.
-- Safe to run twice.

-- ---------- how long a video is (from the YouTube API, filled by the daily run) ----------
alter table videos add column if not exists duration_s int check (duration_s is null or duration_s between 0 and 400000);

-- ---------- products: costs, where it stands, and prices elsewhere ----------
alter table products add column if not exists cost numeric check (cost is null or cost >= 0);
alter table products add column if not exists shipping numeric check (shipping is null or shipping >= 0);
alter table products add column if not exists fee_pct numeric check (fee_pct is null or fee_pct between 0 and 100);
alter table products add column if not exists stage text not null default 'idea';
alter table products drop constraint if exists products_stage_check;
alter table products add constraint products_stage_check check (stage in ('idea', 'testing', 'winner', 'stopped'));
-- [{ "kind": "supplier" | "shop", "name": "...", "price": 1.2, "url": "https://..." }]
alter table products add column if not exists offers jsonb not null default '[]';
alter table products drop constraint if exists products_offers_check;
alter table products add constraint products_offers_check
  check (case when jsonb_typeof(offers) = 'array' then jsonb_array_length(offers) <= 20 and length(offers::text) <= 20000 else false end);

-- ---------- views gained: null when it can't be known ----------
-- 0.13 answered 0 for a video read only once. Now both readings must be there, at least 12 hours apart, the newest one
-- inside the window and the older one no further back than twice the window.
create or replace function video_momentum(lib uuid, window_days int default 7)
returns table (video_id uuid, views bigint, gained bigint)
language sql stable security invoker set search_path = public as $$
  with w as (select make_interval(days => least(greatest(window_days, 1), 90)) as span)
  select v.id, latest.views,
    case when latest.taken_at > now() - w.span and base.taken_at <= latest.taken_at - interval '12 hours'
      then greatest(latest.views - base.views, 0) end
  from videos v cross join w
  cross join lateral (
    select s.views, s.taken_at from video_stats s where s.video_id = v.id and s.views is not null order by s.taken_at desc limit 1
  ) latest
  left join lateral (
    select b.views, b.taken_at from (
      (select s.views, s.taken_at, 0 as pri from video_stats s
       where s.video_id = v.id and s.views is not null and s.taken_at <= now() - w.span and s.taken_at > now() - 2 * w.span
       order by s.taken_at desc limit 1)
      union all
      (select s.views, s.taken_at, 1 as pri from video_stats s
       where s.video_id = v.id and s.views is not null and s.taken_at > now() - w.span
       order by s.taken_at asc limit 1)
    ) b order by b.pri limit 1
  ) base on true
  where v.library_id = lib and v.archived_at is null
$$;

-- ---------- each creator's totals over time, one reading a day ----------
-- { "<account id>": [["2027-01-05", followers, total views, videos, total likes], ...oldest first] }
-- Runs with the caller's own rights, so it shows only what they may open. YouTube readings are kept 30 days at most.
create or replace function account_history(lib uuid, days int default 90) returns jsonb
language sql stable security invoker set search_path = public as $$
  select coalesce(jsonb_object_agg(account_id, points), '{}'::jsonb) from (
    select account_id, jsonb_agg(jsonb_build_array(d, followers, total_views, video_count, total_likes) order by d) as points from (
      select distinct on (s.account_id, (s.taken_at at time zone 'utc')::date)
        s.account_id, (s.taken_at at time zone 'utc')::date as d, s.followers, s.total_views, s.video_count, s.total_likes
      from account_snapshots s
      where s.library_id = lib and s.taken_at > now() - make_interval(days => least(greatest(days, 1), 365))
      order by s.account_id, (s.taken_at at time zone 'utc')::date, s.taken_at desc
    ) one_a_day group by account_id
  ) per_account
$$;

-- ---------- the daily run's batch write also keeps the length ----------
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
    if vid is not null and it->>'duration_s' ~ '^\d{1,6}$' and (it->>'duration_s')::int <= 400000 then
      update videos set duration_s = (it->>'duration_s')::int where id = vid and duration_s is null;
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

revoke execute on function account_history(uuid, int) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke execute on function account_history(uuid, int) from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'grant execute on function account_history(uuid, int) to authenticated'; end if;
end $$;
