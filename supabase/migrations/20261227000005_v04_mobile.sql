-- v0.4: saving from phones (save keys, quick save, Telegram), Inbox, voice notes, push alerts,
-- YouTube playlist import and the friend activity feed. Safe to run after the v0.3 migration.

-- Turns a folder name into a UUID, or null when it isn't one (used by storage rules)
create or replace function try_uuid(t text) returns uuid language plpgsql immutable as $$
begin return t::uuid; exception when others then return null; end $$;

-- Where each save came from, and the Inbox of saves nobody has sorted yet
alter table videos add column if not exists saved_via text not null default 'extension'
  check (saved_via in ('extension', 'web', 'share', 'shortcut', 'telegram', 'import', 'tracked', 'app', 'android'));
update videos set saved_via = 'tracked' where source = 'tracked' and saved_via <> 'tracked';
alter table videos add column if not exists in_inbox boolean not null default false;
alter table videos add column if not exists archived_at timestamptz;
alter table videos add column if not exists friends_notified_at timestamptz;
create index if not exists videos_inbox on videos (library_id, created_at desc) where in_inbox;

-- Tags remember who added them and when, for the activity feed
alter table video_tags add column if not exists tagged_by uuid references profiles on delete set null default auth.uid();
alter table video_tags add column if not exists created_at timestamptz not null default now();

-- A library can import one YouTube playlist (public or unlisted) into its Inbox every day
alter table libraries add column if not exists youtube_import_playlist_id text
  check (youtube_import_playlist_id is null or youtube_import_playlist_id ~ '^[A-Za-z0-9_-]{10,64}$');
alter table libraries add column if not exists youtube_import_checked_at timestamptz;
alter table libraries add column if not exists youtube_import_error text check (length(youtube_import_error) <= 300);

-- Where phone saves go when no library is chosen
alter table profiles add column if not exists default_library_id uuid references libraries on delete set null;

-- Alerts remember when they were sent as a push
alter table alerts add column if not exists pushed_at timestamptz;
update alerts set pushed_at = coalesce(notified_at, now()) where pushed_at is null;  -- don't push old alerts after upgrading

-- Personal save keys: used by iPhone Shortcuts, the Android app and the Telegram-free paths.
-- Only a hash is stored; the key itself is shown once. A key can only save links, nothing else.
create table if not exists save_keys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles on delete cascade,
  label text not null check (length(label) between 1 and 40),
  key_hash text not null unique,
  key_hint text not null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz,
  cancelled_at timestamptz,
  window_start timestamptz,
  window_count int not null default 0
);
alter table save_keys enable row level security;
drop policy if exists p_save_keys_own on save_keys;
create policy p_save_keys_own on save_keys for select using (user_id = auth.uid());

create or replace function create_save_key(key_label text) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare raw text;
begin
  if auth.uid() is null then raise exception 'login required'; end if;
  if (select count(*) from save_keys where user_id = auth.uid() and cancelled_at is null) >= 10 then
    raise exception 'You already have 10 save keys; cancel one first';
  end if;
  raw := 'vlk_' || encode(gen_random_bytes(24), 'hex');
  insert into save_keys (user_id, label, key_hash, key_hint)
  values (auth.uid(), left(coalesce(nullif(trim(key_label), ''), 'Phone'), 40), encode(digest(raw, 'sha256'), 'hex'), right(raw, 4));
  return raw;
end $$;

create or replace function cancel_save_key(k uuid) returns void
language sql security definer set search_path = public as $$
  update save_keys set cancelled_at = now() where id = k and user_id = auth.uid() and cancelled_at is null
$$;

-- Server only: check a key, count it against 60 saves an hour, return its owner
create or replace function use_save_key(raw text) returns uuid
language plpgsql security definer set search_path = public, extensions as $$
declare uid uuid; cnt int;
begin
  if raw is null or raw !~ '^vlk_[0-9a-f]{48}$' then raise exception 'save key not valid' using errcode = 'VL401'; end if;
  update save_keys set last_used_at = now(),
    window_count = case when window_start is null or window_start < now() - interval '1 hour' then 1 else window_count + 1 end,
    window_start = case when window_start is null or window_start < now() - interval '1 hour' then now() else window_start end
  where key_hash = encode(digest(raw, 'sha256'), 'hex') and cancelled_at is null
  returning user_id, window_count into uid, cnt;
  if uid is null then raise exception 'save key not valid' using errcode = 'VL401'; end if;
  if cnt > 60 then raise exception 'too many saves in an hour with this key' using errcode = 'VL429'; end if;
  return uid;
end $$;

-- The one place a link becomes a saved video, for every phone path. Server only; save_link() below is the logged-in version.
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
    if note is not null and ex.notes is null then update videos set notes = left(note, 5000), updated_at = now() where id = vid; end if;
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

-- Logged-in version (web app and installed phone app): saves as the caller
create or replace function save_link(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'login required' using errcode = 'VL401'; end if;
  return save_link_core(auth.uid(), p);
end $$;

-- Server only: a Telegram tag button adds one tag, if the person may edit that library
create or replace function tag_video_for(uid uuid, vid uuid, tag uuid) returns text
language plpgsql security definer set search_path = public as $$
declare lib uuid; nm text;
begin
  select v.library_id into lib from videos v join library_members m on m.library_id = v.library_id and m.user_id = uid and m.role <> 'viewer'
  where v.id = vid;
  if lib is null then raise exception 'not allowed' using errcode = 'VL403'; end if;
  select name into nm from tags where id = tag and library_id = lib;
  if nm is null then raise exception 'tag not found' using errcode = 'VL404'; end if;
  insert into video_tags (library_id, video_id, tag_id, added_by, tagged_by) values (lib, vid, tag, 'member', uid) on conflict do nothing;
  return nm;
end $$;

-- Telegram: a one-time code typed to the bot ties a chat to a person. Only the server writes these.
create table if not exists telegram_links (
  user_id uuid primary key references profiles on delete cascade,
  chat_id text not null unique check (chat_id ~ '^-?\d{3,20}$'),
  linked_at timestamptz not null default now()
);
create table if not exists telegram_link_codes (
  user_id uuid primary key references profiles on delete cascade,
  code text not null unique,
  expires_at timestamptz not null
);
alter table telegram_links enable row level security;
alter table telegram_link_codes enable row level security;
drop policy if exists p_tg_links_own on telegram_links;
create policy p_tg_links_own on telegram_links for select using (user_id = auth.uid());
drop policy if exists p_tg_links_delete on telegram_links;
create policy p_tg_links_delete on telegram_links for delete using (user_id = auth.uid());

create or replace function create_telegram_link_code() returns text
language plpgsql security definer set search_path = public, extensions as $$
declare c text := upper(encode(gen_random_bytes(5), 'hex'));
begin
  if auth.uid() is null then raise exception 'login required'; end if;
  insert into telegram_link_codes (user_id, code, expires_at) values (auth.uid(), c, now() + interval '10 minutes')
  on conflict (user_id) do update set code = excluded.code, expires_at = excluded.expires_at;
  return c;
end $$;

create or replace function claim_telegram_link(c text, chat text) returns text
language plpgsql security definer set search_path = public as $$
declare uid uuid;
begin
  if chat !~ '^-?\d{3,20}$' then raise exception 'bad chat'; end if;
  delete from telegram_link_codes where code = upper(trim(c)) and expires_at > now() returning user_id into uid;
  if uid is null then return null; end if;
  delete from telegram_links where chat_id = chat or user_id = uid;
  insert into telegram_links (user_id, chat_id) values (uid, chat);
  update profiles set telegram_chat_id = chat where id = uid;  -- the same chat gets outlier alerts
  return (select display_name from profiles where id = uid);
end $$;

-- Web Push subscriptions (Android Chrome, desktop browsers, iPhone home screen app on iOS 16.4+)
create table if not exists push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles on delete cascade,
  endpoint text not null unique check (endpoint ~ '^https://' and length(endpoint) <= 1000),
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{80,100}$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_-]{16,30}$'),
  friend_saves boolean not null default false,
  created_at timestamptz not null default now()
);
alter table push_subscriptions enable row level security;
drop policy if exists p_push_own_read on push_subscriptions;
create policy p_push_own_read on push_subscriptions for select using (user_id = auth.uid());
drop policy if exists p_push_own_delete on push_subscriptions;
create policy p_push_own_delete on push_subscriptions for delete using (user_id = auth.uid());

create or replace function save_push_subscription(ep text, key_p256dh text, key_auth text, friends boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'login required'; end if;
  delete from push_subscriptions where endpoint = ep;  -- a phone that switched accounts
  insert into push_subscriptions (user_id, endpoint, p256dh, auth, friend_saves) values (auth.uid(), ep, key_p256dh, key_auth, coalesce(friends, false));
end $$;

-- Voice notes on a video: any member can record (like comments); only the author or the owner deletes
create table if not exists voice_notes (
  id uuid primary key default gen_random_uuid(),
  library_id uuid not null references libraries on delete cascade,
  video_id uuid not null references videos on delete cascade,
  user_id uuid not null references profiles default auth.uid(),
  path text not null unique,
  seconds int not null check (seconds between 1 and 300),
  transcript text check (length(transcript) <= 5000),
  created_at timestamptz not null default now()
);
drop trigger if exists t_voice_lib on voice_notes;
create trigger t_voice_lib before insert or update on voice_notes for each row execute function check_same_library();
alter table voice_notes enable row level security;
drop policy if exists p_voice_read on voice_notes;
create policy p_voice_read on voice_notes for select using (can_read(library_id));
drop policy if exists p_voice_insert on voice_notes;
create policy p_voice_insert on voice_notes for insert with check (can_read(library_id) and user_id = auth.uid()
  and path like library_id::text || '/' || video_id::text || '/%');
drop policy if exists p_voice_update on voice_notes;
create policy p_voice_update on voice_notes for update using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists p_voice_delete on voice_notes;
create policy p_voice_delete on voice_notes for delete using (user_id = auth.uid() or is_owner(library_id));

-- The recordings themselves, in a private storage bucket named by library and video
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('voice-notes', 'voice-notes', false, 5242880, array['audio/webm', 'audio/mp4', 'audio/ogg', 'audio/mpeg', 'audio/aac', 'audio/x-m4a'])
    on conflict (id) do nothing;
    execute 'drop policy if exists p_voice_obj_read on storage.objects';
    execute 'drop policy if exists p_voice_obj_insert on storage.objects';
    execute 'drop policy if exists p_voice_obj_delete on storage.objects';
    execute $p$create policy p_voice_obj_read on storage.objects for select to authenticated using (
      bucket_id = 'voice-notes' and public.can_read(public.try_uuid((storage.foldername(name))[1])))$p$;
    execute $p$create policy p_voice_obj_insert on storage.objects for insert to authenticated with check (
      bucket_id = 'voice-notes' and public.can_read(public.try_uuid((storage.foldername(name))[1])) and owner_id = auth.uid()::text)$p$;
    execute $p$create policy p_voice_obj_delete on storage.objects for delete to authenticated using (
      bucket_id = 'voice-notes' and (owner_id = auth.uid()::text or public.is_owner(public.try_uuid((storage.foldername(name))[1]))))$p$;
  end if;
end $$;

-- Friend activity: saves, tags, comments and voice notes, under each table's own library rules
create or replace view activity with (security_invoker = true) as
  select 'save'::text as kind, v.library_id, v.saved_by as user_id, v.id as video_id, v.created_at as at, v.saved_via as detail
  from videos v where v.source = 'saved' and v.saved_by is not null
  union all
  select 'tag', vt.library_id, vt.tagged_by, vt.video_id, vt.created_at, t.name
  from video_tags vt join tags t on t.id = vt.tag_id where vt.tagged_by is not null
  union all
  select 'comment', c.library_id, c.user_id, c.video_id, c.created_at, left(c.body, 140) from comments c
  union all
  select 'voice', n.library_id, n.user_id, n.video_id, n.created_at, n.seconds::text from voice_notes n;

alter publication supabase_realtime add table voice_notes;

-- Server-only functions: nobody but the service key may call them
do $$
declare f text;
begin
  foreach f in array array['use_save_key(text)', 'save_link_core(uuid, jsonb)', 'tag_video_for(uuid, uuid, uuid)', 'claim_telegram_link(text, text)'] loop
    execute format('revoke execute on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke execute on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke execute on function %s from authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
  foreach f in array array['create_save_key(text)', 'cancel_save_key(uuid)', 'save_link(jsonb)', 'create_telegram_link_code()', 'save_push_subscription(text, text, text, boolean)'] loop
    execute format('revoke execute on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke execute on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
end $$;
