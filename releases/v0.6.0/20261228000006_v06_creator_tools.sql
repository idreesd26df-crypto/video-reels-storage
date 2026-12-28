-- v0.6: creator tools (hooks, AI scripts and briefs, product research, competitor insights, posting plan,
-- read-only share links), automatic retry of missing video details, and fixes found in review.
-- Safe to run after the v0.4 migration (20261227000005). Run it once.

-- The owner of a library can't be swapped by editing the row (the owner-only rules depend on it)
create or replace function protect_library_owner() returns trigger language plpgsql as $$
begin
  if new.owner_id is distinct from old.owner_id then raise exception 'The owner of a library can''t be changed'; end if;
  return new;
end $$;
drop trigger if exists t_protect_library_owner on libraries;
create trigger t_protect_library_owner before update on libraries for each row execute function protect_library_owner();

-- Videos saved before their details could be read are retried by the daily run (a few at a time, at most 3 tries)
alter table videos add column if not exists enrich_attempts int not null default 0;
alter table videos add column if not exists enrich_tried_at timestamptz;
create index if not exists videos_need_details on videos (created_at desc) where title is null and source = 'saved';

-- Pipeline ideas carry the hook, notes, an AI script or creator brief, the product, where it will be posted
-- and a repurpose checklist (TikTok -> Reels -> Shorts)
alter table pipeline_items add column if not exists hook text check (length(hook) <= 500);
alter table pipeline_items add column if not exists notes text check (length(notes) <= 5000);
alter table pipeline_items add column if not exists script jsonb check (script is null or (jsonb_typeof(script) = 'object' and length(script::text) <= 20000));
alter table pipeline_items add column if not exists product_id uuid references products on delete set null;
alter table pipeline_items add column if not exists platforms text[] not null default '{}'
  check (platforms <@ array['tiktok', 'reels', 'shorts', 'youtube']::text[]);
alter table pipeline_items add column if not exists repurpose jsonb not null default '{}'
  check (jsonb_typeof(repurpose) = 'object' and length(repurpose::text) <= 2000);
alter table pipeline_items add column if not exists created_at timestamptz not null default now();
create index if not exists pipeline_items_library on pipeline_items (library_id, due_date);

-- A pipeline item's video and product must be in the same library as the item
create or replace function check_item_refs() returns trigger language plpgsql as $$
begin
  if new.product_id is not null and not exists (select 1 from products p where p.id = new.product_id and p.library_id = new.library_id) then
    raise exception 'library mismatch';
  end if;
  if new.video_id is not null and not exists (select 1 from videos v where v.id = new.video_id and v.library_id = new.library_id) then
    raise exception 'library mismatch';
  end if;
  return new;
end $$;
drop trigger if exists t_item_refs on pipeline_items;
create trigger t_item_refs before insert or update of product_id, video_id, library_id on pipeline_items
  for each row execute function check_item_refs();

-- Products: the angle that sells it
alter table products add column if not exists winning_angle text check (length(winning_angle) <= 1000);

-- Per-person daily limits for the shared free Gemini key (tag suggestions, scripts, creator briefs)
create table if not exists ai_usage (
  user_id uuid not null references profiles on delete cascade,
  day date not null,
  kind text not null check (kind in ('tags', 'script', 'brief')),
  count int not null default 0,
  primary key (user_id, day, kind)
);
alter table ai_usage enable row level security;
drop policy if exists p_ai_usage_own on ai_usage;
create policy p_ai_usage_own on ai_usage for select using (user_id = auth.uid());

-- Counts one AI request for the caller; fails once today's limit is used up. Returns how many are left today.
create or replace function take_ai_quota(what text) returns int
language plpgsql security definer set search_path = public as $$
declare lim int := case what when 'tags' then 100 when 'script' then 30 when 'brief' then 30 end; n int;
begin
  if auth.uid() is null then raise exception 'login required' using errcode = 'VL401'; end if;
  if lim is null then raise exception 'unknown AI task' using errcode = 'VL400'; end if;
  insert into ai_usage (user_id, day, kind, count) values (auth.uid(), (now() at time zone 'utc')::date, what, 1)
  on conflict (user_id, day, kind) do update set count = ai_usage.count + 1
  returning count into n;
  if n > lim then raise exception 'You used today''s % AI requests of this kind; try again tomorrow', lim using errcode = 'VL429'; end if;
  return lim - n;
end $$;

-- Mark every alert in a library read in one step (was one request per alert)
create or replace function mark_all_alerts_read(lib uuid) returns int
language sql security definer set search_path = public as $$
  with done as (
    update alerts set read_by = array_append(read_by, auth.uid())
    where library_id = lib and auth.uid() is not null and can_read(lib) and not (auth.uid() = any(read_by))
    returning 1
  )
  select count(*)::int from done
$$;

-- Momentum: each video's latest views and how many it gained in the last N days (from the readings the app keeps).
-- The baseline is the last reading before the window, else the first reading inside it.
create or replace function video_momentum(lib uuid, window_days int default 7)
returns table (video_id uuid, views bigint, gained bigint)
language sql stable security invoker set search_path = public as $$
  select v.id, latest.views, greatest(coalesce(latest.views - base.views, 0), 0)
  from videos v
  cross join lateral (
    select s.views from video_stats s where s.video_id = v.id and s.views is not null order by s.taken_at desc limit 1
  ) latest
  left join lateral (
    select b.views from (
      (select s.views, 0 as pri from video_stats s
       where s.video_id = v.id and s.views is not null and s.taken_at <= now() - make_interval(days => least(greatest(window_days, 1), 90))
       order by s.taken_at desc limit 1)
      union all
      (select s.views, 1 as pri from video_stats s
       where s.video_id = v.id and s.views is not null and s.taken_at > now() - make_interval(days => least(greatest(window_days, 1), 90))
       order by s.taken_at asc limit 1)
    ) b order by b.pri limit 1
  ) base on true
  where v.library_id = lib and v.archived_at is null
$$;

-- Read-only share links for one folder, for a client or a creator you brief. Only a hash of the link is kept.
-- Anyone with the link sees the folder's videos (link, title, thumbnail, views, hook and format tags); never comments,
-- voice notes, members or other folders. Notes are shown only if the person who shared it chose so.
create table if not exists folder_shares (
  id uuid primary key default gen_random_uuid(),
  library_id uuid not null references libraries on delete cascade,
  folder_id uuid not null references folders on delete cascade,
  token_hash text not null unique,
  token_hint text not null,
  show_notes boolean not null default false,
  created_by uuid not null references profiles on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  revoked_at timestamptz
);
alter table folder_shares enable row level security;
drop policy if exists p_folder_shares_read on folder_shares;
create policy p_folder_shares_read on folder_shares for select using (can_read(library_id));
drop policy if exists p_folder_shares_delete on folder_shares;
create policy p_folder_shares_delete on folder_shares for delete using (can_write(library_id));

create or replace function create_folder_share(folder uuid, valid_days int, notes boolean) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare lib uuid; raw text;
begin
  if auth.uid() is null then raise exception 'login required' using errcode = 'VL401'; end if;
  select library_id into lib from folders where id = folder;
  if lib is null or not coalesce(can_write(lib), false) then raise exception 'Only editors can share this folder' using errcode = 'VL403'; end if;
  if (select count(*) from folder_shares where library_id = lib and revoked_at is null) >= 20 then
    raise exception 'This library already has 20 share links; turn one off first' using errcode = 'VL429';
  end if;
  raw := 'vls_' || encode(gen_random_bytes(24), 'hex');
  insert into folder_shares (library_id, folder_id, token_hash, token_hint, show_notes, created_by, expires_at)
  values (lib, folder, encode(digest(raw, 'sha256'), 'hex'), right(raw, 4), coalesce(notes, false), auth.uid(),
          case when coalesce(valid_days, 0) > 0 then now() + make_interval(days => least(valid_days, 365)) end);
  return raw;
end $$;

create or replace function revoke_folder_share(share uuid) returns void
language sql security definer set search_path = public as $$
  update folder_shares set revoked_at = now() where id = share and revoked_at is null and can_write(library_id)
$$;

-- What a share link shows. Callable without signing in; the long random link is the only key.
create or replace function shared_folder(token text) returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
declare s folder_shares; fname text;
begin
  if token is null or token !~ '^vls_[0-9a-f]{48}$' then return null; end if;
  select * into s from folder_shares where token_hash = encode(digest(token, 'sha256'), 'hex')
    and revoked_at is null and (expires_at is null or expires_at > now());
  if s.id is null then return null; end if;
  select name into fname from folders where id = s.folder_id;
  return jsonb_build_object(
    'folder', fname,
    'expires_at', s.expires_at,
    'videos', coalesce((
      select jsonb_agg(x order by x.views desc nulls last) from (
        select v.platform, v.format, v.url, v.title, left(v.caption, 300) as caption, v.thumbnail_url, v.published_at,
          case when s.show_notes then v.notes end as notes,
          (select b.hook from breakdowns b where b.video_id = v.id) as hook,
          (select st.views from video_stats st where st.video_id = v.id and st.views is not null order by st.taken_at desc limit 1) as views,
          (select coalesce(jsonb_agg(t.kind || ': ' || t.name order by t.kind, t.name), '[]'::jsonb)
             from video_tags vt join tags t on t.id = vt.tag_id where vt.video_id = v.id and t.kind in ('hook', 'format')) as tags
        from videos v
        where v.folder_id = s.folder_id and v.library_id = s.library_id and v.archived_at is null
        order by v.created_at desc limit 200
      ) x), '[]'::jsonb));
end $$;

-- Who may call what
do $$
declare f text;
begin
  foreach f in array array['take_ai_quota(text)', 'mark_all_alerts_read(uuid)', 'video_momentum(uuid, int)',
                           'create_folder_share(uuid, int, boolean)', 'revoke_folder_share(uuid)'] loop
    execute format('revoke execute on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke execute on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
  execute 'revoke execute on function shared_folder(text) from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'grant execute on function shared_folder(text) to anon'; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then execute 'grant execute on function shared_folder(text) to authenticated'; end if;
end $$;
