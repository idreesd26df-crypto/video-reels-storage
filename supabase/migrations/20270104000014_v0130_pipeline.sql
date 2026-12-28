-- Video Library 0.13.0: a pipeline for bulk content, AI ads, AI films and shop videos.
-- * kind: what sort of video an idea is (its production steps depend on it).
-- * series: the series, campaign or product test it belongs to.
-- * work: the steps ticked off, the look and shot list with prompts, and how it did once posted.
-- * channels: the members' own channels and accounts, that ideas are posted on (the competitors stay in accounts).
-- Safe to run more than once. Ideas keep their row-level security; channels get the same: members read, editors change.

alter table pipeline_items add column if not exists kind text not null default 'content';
alter table pipeline_items add column if not exists series text;
alter table pipeline_items add column if not exists work jsonb not null default '{}';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'pipeline_items_work_check') then
    alter table pipeline_items add constraint pipeline_items_work_check check (
      kind in ('content', 'ad', 'film', 'shop') and char_length(coalesce(series, '')) <= 120
      and jsonb_typeof(work) = 'object' and length(work::text) <= 80000);
  end if;
end $$;
create index if not exists pipeline_items_series on pipeline_items (library_id, series) where series is not null;

create table if not exists channels (
  id uuid primary key default gen_random_uuid(),
  library_id uuid not null references libraries on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  platform text not null check (platform in ('tiktok', 'reels', 'shorts', 'youtube')),
  url text check (url ~* '^https?://' and char_length(url) <= 500),
  niche text check (char_length(niche) <= 200),
  per_week int not null default 7 check (per_week between 0 and 500),
  created_at timestamptz not null default now()
);
create index if not exists channels_library on channels (library_id, name);
alter table channels enable row level security;
drop policy if exists p_channels_read on channels;
create policy p_channels_read on channels for select using (can_read(library_id));
drop policy if exists p_channels_insert on channels;
create policy p_channels_insert on channels for insert with check (can_write(library_id));
drop policy if exists p_channels_update on channels;
create policy p_channels_update on channels for update using (can_write(library_id)) with check (can_write(library_id));
drop policy if exists p_channels_delete on channels;
create policy p_channels_delete on channels for delete using (can_write(library_id));
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then grant select, insert, update, delete on channels to authenticated; end if;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on channels from anon; end if;
end $$;
