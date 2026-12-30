-- Video Library 0.19.0: more apps, and "Add to Competitors" from a phone.
-- * Ten more sites: Douyin, Kuaishou (and Kwai), Xiaohongshu (RedNote), Bilibili, Weibo, Facebook, X, Pinterest, Snapchat, Likee.
-- * save_link_core takes their longer video ids (Snapchat's), up to 100 characters. Nothing else in it changed.
-- * track_account_core: the quick-save function's "add this creator to Competitors", for a save key or a member's login.
--   Like a save it checks the membership itself: never a paused person, a viewer, or a team member without Competitors.
-- Safe to run more than once. Row-level security is unchanged.

alter type platform add value if not exists 'douyin';
alter type platform add value if not exists 'kuaishou';
alter type platform add value if not exists 'xiaohongshu';
alter type platform add value if not exists 'bilibili';
alter type platform add value if not exists 'weibo';
alter type platform add value if not exists 'facebook';
alter type platform add value if not exists 'x';
alter type platform add value if not exists 'pinterest';
alter type platform add value if not exists 'snapchat';
alter type platform add value if not exists 'likee';

-- As in 0.13.0, with longer video ids
create or replace function save_link_core(uid uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare lib uuid := nullif(p->>'library_id', '')::uuid; r member_role; vid uuid; ex videos; folder uuid;
  plat platform := (p->>'platform')::platform; pid text := p->>'platform_id'; t jsonb; tid uuid; who text; st text := 'saved';
  via text := coalesce(nullif(p->>'saved_via', ''), 'app'); note text := nullif(trim(coalesce(p->>'notes', '')), '');
  cid uuid := coalesce(nullif(p->>'client_id', '')::uuid, gen_random_uuid());
begin
  if uid is null then raise exception 'login required' using errcode = 'VL401'; end if;
  if pid is null or pid !~ '^[A-Za-z0-9_-]{5,100}$' then raise exception 'not a video link' using errcode = 'VL400'; end if;
  if p->>'url' !~ '^https://' then raise exception 'not a video link' using errcode = 'VL400'; end if;
  if lib is null or not exists (select 1 from library_members where library_id = lib and user_id = uid and not paused) then
    select default_library_id into lib from profiles where id = uid;
    if lib is null or not exists (select 1 from library_members where library_id = lib and user_id = uid and not paused and role <> 'viewer') then
      select m.library_id into lib from library_members m join libraries l on l.id = m.library_id
      where m.user_id = uid and not m.paused and m.role <> 'viewer' order by (m.role = 'owner') desc, l.created_at limit 1;
    end if;
  end if;
  select role into r from library_members where library_id = lib and user_id = uid and not paused;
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
    -- Saved again on purpose: a removed video comes back (to the Inbox), and a tracked competitor post joins the
    -- library. It answers "saved", since it shows in the library only now.
    if ex.archived_at is not null or ex.source = 'tracked' then
      update videos set archived_at = null, source = 'saved', saved_by = coalesce(ex.saved_by, uid),
        saved_via = case when ex.saved_via = 'tracked' then via else ex.saved_via end,
        in_inbox = folder is null and ex.folder_id is null and coalesce((p->>'inbox')::boolean, true), updated_at = now()
      where id = vid;
      st := 'saved'; who := null;
    end if;
    -- A note sent with a link that's already saved goes under the note already there (Android's "Add note", a second
    -- share with a note); the same words twice are kept once
    -- The same save sent twice (a retry after its answer was lost, or two open tabs sending it at once): it is the
    -- save that made this row, so it answers "saved" like the first send did, never "Already in"
    if nullif(p->>'client_id', '') is not null and ex.client_id = cid then st := 'saved'; who := null; end if;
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
    'saved_by_name', who, 'saved_at', ex.created_at,
    -- No title yet: the app asks enrich-video for the details again (also when the answer is "exists")
    'needs_details', not exists (select 1 from videos where id = vid and title is not null));
end $$;

-- p: { platform, handle, url, platform_account_id?, display_name?, library_id? }. Answers added, or exists when it was tracked already.
create or replace function track_account_core(uid uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare lib uuid := nullif(p->>'library_id', '')::uuid; plat platform := (p->>'platform')::platform; h text := trim(coalesce(p->>'handle', ''));
  link text := p->>'url'; ex accounts; acc uuid; st text := 'added'; nm text := left(nullif(trim(p->>'display_name'), ''), 100);
begin
  if uid is null then raise exception 'login required' using errcode = 'VL401'; end if;
  if plat is null or h !~ '^[^[:space:][:cntrl:]/]{1,100}$' or coalesce(link, '') !~ '^https://' or length(link) > 500 then raise exception 'not a profile link' using errcode = 'VL400'; end if;
  -- Your own default library first, then any other where you may add competitors
  select m.library_id into lib from library_members m join libraries l on l.id = m.library_id left join profiles pr on pr.id = uid
  where m.user_id = uid and not m.paused and case when m.areas is null then m.role <> 'viewer' else 'competitors+' = any(m.areas) end
  order by (m.library_id is not distinct from lib) desc, (m.library_id is not distinct from pr.default_library_id) desc, (m.role = 'owner') desc, l.created_at limit 1;
  if lib is null then raise exception 'You can''t add competitors in your libraries' using errcode = 'VL403'; end if;

  -- By address too: once read, a YouTube @name is kept under its channel id
  select * into ex from accounts where library_id = lib and platform = plat
    and (lower(handle) = lower(h) or lower(url) = lower(link) or platform_account_id = nullif(p->>'platform_account_id', '')) order by tracked desc, updated_at desc limit 1;
  if ex.id is null then
    insert into accounts (library_id, platform, handle, url, platform_account_id, display_name, tracked)
    values (lib, plat, h, link, nullif(p->>'platform_account_id', ''), nm, true)
    on conflict (library_id, platform, handle) do update set tracked = true returning id into acc;
  else
    acc := ex.id;
    if ex.tracked then st := 'exists'; end if;
    update accounts set tracked = true, display_name = coalesce(display_name, nm), updated_at = now() where id = acc;
  end if;
  return jsonb_build_object('status', st, 'account_id', acc, 'library_id', lib, 'library_name', (select name from libraries where id = lib),
    'handle', h, 'display_name', (select display_name from accounts where id = acc));
end $$;

-- Only the server may say who is asking
revoke execute on function save_link_core(uuid, jsonb), track_account_core(uuid, jsonb) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke execute on function save_link_core(uuid, jsonb), track_account_core(uuid, jsonb) from anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'revoke execute on function save_link_core(uuid, jsonb), track_account_core(uuid, jsonb) from authenticated'; end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then execute 'grant execute on function save_link_core(uuid, jsonb), track_account_core(uuid, jsonb) to service_role'; end if;
end $$;
