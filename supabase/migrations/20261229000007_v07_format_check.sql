-- v0.7: tell YouTube Shorts apart by the player's shape, not by length.
-- Safe to run more than once. Changes no existing rows: older saves labelled Short by length alone are rechecked
-- against YouTube's answer by the daily run (50 a day) or by Refresh details, and only those YouTube says are wider
-- than tall become long videos again.

alter table videos add column if not exists format_checked_at timestamptz;
comment on column videos.format_checked_at is 'When the Short/long label was last checked against YouTube''s player shape (null: never)';

-- The daily recheck reads unchecked YouTube Shorts, newest first
create index if not exists videos_format_recheck on videos (created_at desc)
  where platform = 'youtube' and format = 'short' and format_checked_at is null;

-- The extension's toolbar count of videos waiting in the Inbox
create index if not exists videos_inbox_open on videos (library_id)
  where in_inbox and archived_at is null;

-- TikTok handles are not case-sensitive, but a profile tracked as "@MadeUp" never matched a visit to tiktok.com/@madeup,
-- so its posts were never recorded. Same function as before, matching the handle in any case.
create or replace function record_profile_snapshot(p jsonb) returns int
language plpgsql security invoker set search_path = public as $$
declare lib uuid := (p->>'library_id')::uuid; acc uuid; item jsonb; vid uuid; n int := 0;
begin
  select id into acc from accounts
  where library_id = lib and platform = (p->>'platform')::platform and lower(handle) = lower(ltrim(p->>'handle', '@')) and tracked
  order by updated_at desc limit 1;
  if acc is null then return 0; end if;
  if (p->>'followers') is not null then
    insert into account_snapshots (library_id, account_id, followers, source) values (lib, acc, (p->>'followers')::bigint, 'page');
  end if;
  for item in select * from jsonb_array_elements(coalesce(p->'items', '[]'::jsonb)) loop
    exit when n >= 60;
    insert into videos (library_id, account_id, platform, platform_id, format, url, source, client_id)
    values (lib, acc, (p->>'platform')::platform, item->>'platform_id', 'short', item->>'url', 'tracked', gen_random_uuid())
    on conflict (library_id, platform, platform_id) do update set account_id = coalesce(videos.account_id, excluded.account_id)
    returning id into vid;
    if (item->>'views') is not null then
      insert into video_stats (library_id, video_id, views, source) values (lib, vid, (item->>'views')::bigint, 'page');
    end if;
    n := n + 1;
  end loop;
  update accounts set updated_at = now() where id = acc;
  return n;
end $$;
