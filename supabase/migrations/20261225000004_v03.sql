-- v0.3: YouTube @name links, Instagram tracking status, Google sign-in names

-- Last check of a tracked account, so the app can show "checked 2h ago" or what went wrong
alter table accounts add column if not exists last_checked_at timestamptz;
alter table accounts add column if not exists last_error text check (length(last_error) <= 300);

-- A YouTube account added by @name (or /user/ name) becomes the real channel once its ID is known.
-- If the library already has that channel (for example from a saved video), the two are merged into one.
create or replace function resolve_youtube_account(acc uuid, channel_id text, title text) returns uuid
language plpgsql security invoker set search_path = public as $$
declare a accounts; other uuid;
begin
  if channel_id !~ '^UC[A-Za-z0-9_-]{22}$' then raise exception 'not a YouTube channel ID'; end if;
  select * into a from accounts where id = acc and platform = 'youtube';
  if a.id is null then raise exception 'account not found'; end if;
  select id into other from accounts
  where library_id = a.library_id and platform = 'youtube' and id <> acc and (handle = channel_id or platform_account_id = channel_id)
  limit 1;
  if other is not null then
    update accounts set tracked = accounts.tracked or a.tracked, post_limit = greatest(accounts.post_limit, a.post_limit),
      platform_account_id = channel_id, display_name = coalesce(nullif(title, ''), accounts.display_name),
      url = case when a.url ~ '/@' then a.url else accounts.url end, last_error = null, updated_at = now()
    where id = other;
    update videos set account_id = other where account_id = acc;
    update account_snapshots set account_id = other where account_id = acc;
    delete from accounts where id = acc;
    return other;
  end if;
  update accounts set handle = channel_id, platform_account_id = channel_id, display_name = coalesce(nullif(title, ''), display_name),
    last_error = null, updated_at = now()
  where id = acc;
  return acc;
end $$;

-- Google sign-in gives "full_name" or "name" instead of the display_name the sign-up form sends
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, display_name)
  values (new.id, left(coalesce(nullif(trim(new.raw_user_meta_data->>'display_name'), ''), nullif(trim(new.raw_user_meta_data->>'full_name'), ''),
                           nullif(trim(new.raw_user_meta_data->>'name'), ''), split_part(new.email, '@', 1)), 60))
  on conflict (id) do nothing;
  return new;
end $$;
