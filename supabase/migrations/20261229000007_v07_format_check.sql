-- v0.7: tell YouTube Shorts apart by the player's shape, not by length.
-- Safe to run more than once. Changes no existing rows: older saves labelled Short by length alone are rechecked
-- against YouTube's answer by the daily run (50 a day) or by Refresh details, and only those YouTube says are wider
-- than tall become long videos again.

alter table videos add column if not exists format_checked_at timestamptz;
comment on column videos.format_checked_at is 'When the Short/long label was last checked against YouTube''s player shape (null: never)';

-- The daily recheck reads unchecked YouTube Shorts, newest first
create index if not exists videos_format_recheck on videos (created_at desc)
  where platform = 'youtube' and format = 'short' and format_checked_at is null;

-- The extension's toolbar count of videos waiting in the Inbox
create index if not exists videos_inbox_open on videos (library_id)
  where in_inbox and archived_at is null;
