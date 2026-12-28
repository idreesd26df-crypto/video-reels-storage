-- Video Library 0.8.4: products remember the video they were found on, and a save sent twice answers "saved".
-- Additive and safe to run more than once. Row security is unchanged: products keep their library's rules.

-- Where a product was first seen: the video it was read from (YouTube, Instagram or TikTok page, or pasted with a
-- video link) and how it was read. Both are optional; older rows stay as they are.
alter table products add column if not exists source_video_id uuid references videos on delete set null;
alter table products add column if not exists source text;
do $$ begin
  alter table products add constraint products_source_check
    check (source is null or source in ('tiktok_page', 'youtube_page', 'youtube_description', 'instagram_page', 'pasted', 'by_hand'));
exception when duplicate_object then null; end $$;
create index if not exists products_source_video on products (source_video_id) where source_video_id is not null;

-- A product's source video must be a video of the same library (one the member can see); anything else is dropped.
-- Runs as the member, so it can never reveal or link a video of a library they are not in.
create or replace function products_source_same_library() returns trigger
language plpgsql security invoker set search_path = public as $$
begin
  if new.source_video_id is not null
     and not exists (select 1 from videos where id = new.source_video_id and library_id = new.library_id) then
    new.source_video_id := null;
  end if;
  return new;
end $$;
drop trigger if exists products_source_same_library on products;
create trigger products_source_same_library before insert or update of source_video_id, library_id on products
  for each row execute function products_source_same_library();

-- save_product as in 0.8, plus: the video it was found on becomes its source (only when it has none yet), and how it
-- was read. Runs as the member (security invoker): owners and editors can, viewers and outsiders can't.
create or replace function save_product(p jsonb) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  lib uuid := nullif(p->>'library_id', '')::uuid;
  nm text := left(nullif(btrim(regexp_replace(coalesce(p->>'name', ''), '\s+', ' ', 'g')), ''), 200);
  link text := nullif(btrim(coalesce(p->>'url', '')), '');
  ptext text := left(nullif(btrim(coalesce(p->>'price_text', '')), ''), 60);
  pnum numeric := case when coalesce(p->>'price', '') ~ '^\d{1,9}(\.\d{1,4})?$' then (p->>'price')::numeric end;
  cur text := upper(left(nullif(btrim(coalesce(p->>'currency', '')), ''), 3));
  shop text := left(nullif(btrim(coalesce(p->>'shop_name', '')), ''), 120);
  vid uuid := nullif(p->>'video_id', '')::uuid;
  src text := nullif(btrim(coalesce(p->>'source', '')), '');
  pid uuid; is_new boolean := false;
begin
  if auth.uid() is null then raise exception 'login required' using errcode = 'VL401'; end if;
  if lib is null or nm is null then raise exception 'A product needs a library and a name' using errcode = 'VL400'; end if;
  if not coalesce(can_write(lib), false) then raise exception 'You can only view or are not in this library' using errcode = 'VL403'; end if;
  if link is not null and (link !~* '^https?://' or length(link) > 2048) then raise exception 'The product link must start with http:// or https://' using errcode = 'VL400'; end if;
  if cur is not null and cur !~ '^[A-Z]{3}$' then cur := null; end if;
  if src is not null and src not in ('tiktok_page', 'youtube_page', 'youtube_description', 'instagram_page', 'pasted', 'by_hand') then src := null; end if;
  -- A video from another library is refused (as in 0.8), before anything is written
  if vid is not null and not exists (select 1 from videos where id = vid and library_id = lib) then
    raise exception 'That video is not in this library' using errcode = 'VL400';
  end if;

  if link is not null then
    select id into pid from products where library_id = lib and lower(url) = lower(link) order by updated_at desc limit 1;
  else
    select id into pid from products where library_id = lib and url is null and lower(name) = lower(nm) order by updated_at desc limit 1;
  end if;

  if pid is null then
    insert into products (library_id, name, url, price, currency, price_text, shop_name, source_video_id, source)
    values (lib, nm, link, pnum, cur, ptext, shop, vid, src) returning id into pid;
    is_new := true;
  else
    -- Only fill gaps: a name, price or shop someone typed is never overwritten by what a page shows later
    update products set price = coalesce(price, pnum), currency = coalesce(currency, cur), price_text = coalesce(price_text, ptext),
      shop_name = coalesce(shop_name, shop), source_video_id = coalesce(source_video_id, vid), source = coalesce(source, src), updated_at = now()
    where id = pid;
  end if;

  if vid is not null then
    insert into video_products (library_id, video_id, product_id) values (lib, vid, pid) on conflict do nothing;
  end if;
  return jsonb_build_object('product_id', pid, 'created', is_new, 'linked', vid is not null);
end $$;
revoke all on function save_product(jsonb) from public;
grant execute on function save_product(jsonb) to authenticated;

-- save_link_core as in 0.8.2, with two changes: the same save sent twice (same client_id) answers "saved", and the
-- answer says whether the video still needs its details (title) so the app can ask for them.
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
