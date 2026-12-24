-- Shared competitor video library: core schema with row-level security
create extension if not exists pgcrypto;

create type member_role as enum ('owner', 'editor', 'viewer');
create type platform as enum ('youtube', 'tiktok', 'instagram');
create type video_format as enum ('long', 'short');
create type tag_kind as enum ('hook', 'format', 'product', 'custom');
create type tag_source as enum ('member', 'ai');
create type pipeline_stage as enum ('saved', 'scripted', 'made', 'posted');
create type stat_source as enum ('api', 'page', 'oembed');

create table profiles (
  id uuid primary key references auth.users on delete cascade,
  display_name text not null,
  telegram_chat_id text,
  created_at timestamptz not null default now()
);

create table libraries (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 80),
  owner_id uuid not null references profiles,
  outlier_threshold numeric not null default 3 check (outlier_threshold >= 1),
  created_at timestamptz not null default now()
);

create table library_members (
  library_id uuid not null references libraries on delete cascade,
  user_id uuid not null references profiles on delete cascade,
  role member_role not null,
  primary key (library_id, user_id)
);

create table invites (
  code text primary key default encode(gen_random_bytes(12), 'hex'),
  library_id uuid not null references libraries on delete cascade,
  role member_role not null check (role <> 'owner'),
  created_by uuid not null references profiles,
  expires_at timestamptz not null default now() + interval '7 days',
  used_by uuid references profiles,
  used_at timestamptz
);

create table folders (
  id uuid primary key default gen_random_uuid(),
  library_id uuid not null references libraries on delete cascade,
  parent_id uuid references folders on delete cascade,
  name text not null,
  updated_at timestamptz not null default now()
);

create table accounts (
  id uuid primary key default gen_random_uuid(),
  library_id uuid not null references libraries on delete cascade,
  platform platform not null,
  platform_account_id text,
  handle text not null,
  display_name text,
  url text not null check (url ~* '^https?://'),
  tracked boolean not null default false,
  post_limit int not null default 20 check (post_limit between 5 and 50),
  updated_at timestamptz not null default now(),
  unique (library_id, platform, handle)
);

create table account_snapshots (
  id bigint generated always as identity primary key,
  library_id uuid not null references libraries on delete cascade,
  account_id uuid not null references accounts on delete cascade,
  taken_at timestamptz not null default now(),
  followers bigint,
  source stat_source not null
);

create table videos (
  id uuid primary key default gen_random_uuid(),
  library_id uuid not null references libraries on delete cascade,
  folder_id uuid references folders on delete set null,
  account_id uuid references accounts on delete set null,
  platform platform not null,
  platform_id text not null,
  format video_format not null,
  url text not null,
  title text,
  caption text,
  notes text,
  published_at timestamptz,
  thumbnail_url text,
  saved_by uuid not null references profiles,
  client_id uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (library_id, platform, platform_id),
  unique (library_id, client_id),
  check (url ~* '^https?://'),
  check (thumbnail_url is null or thumbnail_url ~* '^https?://'),
  check (length(coalesce(caption, '')) <= 5000 and length(coalesce(notes, '')) <= 5000 and length(coalesce(title, '')) <= 500)
);

create table video_stats (
  id bigint generated always as identity primary key,
  library_id uuid not null references libraries on delete cascade,
  video_id uuid not null references videos on delete cascade,
  taken_at timestamptz not null default now(),
  views bigint, likes bigint, comments bigint, shares bigint,
  source stat_source not null
);
create index on video_stats (video_id, taken_at desc);

create table tags (
  id uuid primary key default gen_random_uuid(),
  library_id uuid not null references libraries on delete cascade,
  kind tag_kind not null,
  name text not null,
  unique (library_id, kind, name)
);

create table video_tags (
  library_id uuid not null references libraries on delete cascade,
  video_id uuid not null references videos on delete cascade,
  tag_id uuid not null references tags on delete cascade,
  added_by tag_source not null default 'member',
  primary key (video_id, tag_id)
);

create table breakdowns (
  video_id uuid primary key references videos on delete cascade,
  library_id uuid not null references libraries on delete cascade,
  transcript text,
  transcript_source text,
  hook text, structure text, cta text, why_it_worked text,
  provider text not null,
  created_by uuid not null references profiles,
  updated_at timestamptz not null default now()
);

create table products (
  id uuid primary key default gen_random_uuid(),
  library_id uuid not null references libraries on delete cascade,
  name text not null,
  url text check (url is null or url ~* '^https?://'),
  price numeric, currency text, commission_pct numeric,
  shop_name text, notes text,
  updated_at timestamptz not null default now()
);

create table video_products (
  library_id uuid not null references libraries on delete cascade,
  video_id uuid not null references videos on delete cascade,
  product_id uuid not null references products on delete cascade,
  primary key (video_id, product_id)
);

create table comments (
  id uuid primary key default gen_random_uuid(),
  library_id uuid not null references libraries on delete cascade,
  video_id uuid not null references videos on delete cascade,
  user_id uuid not null references profiles,
  body text not null check (length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);

create table pipeline_items (
  id uuid primary key default gen_random_uuid(),
  library_id uuid not null references libraries on delete cascade,
  video_id uuid references videos on delete set null,
  stage pipeline_stage not null default 'saved',
  title text not null,
  due_date date,
  assignee_id uuid references profiles,
  version int not null default 1,
  updated_at timestamptz not null default now()
);

create table alerts (
  id uuid primary key default gen_random_uuid(),
  library_id uuid not null references libraries on delete cascade,
  video_id uuid not null references videos on delete cascade,
  ratio numeric not null,
  created_at timestamptz not null default now(),
  read_by uuid[] not null default '{}',
  unique (video_id)
);

-- Child rows must belong to the same library as their video
create function check_same_library() returns trigger language plpgsql as $$
begin
  if not exists (select 1 from videos v where v.id = new.video_id and v.library_id = new.library_id) then
    raise exception 'library mismatch';
  end if;
  return new;
end $$;
create trigger t_stats_lib before insert or update on video_stats for each row execute function check_same_library();
create trigger t_tags_lib before insert or update on video_tags for each row execute function check_same_library();
create trigger t_breakdowns_lib before insert or update on breakdowns for each row execute function check_same_library();
create trigger t_vprod_lib before insert or update on video_products for each row execute function check_same_library();
create trigger t_comments_lib before insert or update on comments for each row execute function check_same_library();
create trigger t_alerts_lib before insert or update on alerts for each row execute function check_same_library();

-- Role helpers (security definer so policies don't recurse into library_members)
create function role_in(lib uuid) returns member_role
language sql stable security definer set search_path = public as $$
  select role from library_members where library_id = lib and user_id = auth.uid()
$$;
create function can_read(lib uuid) returns boolean language sql stable as $$ select role_in(lib) is not null $$;
create function can_write(lib uuid) returns boolean language sql stable as $$ select role_in(lib) in ('owner', 'editor') $$;
create function is_owner(lib uuid) returns boolean language sql stable as $$ select role_in(lib) = 'owner' $$;

-- Owner becomes a member when a library is created
create function add_owner() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into library_members (library_id, user_id, role) values (new.id, new.owner_id, 'owner');
  return new;
end $$;
create trigger t_add_owner after insert on libraries for each row execute function add_owner();

alter table profiles enable row level security;
alter table libraries enable row level security;
alter table library_members enable row level security;
alter table invites enable row level security;

create policy p_profiles_self on profiles for all using (id = auth.uid()) with check (id = auth.uid());
create policy p_profiles_peers on profiles for select using (
  exists (select 1 from library_members a join library_members b on a.library_id = b.library_id
          where a.user_id = auth.uid() and b.user_id = profiles.id));

create policy p_lib_read on libraries for select using (can_read(id));
create policy p_lib_insert on libraries for insert with check (owner_id = auth.uid());
create policy p_lib_update on libraries for update using (is_owner(id));
create policy p_lib_delete on libraries for delete using (is_owner(id));

create policy p_mem_read on library_members for select using (can_read(library_id));
create policy p_mem_owner on library_members for update using (is_owner(library_id));
create policy p_mem_remove on library_members for delete using (is_owner(library_id) or user_id = auth.uid());

create policy p_inv_owner on invites for all using (is_owner(library_id)) with check (is_owner(library_id) and created_by = auth.uid());

-- Same policy shape for every library-scoped content table
do $$
declare t text;
begin
  foreach t in array array['folders','accounts','account_snapshots','videos','video_stats','tags',
                           'video_tags','breakdowns','products','video_products','pipeline_items','alerts'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy p_%s_read on %I for select using (can_read(library_id))', t, t);
    execute format('create policy p_%s_insert on %I for insert with check (can_write(library_id))', t, t);
    execute format('create policy p_%s_update on %I for update using (can_write(library_id)) with check (can_write(library_id))', t, t);
    execute format('create policy p_%s_delete on %I for delete using (can_write(library_id))', t, t);
  end loop;
end $$;

-- Comments: any member (viewers too) can comment; only the author changes or deletes
alter table comments enable row level security;
create policy p_comments_read on comments for select using (can_read(library_id));
create policy p_comments_insert on comments for insert with check (can_read(library_id) and user_id = auth.uid());
create policy p_comments_own on comments for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy p_comments_delete on comments for delete using (user_id = auth.uid() or is_owner(library_id));

-- Viewers may mark alerts as read through a function, not by editing rows
create function mark_alert_read(alert uuid) returns void
language sql security definer set search_path = public as $$
  update alerts set read_by = array_append(read_by, auth.uid())
  where id = alert and can_read(library_id) and not (auth.uid() = any(read_by))
$$;

-- Join a library with an invite code
create function accept_invite(invite_code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare inv invites;
begin
  select * into inv from invites where code = invite_code for update;
  if inv is null or inv.used_by is not null or inv.expires_at < now() then
    raise exception 'invite not valid';
  end if;
  insert into library_members (library_id, user_id, role) values (inv.library_id, auth.uid(), inv.role)
  on conflict (library_id, user_id) do nothing;
  update invites set used_by = auth.uid(), used_at = now() where code = invite_code;
  return inv.library_id;
end $$;

-- Save or update a video with a stats row and tags, in one step, under the caller's rights
create function save_video(p jsonb) returns uuid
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

-- Outlier ratio: a post's latest views over the median of the account's recent posts of the same format
create function outlier_ratio(v uuid) returns numeric language sql stable as $$
  with me as (
    select vi.id, vi.account_id, vi.format,
           (select views from video_stats s where s.video_id = vi.id order by taken_at desc limit 1) as views
    from videos vi where vi.id = v
  ), peers as (
    select (select views from video_stats s where s.video_id = o.id order by taken_at desc limit 1) as views
    from videos o, me
    where o.account_id = me.account_id and o.format = me.format and o.id <> me.id
    order by o.published_at desc nulls last
    limit (select coalesce(a.post_limit, 20) from accounts a, me where a.id = me.account_id)
  )
  select case when count(peers.views) >= 5
              then (select views from me) / nullif(percentile_cont(0.5) within group (order by peers.views), 0)
         end
  from peers
$$;

-- Create a profile row for every new login
create function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email, '@', 1)));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
for each row execute function handle_new_user();

-- Live updates for the tables the apps watch
alter publication supabase_realtime add table videos, video_tags, comments, pipeline_items, alerts;
