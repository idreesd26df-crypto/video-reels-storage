-- Video Library 0.8.2: saving a video again brings it back.
-- Saving a video that was removed from the Library (archived) or that came in from competitor tracking said "Saved",
-- but the Library kept hiding it. Both ways of saving (the extension's save_video, and save_link_core behind phones,
-- the web app's Save page, Shortcuts and Telegram) now un-remove it and make it a saved video. A note typed when saving
-- again is kept under the old one. Same functions as before otherwise. Safe to run more than once.

create or replace function save_video(p jsonb) returns uuid
language plpgsql security invoker set search_path = public as $$
declare vid uuid; lib uuid := (p->>'library_id')::uuid; t jsonb; tid uuid; acc uuid;
  plat platform := (p->>'platform')::platform; v_handle text := nullif(trim(p->>'author_handle'), '');
begin
  -- TikTok and Instagram handles are stable, so link the account now; YouTube is linked by enrich-video using the channel ID
  if v_handle is not null and plat in ('tiktok', 'instagram') then
    v_handle := ltrim(v_handle, '@');
    insert into accounts (library_id, platform, handle, url)
    values (lib, plat, v_handle,
            case plat when 'tiktok' then 'https://www.tiktok.com/@' || v_handle else 'https://www.instagram.com/' || v_handle || '/' end)
    on conflict (library_id, platform, handle) do update set updated_at = now()
    returning id into acc;
  end if;

  insert into videos (library_id, folder_id, account_id, platform, platform_id, format, url, title, caption, notes,
                      published_at, thumbnail_url, saved_by, client_id)
  values (lib, nullif(p->>'folder_id','')::uuid, acc, plat, p->>'platform_id',
          (p->>'format')::video_format, p->>'url', p->>'title', p->>'caption', p->>'notes',
          nullif(p->>'published_at','')::timestamptz, p->>'thumbnail_url', auth.uid(), (p->>'client_id')::uuid)
  on conflict (library_id, platform, platform_id) do update
    set caption = coalesce(excluded.caption, videos.caption),
        title = coalesce(excluded.title, videos.title),
        thumbnail_url = coalesce(excluded.thumbnail_url, videos.thumbnail_url),
        published_at = coalesce(excluded.published_at, videos.published_at),
        account_id = coalesce(excluded.account_id, videos.account_id),
        -- Saved again on purpose: a removed video comes back, and a tracked competitor post joins the library
        -- (both used to answer "Saved" while the Library kept hiding the video)
        archived_at = null,
        source = 'saved',
        saved_by = coalesce(videos.saved_by, excluded.saved_by),
        saved_via = case when videos.saved_via = 'tracked' then 'extension' else videos.saved_via end,
        folder_id = coalesce(videos.folder_id, excluded.folder_id),
        -- A note typed when saving again goes under the note already there (it used to be dropped)
        notes = case when excluded.notes is null or btrim(excluded.notes) = '' then videos.notes
                     when videos.notes is null or btrim(videos.notes) = '' then left(excluded.notes, 5000)
                     when position(excluded.notes in videos.notes) > 0 then videos.notes
                     else left(videos.notes || E'\n' || excluded.notes, 5000) end,
        updated_at = now()
  returning id into vid;

  if p ? 'stats' then
    insert into video_stats (library_id, video_id, views, likes, comments, shares, source)
    values (lib, vid, (p->'stats'->>'views')::bigint, (p->'stats'->>'likes')::bigint,
            (p->'stats'->>'comments')::bigint, (p->'stats'->>'shares')::bigint, 'page');
  end if;

  for t in select * from jsonb_array_elements(coalesce(p->'tags', '[]'::jsonb)) loop
    insert into tags (library_id, kind, name) values (lib, (t->>'kind')::tag_kind, t->>'name')
    on conflict (library_id, kind, name) do update set name = excluded.name
    returning id into tid;
    insert into video_tags (library_id, video_id, tag_id, added_by) values (lib, vid, tid, 'member')
    on conflict do nothing;
  end loop;
  return vid;
end $$;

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
