-- Video Library 0.13.0: working as a team.
-- * library_members.areas: null = the whole library (as before). A list = a team member who sees only their own tasks and
--   the areas in the list: 'library', 'competitors', 'products', 'pipeline' (see), the same with '+' (see and add), and
--   'ch:<channel id>' (the ideas for that channel).
-- * library_members.manager: an editor who gives out and approves work. paused: keeps the person, stops their access.
-- * tasks: work given to a person, what they handed in, and the answer.
-- * added_by on products, ideas, channels and creators (videos have saved_by).
-- How access is closed: role_in() answers nothing for a paused or limited person, so every rule made before this one
-- (they all go through it) shuts them out. The rules below then open only what their areas name.
-- Safe to run more than once.

alter table library_members add column if not exists areas text[];
alter table library_members add column if not exists manager boolean not null default false;
alter table library_members add column if not exists paused boolean not null default false;
alter table invites add column if not exists areas text[];
alter table invites add column if not exists manager boolean not null default false;

-- Keeps a membership consistent. Older apps only know the role, so a team member's role says whether they may save videos.
create or replace function tidy_member() returns trigger language plpgsql as $$
declare a text;
begin
  if new.role = 'owner' then new.areas := null; new.manager := false; new.paused := false;
  elsif new.areas is not null then
    foreach a in array new.areas loop
      if a !~ '^((library|competitors|products|pipeline)\+?|ch:[0-9a-f-]{36})$' then raise exception 'Unknown area: %', left(a, 60); end if;
    end loop;
    if cardinality(new.areas) > 500 then raise exception 'Too many areas'; end if;
    -- Adding always includes seeing
    new.areas := array(select distinct x from (select unnest(new.areas) x union select rtrim(unnest(new.areas), '+')) t order by x);
    new.manager := false;
    new.role := case when 'library+' = any(new.areas) then 'editor' else 'viewer' end::member_role;
  elsif new.role <> 'editor' then new.manager := false;
  end if;
  return new;
end $$;
drop trigger if exists t_tidy_member on library_members;
create trigger t_tidy_member before insert or update on library_members for each row execute function tidy_member();

create or replace function role_in(lib uuid) returns member_role
language sql stable security definer set search_path = public as $$
  select role from library_members where library_id = lib and user_id = auth.uid() and not paused and areas is null
$$;
-- In the library at all, limited or not (never while paused)
create or replace function is_member(lib uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from library_members where library_id = lib and user_id = auth.uid() and not paused)
$$;
-- A team member with this area switched on
create or replace function in_area(lib uuid, area text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from library_members where library_id = lib and user_id = auth.uid() and not paused and area = any(areas))
$$;
-- May this person add to an area: editors everywhere, team members where it is switched on
create or replace function can_add(lib uuid, area text) returns boolean
language sql stable security definer set search_path = public as $$ select coalesce(can_write(lib), false) or in_area(lib, area || '+') $$;
-- Gives out and approves work
create or replace function can_manage(lib uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from library_members where library_id = lib and user_id = auth.uid() and not paused and areas is null
    and (role = 'owner' or (role = 'editor' and manager)))
$$;
create or replace function my_channel_ids(lib uuid) returns text[]
language sql stable security definer set search_path = public as $$
  select array(select substr(a, 4) from library_members m, unnest(m.areas) a where m.library_id = lib and m.user_id = auth.uid() and not m.paused and a like 'ch:%')
$$;
create or replace function is_teammate(who uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from library_members me join library_members b on b.library_id = me.library_id
    where me.user_id = auth.uid() and not me.paused and b.user_id = who)
$$;

-- Who added it. Set by the database, so nobody can sign with another name.
do $$
declare t text;
begin
  foreach t in array array['products', 'pipeline_items', 'channels', 'accounts'] loop
    execute format('alter table %I add column if not exists added_by uuid references profiles on delete set null', t);
  end loop;
end $$;
-- When it was added (unknown for what was there before)
alter table products add column if not exists added_at timestamptz;
alter table products alter column added_at set default now();
alter table accounts add column if not exists added_at timestamptz;
alter table accounts alter column added_at set default now();
create or replace function stamp_added_by() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then new.added_by := auth.uid();
  elsif new.added_by is not null then new.added_by := old.added_by; -- (it may be emptied: a deleted account)
  end if;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['products', 'pipeline_items', 'channels', 'accounts'] loop
    execute format('drop trigger if exists t_added_by on %I', t);
    execute format('create trigger t_added_by before insert or update of added_by on %I for each row execute function stamp_added_by()', t);
  end loop;
end $$;
-- A team member can't put their name on someone else's video (they may delete the ones they added)
create or replace function keep_saved_by() returns trigger language plpgsql as $$
begin
  if auth.uid() is not null and new.saved_by is distinct from old.saved_by and role_in(old.library_id) is null and new.saved_by is not null then new.saved_by := old.saved_by; end if;
  return new;
end $$;
drop trigger if exists t_keep_saved_by on videos;
create trigger t_keep_saved_by before update of saved_by on videos for each row execute function keep_saved_by();

-- Work given to a person
create table if not exists tasks (
  id uuid primary key default gen_random_uuid(),
  library_id uuid not null references libraries on delete cascade,
  item_id uuid references pipeline_items on delete cascade,
  step text check (step ~ '^[a-z]{2,20}$'),
  title text not null check (char_length(title) between 1 and 200),
  details text check (char_length(details) <= 4000),
  assignee_id uuid not null references profiles on delete cascade,
  created_by uuid references profiles on delete set null default auth.uid(),
  due date,
  status text not null default 'todo' check (status in ('todo', 'submitted', 'changes', 'done')),
  link text check (link ~* '^https?://' and char_length(link) <= 2000),
  note text check (char_length(note) <= 4000),
  feedback text check (char_length(feedback) <= 4000),
  sent_back int not null default 0,
  first_submitted_at timestamptz, submitted_at timestamptz, approved_at timestamptz,
  told text, -- the state the last alert was about, so each change is told once
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists tasks_library on tasks (library_id, status, due);
create index if not exists tasks_assignee on tasks (assignee_id, status);
create index if not exists tasks_item on tasks (item_id) where item_id is not null;

create or replace function check_task() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.item_id is not null and not exists (select 1 from pipeline_items where id = new.item_id and library_id = new.library_id) then
    raise exception 'That idea is not in this library'; end if;
  if (tg_op = 'INSERT' or new.assignee_id <> old.assignee_id or new.library_id <> old.library_id)
    and not exists (select 1 from library_members where library_id = new.library_id and user_id = new.assignee_id and not paused) then
    raise exception 'Pick someone who is in this library and not paused'; end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists t_check_task on tasks;
create trigger t_check_task before insert or update on tasks for each row execute function check_task();

alter table tasks enable row level security;
drop policy if exists p_tasks_read on tasks;
create policy p_tasks_read on tasks for select using (can_read(library_id) or (assignee_id = auth.uid() and is_member(library_id)));
drop policy if exists p_tasks_insert on tasks;
create policy p_tasks_insert on tasks for insert with check (can_manage(library_id) and created_by = auth.uid());
drop policy if exists p_tasks_update on tasks;
create policy p_tasks_update on tasks for update using (can_manage(library_id)) with check (can_manage(library_id));
drop policy if exists p_tasks_delete on tasks;
create policy p_tasks_delete on tasks for delete using (can_manage(library_id));
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then grant select, insert, update, delete on tasks to authenticated; end if;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on tasks from anon; end if;
end $$;

-- Handing in work: only the person it was given to, and not once it is approved
create or replace function submit_task(t uuid, work_link text, work_note text) returns void
language plpgsql security definer set search_path = public as $$
declare l text := nullif(btrim(coalesce(work_link, '')), ''); n text := nullif(btrim(coalesce(work_note, '')), '');
begin
  if l is null and n is null then raise exception 'Add a link to the work or write a note'; end if;
  if l is not null and l !~* '^https?://' then raise exception 'The link must start with https://'; end if;
  update tasks set link = l, note = left(n, 4000), status = 'submitted', submitted_at = now(), first_submitted_at = coalesce(first_submitted_at, now())
  where id = t and assignee_id = auth.uid() and is_member(library_id) and status <> 'done';
  if not found then raise exception 'This task is not yours or is already approved'; end if;
end $$;
-- Approving ticks the step on the idea; the app then moves the idea on. Sending back needs a reason.
create or replace function review_task(t uuid, approve boolean, comment text) returns void
language plpgsql security definer set search_path = public as $$
declare k tasks; c text := left(nullif(btrim(coalesce(comment, '')), ''), 4000);
begin
  select * into k from tasks where id = t and can_manage(library_id) for update;
  if k.id is null then raise exception 'Only the owner or a manager can approve work'; end if;
  if not approve and c is null then raise exception 'Say what to change'; end if;
  if approve then
    update tasks set status = 'done', approved_at = now(), feedback = c where id = t;
    if k.item_id is not null and k.step is not null then
      update pipeline_items set work = jsonb_set(work, '{done}', coalesce(work->'done', '[]'::jsonb) || to_jsonb(k.step)), version = version + 1, updated_at = now()
      where id = k.item_id and not coalesce(work->'done', '[]'::jsonb) ? k.step;
    end if;
  else
    update tasks set status = 'changes', approved_at = null, feedback = c, sent_back = sent_back + 1 where id = t;
  end if;
end $$;
revoke all on function submit_task(uuid, text, text) from public;
revoke all on function review_task(uuid, boolean, text) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function submit_task(uuid, text, text), review_task(uuid, boolean, text) to authenticated; end if;
end $$;

-- The ideas, videos and products behind a person's own tasks, and the ideas they are assigned to
create or replace function my_task_refs(what text) returns setof uuid
language sql stable security definer set search_path = public as $$
  select case what when 'item' then i.id when 'video' then i.video_id when 'product' then i.product_id end
  from tasks t join pipeline_items i on i.id = t.item_id
  join library_members m on m.library_id = t.library_id and m.user_id = t.assignee_id and not m.paused
  where t.assignee_id = auth.uid()
  union
  select case what when 'item' then i.id when 'video' then i.video_id when 'product' then i.product_id end
  from pipeline_items i where i.assignee_id = auth.uid() and is_member(i.library_id)
$$;

-- What a team member's areas open. These only ever add to the rules above, and none of them applies to a paused person.
do $$
declare r record;
begin
  for r in select * from (values
    ('library_members', 'own', 'select', $q$user_id = auth.uid()$q$),
    ('libraries', 'member', 'select', $q$is_member(id)$q$),
    ('profiles', 'team', 'select', $q$is_teammate(id)$q$),
    -- Seeing
    ('folders', 'area_read', 'select', $q$in_area(library_id, 'library')$q$),
    ('tags', 'area_read', 'select', $q$in_area(library_id, 'library')$q$),
    ('videos', 'area_read', 'select', $q$in_area(library_id, 'library+') or (source = 'saved' and in_area(library_id, 'library')) or (source = 'tracked' and in_area(library_id, 'competitors')) or id in (select my_task_refs('video'))$q$),
    ('video_stats', 'area_read', 'select', $q$(in_area(library_id, 'library') or in_area(library_id, 'competitors')) and exists (select 1 from videos v where v.id = video_id)$q$),
    ('video_tags', 'area_read', 'select', $q$in_area(library_id, 'library') and exists (select 1 from videos v where v.id = video_id)$q$),
    ('breakdowns', 'area_read', 'select', $q$in_area(library_id, 'library') and exists (select 1 from videos v where v.id = video_id)$q$),
    ('comments', 'area_read', 'select', $q$in_area(library_id, 'library') and exists (select 1 from videos v where v.id = video_id)$q$),
    ('voice_notes', 'area_read', 'select', $q$in_area(library_id, 'library') and exists (select 1 from videos v where v.id = video_id)$q$),
    ('video_products', 'area_read', 'select', $q$in_area(library_id, 'products') or in_area(library_id, 'library')$q$),
    ('products', 'area_read', 'select', $q$in_area(library_id, 'products') or id in (select my_task_refs('product'))$q$),
    ('accounts', 'area_read', 'select', $q$in_area(library_id, 'competitors') or in_area(library_id, 'library+') or (in_area(library_id, 'library') and exists (select 1 from videos v where v.account_id = accounts.id and v.source = 'saved'))$q$),
    ('account_snapshots', 'area_read', 'select', $q$in_area(library_id, 'competitors')$q$),
    ('alerts', 'area_read', 'select', $q$in_area(library_id, 'competitors')$q$),
    ('pipeline_items', 'area_read', 'select', $q$in_area(library_id, 'pipeline') or id in (select my_task_refs('item')) or work->'channels' ?| my_channel_ids(library_id)$q$),
    ('channels', 'area_read', 'select', $q$in_area(library_id, 'pipeline') or id::text = any(my_channel_ids(library_id))$q$),
    -- Adding and editing
    ('videos', 'area_insert', 'insert', $q$in_area(library_id, 'library+') and saved_by = auth.uid()$q$),
    ('videos', 'area_update', 'update', $q$in_area(library_id, 'library+')$q$),
    ('video_stats', 'area_insert', 'insert', $q$in_area(library_id, 'library+')$q$),
    ('tags', 'area_insert', 'insert', $q$in_area(library_id, 'library+')$q$),
    ('tags', 'area_update', 'update', $q$in_area(library_id, 'library+')$q$),
    ('video_tags', 'area_insert', 'insert', $q$in_area(library_id, 'library+')$q$),
    ('video_tags', 'area_update', 'update', $q$in_area(library_id, 'library+')$q$),
    ('video_tags', 'area_delete', 'delete', $q$in_area(library_id, 'library+')$q$),
    ('breakdowns', 'area_insert', 'insert', $q$in_area(library_id, 'library+')$q$),
    ('breakdowns', 'area_update', 'update', $q$in_area(library_id, 'library+')$q$),
    ('comments', 'area_insert', 'insert', $q$in_area(library_id, 'library') and user_id = auth.uid()$q$),
    ('voice_notes', 'area_insert', 'insert', $q$in_area(library_id, 'library') and user_id = auth.uid() and path like library_id::text || '/' || video_id::text || '/%'$q$),
    ('products', 'area_insert', 'insert', $q$in_area(library_id, 'products+')$q$),
    ('products', 'area_update', 'update', $q$in_area(library_id, 'products+')$q$),
    ('video_products', 'area_insert', 'insert', $q$in_area(library_id, 'products+') or in_area(library_id, 'library+')$q$),
    ('video_products', 'area_delete', 'delete', $q$in_area(library_id, 'products+')$q$),
    ('accounts', 'area_insert', 'insert', $q$in_area(library_id, 'competitors+') or in_area(library_id, 'library+')$q$),
    ('accounts', 'area_update', 'update', $q$in_area(library_id, 'competitors+') or in_area(library_id, 'library+')$q$),
    ('account_snapshots', 'area_insert', 'insert', $q$in_area(library_id, 'competitors+')$q$),
    ('pipeline_items', 'area_insert', 'insert', $q$in_area(library_id, 'pipeline+')$q$),
    ('pipeline_items', 'area_update', 'update', $q$in_area(library_id, 'pipeline+')$q$),
    -- Deleting: only what they added themselves
    ('videos', 'area_delete', 'delete', $q$in_area(library_id, 'library+') and saved_by = auth.uid()$q$),
    ('products', 'area_delete', 'delete', $q$in_area(library_id, 'products+') and added_by = auth.uid()$q$),
    ('pipeline_items', 'area_delete', 'delete', $q$in_area(library_id, 'pipeline+') and added_by = auth.uid()$q$)
  ) as v(tbl, nm, cmd, rule) loop
    execute format('drop policy if exists p_%s_%s on %I', r.tbl, r.nm, r.tbl);
    execute format('create policy p_%s_%s on %I for %s %s', r.tbl, r.nm, r.tbl, r.cmd,
      case r.cmd when 'insert' then format('with check (%s)', r.rule) when 'update' then format('using (%s) with check (%s)', r.rule, r.rule) else format('using (%s)', r.rule) end);
  end loop;
end $$;
-- A paused person can't change or remove what they once wrote either
drop policy if exists p_comments_delete on comments;
create policy p_comments_delete on comments for delete using ((user_id = auth.uid() and is_member(library_id)) or is_owner(library_id));
drop policy if exists p_voice_update on voice_notes;
create policy p_voice_update on voice_notes for update using (user_id = auth.uid() and is_member(library_id)) with check (user_id = auth.uid() and is_member(library_id));
drop policy if exists p_voice_delete on voice_notes;
create policy p_voice_delete on voice_notes for delete using ((user_id = auth.uid() and is_member(library_id)) or is_owner(library_id));
drop policy if exists p_comments_own on comments;
create policy p_comments_own on comments for update using (user_id = auth.uid() and is_member(library_id)) with check (user_id = auth.uid() and (can_read(library_id) or in_area(library_id, 'library')));

-- Files: covers and voice notes for team members with the Library area
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    execute 'drop policy if exists p_team_obj_read on storage.objects';
    execute 'drop policy if exists p_team_obj_insert on storage.objects';
    execute 'drop policy if exists p_team_obj_update on storage.objects';
    execute $p$create policy p_team_obj_read on storage.objects for select to authenticated using (
      bucket_id in ('covers', 'voice-notes') and public.in_area(public.try_uuid((storage.foldername(name))[1]), 'library'))$p$;
    execute $p$create policy p_team_obj_insert on storage.objects for insert to authenticated with check (
      (bucket_id = 'covers' and public.in_area(public.try_uuid((storage.foldername(name))[1]), 'library+'))
      or (bucket_id = 'voice-notes' and public.in_area(public.try_uuid((storage.foldername(name))[1]), 'library') and owner_id = auth.uid()::text))$p$;
    execute $p$create policy p_team_obj_update on storage.objects for update to authenticated using (
      bucket_id = 'covers' and public.in_area(public.try_uuid((storage.foldername(name))[1]), 'library+')) with check (
      bucket_id = 'covers' and public.in_area(public.try_uuid((storage.foldername(name))[1]), 'library+'))$p$;
  end if;
end $$;

-- Names of the people in a library, for everyone in it (limited people see names, not what others may open)
create or replace function library_people(lib uuid)
returns table (user_id uuid, display_name text, role member_role)
language sql stable security definer set search_path = public as $$
  select m.user_id, p.display_name, m.role from library_members m join profiles p on p.id = m.user_id
  where m.library_id = lib and is_member(lib)
  order by case m.role when 'owner' then 0 when 'editor' then 1 else 2 end, p.display_name
$$;

create or replace function accept_invite(invite_code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare inv invites;
begin
  select * into inv from invites where code = invite_code for update;
  if inv is null or inv.used_by is not null or inv.expires_at < now() then
    raise exception 'invite not valid';
  end if;
  insert into library_members (library_id, user_id, role, areas, manager) values (inv.library_id, auth.uid(), inv.role, inv.areas, inv.manager)
  on conflict (library_id, user_id) do nothing;
  update invites set used_by = auth.uid(), used_at = now() where code = invite_code;
  return inv.library_id;
end $$;

create or replace function mark_alert_read(alert uuid) returns void
language sql security definer set search_path = public as $$
  update alerts set read_by = array_append(read_by, auth.uid())
  where id = alert and (can_read(library_id) or in_area(library_id, 'competitors')) and not (auth.uid() = any(read_by))
$$;
create or replace function mark_all_alerts_read(lib uuid) returns int
language sql security definer set search_path = public as $$
  with done as (
    update alerts set read_by = array_append(read_by, auth.uid())
    where library_id = lib and auth.uid() is not null and (can_read(lib) or in_area(lib, 'competitors')) and not (auth.uid() = any(read_by))
    returning 1
  )
  select count(*)::int from done
$$;

alter table ai_usage drop constraint if exists ai_usage_kind_check;
alter table ai_usage add constraint ai_usage_kind_check check (kind in ('tags', 'script', 'brief', 'similar'));
-- Same function as before with one more kind: looking for similar YouTube channels (the free key allows 100 a day in all)
create or replace function take_ai_quota(what text) returns int
language plpgsql security definer set search_path = public as $$
declare lim int := case what when 'tags' then 100 when 'script' then 30 when 'brief' then 30 when 'similar' then 20 end; n int;
begin
  if auth.uid() is null then raise exception 'login required' using errcode = 'VL401'; end if;
  if lim is null then raise exception 'unknown AI task' using errcode = 'VL400'; end if;
  insert into ai_usage (user_id, day, kind, count) values (auth.uid(), (now() at time zone 'utc')::date, what, 1)
  on conflict (user_id, day, kind) do update set count = ai_usage.count + 1
  returning count into n;
  if n > lim then raise exception 'You used today''s % requests of this kind; try again tomorrow', lim using errcode = 'VL429'; end if;
  return lim - n;
end $$;

do $$
declare t text;
begin
  foreach t in array array['tasks', 'channels'] loop
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
      and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = t) then
      execute format('alter publication supabase_realtime add table %I', t);
    end if;
  end loop;
end $$;

-- Saving by link and Telegram tags read the membership themselves: the same functions, now refusing a paused person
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
create or replace function tag_video_for(uid uuid, vid uuid, tag uuid) returns text
language plpgsql security definer set search_path = public as $$
declare lib uuid; nm text;
begin
  select v.library_id into lib from videos v join library_members m on m.library_id = v.library_id and m.user_id = uid and not m.paused and m.role <> 'viewer'
  where v.id = vid;
  if lib is null then raise exception 'not allowed' using errcode = 'VL403'; end if;
  select name into nm from tags where id = tag and library_id = lib;
  if nm is null then raise exception 'tag not found' using errcode = 'VL404'; end if;
  insert into video_tags (library_id, video_id, tag_id, added_by, tagged_by) values (lib, vid, tag, 'member', uid) on conflict do nothing;
  return nm;
end $$;
