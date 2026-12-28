---
description: Add a database change as a new migration
argument-hint: <short name, e.g. v092_saved_searches>
---
Create a new migration for: $ARGUMENTS
1. Look at the newest file in `supabase/migrations/` and name the new one with a later timestamp: `YYYYMMDDHHMMSS_$ARGUMENTS.sql`.
2. Never edit an existing migration. Make the new one idempotent: `create table if not exists`, `alter table ... add column if not exists`,
   `create or replace function`, `drop trigger if exists` before `create trigger`, and grants inside `do $$ ... $$` blocks like the existing files.
3. Every new table gets RLS on and policies that follow the library membership rules already used (look at `can_write` / `can_read` helpers).
4. Add checks to `supabase/tests/rls_test.sql` with made-up users, then run `./scripts/test-db.sh` (it also runs the newest migration twice).
5. Use the database-reviewer agent to review it. Say whether it deletes or rewrites any data, because the live run will show a "destructive" warning for drops.
