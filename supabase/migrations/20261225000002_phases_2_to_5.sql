-- Phases 2 to 5: sharing, AI breakdowns, tracking and alerts, products, pipeline.
-- Safe to run on a project that already has the core migration.

-- Videos can now come from tracking, not only from a member's save
alter table videos alter column saved_by drop not null;
alter table videos add column if not exists source text not null default 'saved' check (source in ('saved', 'tracked'));
alter table videos add column if not exists transcript text check (length(coalesce(transcript, '')) <= 100000);
create index if not exists videos_library_source on videos (library_id, source, created_at desc);
create index if not exists videos_account on videos (account_id, format, published_at desc);

-- The owner's own membership can't be changed or removed (they delete the library instead)
create function protect_owner() returns trigger language plpgsql as $$
begin
  if exists (select 1 from libraries l where l.id = old.library_id and l.owner_id = old.user_id) then
    if tg_op = 'DELETE' then
      if exists (select 1 from libraries l where l.id = old.library_id) and pg_trigger_depth() = 1 then
        raise exception 'The owner can''t leave or be removed; delete the library instead';
      end if;
      return old;
    end if;
    if new.role <> 'owner' then raise exception 'The owner''s role can''t be changed'; end if;
  elsif tg_op = 'UPDATE' and new.role = 'owner' then
    raise exception 'There is only one owner per library';
  end if;
  return coalesce(new, old);
end $$;
create trigger t_protect_owner before update or delete on library_members for each row execute function protect_owner();

-- Saving keeps the transcript when the page gave one
create or replace function save_video_transcript(v uuid, t text) returns void
language sql security invoker set search_path = public as $$
  update videos set transcript = left(t, 100000), updated_at = now() where id = v and transcript is null
$$;

-- Outlier alerts: whenever a post gets new stats, compare it with its account's usual views
create or replace function check_outlier() returns trigger
language plpgsql security definer set search_path = public as $$
declare r numeric; th numeric;
begin
  if new.views is null then return new; end if;
  select outlier_threshold into th from libraries where id = new.library_id;
  r := outlier_ratio(new.video_id);
  if r is not null and r >= th then
    insert into alerts (library_id, video_id, ratio) values (new.library_id, new.video_id, round(r, 2))
    on conflict (video_id) do update set ratio = greatest(alerts.ratio, excluded.ratio);
  end if;
  return new;
end $$;
create trigger t_check_outlier after insert on video_stats for each row execute function check_outlier();

-- Page snapshots of a tracked profile (TikTok): store each visible post and its view count
create or replace function record_profile_snapshot(p jsonb) returns int
language plpgsql security invoker set search_path = public as $$
declare lib uuid := (p->>'library_id')::uuid; acc uuid; item jsonb; vid uuid; n int := 0;
begin
  select id into acc from accounts
  where library_id = lib and platform = (p->>'platform')::platform and handle = ltrim(p->>'handle', '@') and tracked;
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

-- Pipeline cards move only if nobody else changed them first
create or replace function move_pipeline_item(item uuid, new_stage pipeline_stage, new_due date, expected_version int) returns int
language plpgsql security invoker set search_path = public as $$
declare v int;
begin
  update pipeline_items set stage = new_stage, due_date = new_due, version = version + 1, updated_at = now()
  where id = item and version = expected_version
  returning version into v;
  if v is null then raise exception 'This card was changed by someone else; refresh and try again' using errcode = 'P0001'; end if;
  return v;
end $$;

-- A member may leave a library on their own
create or replace function leave_library(lib uuid) returns void
language sql security invoker set search_path = public as $$
  delete from library_members where library_id = lib and user_id = auth.uid()
$$;

-- Member list with names, for the members page (only for members of that library)
create or replace function library_people(lib uuid)
returns table (user_id uuid, display_name text, role member_role)
language sql stable security definer set search_path = public as $$
  select m.user_id, p.display_name, m.role from library_members m join profiles p on p.id = m.user_id
  where m.library_id = lib and can_read(lib)
  order by case m.role when 'owner' then 0 when 'editor' then 1 else 2 end, p.display_name
$$;

alter publication supabase_realtime add table breakdowns, video_products;

-- Alerts remember when they were sent to Telegram
alter table alerts add column if not exists notified_at timestamptz;

-- Used by the daily job only (service key): add or refresh a tracked post without touching what members saved
create or replace function upsert_tracked_video(p jsonb) returns uuid
language plpgsql security invoker set search_path = public as $$
declare vid uuid;
begin
  insert into videos (library_id, account_id, platform, platform_id, format, url, title, published_at, thumbnail_url, source, client_id)
  values ((p->>'library_id')::uuid, (p->>'account_id')::uuid, (p->>'platform')::platform, p->>'platform_id',
          (p->>'format')::video_format, p->>'url', p->>'title', nullif(p->>'published_at', '')::timestamptz,
          p->>'thumbnail_url', 'tracked', gen_random_uuid())
  on conflict (library_id, platform, platform_id) do update set
    account_id = coalesce(videos.account_id, excluded.account_id),
    title = coalesce(excluded.title, videos.title),
    published_at = coalesce(videos.published_at, excluded.published_at),
    thumbnail_url = coalesce(videos.thumbnail_url, excluded.thumbnail_url),
    updated_at = now()
  returning id into vid;
  return vid;
end $$;
revoke execute on function upsert_tracked_video(jsonb) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke execute on function upsert_tracked_video(jsonb) from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke execute on function upsert_tracked_video(jsonb) from authenticated'; end if;
end $$;
