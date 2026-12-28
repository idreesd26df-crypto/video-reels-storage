-- Video Library 0.9.2: covers that last, and who a creator is.
-- * accounts: bio, picture, category (what the platform calls the account), link and verified mark.
-- * storage bucket "covers": small copies (about 20 KB) of TikTok and Instagram covers and creator pictures, because
--   those sites' picture links stop working after a few days. Files are named <library>/<video>.jpg and
--   <library>/creator-<account>.jpg. The bucket is public to read (the pictures are of public videos, and the names are
--   random ids nobody can list); only a library's owner and editors can add or replace them.
-- Safe to run more than once. Row-level security on the tables is unchanged.

alter table accounts add column if not exists bio text;
alter table accounts add column if not exists avatar_url text;
alter table accounts add column if not exists category text;
alter table accounts add column if not exists bio_link text;
alter table accounts add column if not exists verified boolean;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'accounts_profile_check') then
    alter table accounts add constraint accounts_profile_check check (
      char_length(coalesce(bio, '')) <= 1000 and char_length(coalesce(category, '')) <= 80
      and (avatar_url is null or (avatar_url ~ '^https?://' and char_length(avatar_url) <= 2048))
      and (bio_link is null or (bio_link ~* '^https?://' and char_length(bio_link) <= 2048)));
  end if;
end $$;
comment on column accounts.category is 'The category the platform shows for the account (never a guess; the app shows a guessed niche as a guess)';

do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('covers', 'covers', true, 307200, array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do nothing;
    execute 'drop policy if exists p_covers_read on storage.objects';
    execute 'drop policy if exists p_covers_insert on storage.objects';
    execute 'drop policy if exists p_covers_update on storage.objects';
    execute 'drop policy if exists p_covers_delete on storage.objects';
    execute $p$create policy p_covers_read on storage.objects for select to authenticated using (
      bucket_id = 'covers' and public.can_read(public.try_uuid((storage.foldername(name))[1])))$p$;
    execute $p$create policy p_covers_insert on storage.objects for insert to authenticated with check (
      bucket_id = 'covers' and public.can_write(public.try_uuid((storage.foldername(name))[1])))$p$;
    execute $p$create policy p_covers_update on storage.objects for update to authenticated using (
      bucket_id = 'covers' and public.can_write(public.try_uuid((storage.foldername(name))[1]))) with check (
      bucket_id = 'covers' and public.can_write(public.try_uuid((storage.foldername(name))[1])))$p$;
    execute $p$create policy p_covers_delete on storage.objects for delete to authenticated using (
      bucket_id = 'covers' and public.can_write(public.try_uuid((storage.foldername(name))[1])))$p$;
  end if;
end $$;
