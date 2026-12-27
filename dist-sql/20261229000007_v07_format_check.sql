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

-- A note sent with a link that is already in the library used to be dropped when the video had a note. Same function as
-- in v0.4, except that such a note is now added under the old one.
create or replace function save_link_core(uid uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare lib uuid := nullif(p->>'library_id', '')::uuid; r member_role; vid uuid; ex videos; folder uuid;
  plat platform := (p->>'platform')::platform; pid text := p->>'platform_id'; t jsonb; tid uuid; who text; st text := 'saved';
  via text := coalesce(nullif(p->>'saved_via', ''), 'app'); note text := nullif(trim(coalesce(p->>'notes', '')), '');
  cid uuid := coalesce(nullif(p->>'client_id', '')::uuid, gen_random_uuid());
begin
  if uid is null then raise exception 'login required' using errcode = 'VL401'; end if;
  if pid is null or pid !~ '^[A-Za-z0-9_-]{5,40}$' then raise exception 'not a video link' using errcode = 'VL400'; end if;
  if p->>'url' !~ '^https://' then raise exception 'not a video link' using errcode = 'VL400'; end if;
  if lib is null or not exists (select 1 from library_members where library_id = lib and user_id = uid) then
    select default_library_id into lib from profiles where id = uid;
    if lib is null or not exists (select 1 from library_members where library_id = lib and user_id = uid and role <> 'viewer') then
      select m.library_id into lib from library_members m join libraries l on l.id = m.library_id
      where m.user_id = uid and m.role <> 'viewer' order by (m.role = 'owner') desc, l.created_at limit 1;
    end if;
  end if;
  select role into r from library_members where library_id = lib and user_id = uid;
  if r is null then raise exception 'You have no library to save to yet' using errcode = 'VL403'; end if;
  if r = 'viewer' then raise exception 'You can only view this library' using errcode = 'VL403'; end if;

  folder := nullif(p->>'folder_id', '')::uuid;
  if folder is not null and not exists (select 1 from folders where id = folder and library_id = lib) then folder := null; end if;

  select * into ex from videos where library_id = lib and platform = plat and platform_id = pid;
  if ex.id is null then
    select * into ex from videos where library_id = lib and client_id = cid;  -- the same offline save sent twice
  end if;
  if ex.id is not null then
    vid := ex.id; st := 'exists';
    select display_name into who from profiles where id = ex.saved_by;
    -- A note sent with a link that's already saved goes under the note already there (Android's "Add note", a second
    -- share with a note); the same words twice are kept once
    if note is not null then
      update videos set notes = case when ex.notes is null or btrim(ex.notes) = '' then left(note, 5000)
                                     when position(note in ex.notes) > 0 then ex.notes
                                     else left(ex.notes || E'\n' || note, 5000) end,
                        updated_at = now()
      where id = vid and (ex.notes is null or position(note in ex.notes) = 0);
    end if;
    if folder is not null and ex.folder_id is null then update videos set folder_id = folder, in_inbox = false, updated_at = now() where id = vid; end if;
  else
    insert into videos (library_id, folder_id, platform, platform_id, format, url, notes, saved_by, client_id, saved_via, in_inbox, source)
    values (lib, folder, plat, pid, coalesce((p->>'format')::video_format, 'short'), p->>'url', left(note, 5000), uid, cid, via,
            folder is null and coalesce((p->>'inbox')::boolean, true), 'saved')
    returning id into vid;
  end if;

  for t in select * from jsonb_array_elements(coalesce(p->'tags', '[]'::jsonb)) loop
    continue when coalesce(t->>'kind', '') not in ('hook', 'format', 'product', 'custom') or length(trim(coalesce(t->>'name', ''))) not between 1 and 60;
    insert into tags (library_id, kind, name) values (lib, (t->>'kind')::tag_kind, trim(t->>'name'))
    on conflict (library_id, kind, name) do update set name = excluded.name returning id into tid;
    insert into video_tags (library_id, video_id, tag_id, added_by, tagged_by) values (lib, vid, tid, 'member', uid) on conflict do nothing;
  end loop;

  return jsonb_build_object('status', st, 'video_id', vid, 'library_id', lib, 'library_name', (select name from libraries where id = lib),
    'saved_by_name', who, 'saved_at', ex.created_at);
end $$;
