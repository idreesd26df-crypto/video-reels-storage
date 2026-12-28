# Shared competitor video library: architecture v1

Dec 24, 2026 · project owner

Built from the approved plan: Doc.

## Summary

Three parts and one database: a Chrome extension that reads and saves, a web app for browsing and planning, and Supabase holding all shared data behind row-level security, with a small daily job for tracking. AI runs in each member’s own browser, so no AI cost or key ever sits on the server. Every table is scoped to a library, and one set of rules decides who can read or change it.

| Quality target | Value |
| --- | --- |
| Save, click to confirmation | Under 2 seconds on a normal connection |
| A friend sees a new save | Under 5 seconds (Supabase Realtime) |
| Save while offline | Queued in the browser, sent when back online, never duplicated |
| Monthly cost | Zero at 2 to 10 members |
| Security | No secret keys in the extension or web app; database rules enforce roles even if the client is tampered with |
| Page change resilience | A broken reader blanks fields; it never blocks a save |

## At a glance

*Diagram: The browser holds no secrets; Supabase enforces roles (architecture · browser, Supabase, outside services)*

Each member's browser\
Supabase (free tier)\
live\
save\
reads\
Page readers · YouTube, Shorts, TikTok, Reels; page only\
Save popup and side panel · Tags, folders, live library view\
Background worker · Login, offline queue, alerts\
AI layer · Gemini Nano, own Gemini key, or Ollama\
Web app · Library, boards, products, pipeline\
Edge functions · enrich-video, track\
Realtime · Live library rows\
Database calls · save\_video, invites\
Postgres · All shared data · Row-level security · on every row\
Cloudflare cron · Daily call\
YouTube API · Stats, uploads\
TikTok oEmbed · Title, thumbnail\
Instagram API · Optional\
Telegram bot · Optional alerts

Everything a member does goes through Supabase under their own login; only Supabase’s edge functions hold keys for YouTube, Instagram and Telegram.

## Components and boundaries

Each part has one job and a fixed list of what it may touch; the extension and web app hold only the public Supabase key and the member’s login, so a copied extension can’t read anyone else’s library.

| Component | Runs in | Job | May touch | Never touches |
| --- | --- | --- | --- | --- |
| Page readers (`youtube`, `tiktok`, `instagram`) | Content scripts on those 4 sites only | Turn the open page into one `SavePayload` | The current page’s markup and metadata | Network, storage, other tabs |
| Save button and side panel | Content script and extension side panel | Show save, tags, folder, library; show live library | Background worker via messages | Supabase directly |
| Background worker | Extension service worker | Login session, offline queue, calls to Supabase, alerts badge and notifications | Supabase (public key plus member login), Dexie queue | Page markup |
| AI layer | Extension or web app, in the member’s browser | Transcript to breakdown and tag suggestions | Gemini Nano, the member’s own Gemini key, or local Ollama | Server secrets |
| Web app | Browser, hosted on Cloudflare Pages | Library grid, filters, boards, comments, products, pipeline, calendar, settings | Supabase (public key plus member login) | Secrets |
| Postgres with row-level security | Supabase | Store everything; enforce roles on every row | Itself | Outside network |
| Database functions (`save_video`, `accept_invite`, `outlier_ratio`) | Supabase Postgres | Multi-row writes in one step, invite checks, outlier maths | Tables, under the caller’s rights unless stated | Outside network |
| Edge function `enrich-video` | Supabase Edge Functions | Fill YouTube stats from the Data API and TikTok data from oEmbed after a save | YouTube API key, Postgres (checks the caller is a member first) | Member AI keys |
| Edge function `track-accounts` | Supabase Edge Functions | Daily refresh of tracked accounts, outlier alerts, Telegram messages | YouTube API key, Meta token, Telegram bot token, Postgres | Member AI keys |
| Cron worker | Cloudflare Workers | Call `track-accounts` once a day with a shared secret | That one URL | Everything else |

Extension permissions: `storage`, `sidePanel`, `contextMenus`, `notifications`, `alarms`, plus host access to the four video sites and the Supabase project address only. `tabCapture` is added only if a member turns on local Whisper transcripts.

## Data flows

A save writes once to the database and lets the server fill in the rest; tracking runs once a day on the server; AI runs only when a member asks, in their own browser.

### Save a video

1. Member presses save (button, right-click, or keyboard shortcut).
2. The page reader builds a `SavePayload` from, in order: the page’s structured data and link-preview tags, the platform’s own embedded page data, then visible numbers. Unread fields stay empty with `read: false`.
3. The popup adds library, folder, tags and notes.
4. The background worker gives the save a client ID and writes it to the Dexie queue, then shows “Saved”.
5. When online, the worker calls `save_video`, which inserts or updates the video by library and platform ID, adds a stats row and tags in one transaction.
6. The worker calls `enrich-video`; for YouTube it fills title, channel, publish date and stats from the Data API, for TikTok it adds oEmbed title and thumbnail.
7. Realtime pushes the new rows to every member viewing that library.

### Daily tracking

1. Cloudflare cron calls `track-accounts` with its secret.
2. For each tracked YouTube account: read the uploads list, then stats for new and recent posts, separately for Shorts and long videos, up to that account’s post limit.
3. For tracked Instagram professional accounts, when a member has linked a Meta token: read recent posts through Business Discovery.
4. TikTok and personal Instagram accounts get no server call; their snapshots come from members’ visits (the profile reader writes `account_snapshots` and `video_stats` with `source = page`).
5. `outlier_ratio` compares each post with the median of that account’s last 20 posts of the same format; posts at or over the library’s threshold create an `alerts` row once.
6. New alerts go to members’ Telegram chats if linked; the extension shows a badge and notification on its next check.

### AI breakdown

1. Member opens a saved video and presses Break down (or turns on auto-breakdown for new saves).
2. Transcript source, in order: transcript already stored; YouTube caption track from the page; captions shown on TikTok or Reels; local Whisper on tab audio if the member enabled it; otherwise caption text only, marked as such.
3. Provider, in order of the member’s setting: Gemini Nano, the member’s Gemini key, Ollama. If one fails or is missing, the next is tried; if none works, the button says why.
4. The prompt gives the transcript, caption and the library’s existing hook and format tags, and asks for JSON matching the `Breakdown` schema. Invalid JSON is retried once, then shown as “couldn’t read the answer”.
5. The result is saved to `breakdowns`; suggested tags are shown for the member to accept and are stored with `added_by = ai`.

## Database schema and row-level security

Every content table carries `library_id`, so one rule shape covers all of them: members read, owners and editors write, viewers can comment, and only owners manage members and invites. I ran this schema on a local Postgres 16 with a stand-in for Supabase’s login schema and made-up users; all role checks below passed.

| Test (made-up users) | Result |
| --- | --- |
| Editor joins by invite and saves a TikTok video with stats and a tag | Saved |
| Same video saved again from another device | Still one video, second stats row added |
| Viewer reads the library and comments | Allowed |
| Viewer tries to save a video | Refused by the database |
| Viewer tries to make themselves owner | Refused, role unchanged |
| Editor tries to remove the viewer | Refused |
| Outsider lists videos or libraries | Sees none |
| Outsider reuses a spent invite | Refused |
| Outlier ratio: post at 5,000 views against 6 posts at 1,000 | 5.00 |

Not yet tested: against a real Supabase project, and Realtime delivery under these rules. On Supabase a `profiles` row is created by a trigger when someone signs up; that trigger is added in the first migration.

```sql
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
  url text not null,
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
  unique (library_id, client_id)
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
  url text,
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
declare vid uuid; lib uuid := (p->>'library_id')::uuid; t jsonb; tid uuid;
begin
  insert into videos (library_id, folder_id, platform, platform_id, format, url, title, caption, notes,
                      published_at, thumbnail_url, saved_by, client_id)
  values (lib, nullif(p->>'folder_id','')::uuid, (p->>'platform')::platform, p->>'platform_id',
          (p->>'format')::video_format, p->>'url', p->>'title', p->>'caption', p->>'notes',
          nullif(p->>'published_at','')::timestamptz, p->>'thumbnail_url', auth.uid(), (p->>'client_id')::uuid)
  on conflict (library_id, platform, platform_id) do update
    set caption = coalesce(excluded.caption, videos.caption),
        title = coalesce(excluded.title, videos.title),
        thumbnail_url = coalesce(excluded.thumbnail_url, videos.thumbnail_url),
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
```

The same file, the stand-in and the test script are in the channel’s files under `video-library/architecture/`.

## Contracts

The extension and web app share one set of types from `packages/core`, checked at runtime with Zod, and talk to the server through three database functions and two edge functions.

| Call | Who calls | Input | Output | Rights |
| --- | --- | --- | --- | --- |
| `save_video` (database function) | Extension worker | `SavePayload` as JSON | Video ID | Caller’s own; viewers refused |
| `accept_invite` (database function) | Web app invite page | Invite code | Library ID | Checks code, then adds member |
| `mark_alert_read` (database function) | Extension, web app | Alert ID | Nothing | Any member, own read mark only |
| `POST /functions/v1/enrich-video` | Extension worker after a save | `{ videoId }` with member login | `{ filled: string[] }` | Verifies login and membership, then uses server API keys |
| `POST /functions/v1/track-accounts` | Cloudflare cron | Header with shared secret | `{ accounts, newAlerts }` | Secret only; runs with server rights |
| Table reads and simple edits | Web app, extension | Supabase client queries | Rows | Row-level security |

```ts
// packages/core/src/types.ts
export type Platform = 'youtube' | 'tiktok' | 'instagram';

export interface ReadField<T> { value: T | null; read: boolean }

export interface SavePayload {
  client_id: string;            // UUID made in the browser; makes retries safe
  library_id: string;
  folder_id?: string;
  platform: Platform;
  platform_id: string;          // video ID from the URL or page data
  format: 'long' | 'short';
  url: string;
  title?: string;
  caption?: string;
  notes?: string;
  published_at?: string;        // ISO date
  thumbnail_url?: string;
  author_handle?: string;
  stats?: { views?: number; likes?: number; comments?: number; shares?: number };
  tags?: { kind: 'hook' | 'format' | 'product' | 'custom'; name: string }[];
  unread_fields?: string[];     // fields the reader couldn't read
}

export interface PageReader {
  matches(url: URL): boolean;
  read(doc: Document, url: URL): Partial<SavePayload>;   // never throws
}

export interface Breakdown {
  hook: string;
  structure: string[];          // beats in order
  cta: string;
  why_it_worked: string;
  suggested_tags: { kind: 'hook' | 'format'; name: string }[];
}

export interface AiProvider {
  id: 'nano' | 'gemini' | 'ollama';
  available(): Promise<boolean>;
  complete(prompt: string, schema: object): Promise<string>;  // JSON text
}
```

## Sync, offline and conflicts

The database is the single source of truth; browsers keep a cache and a send queue, and each kind of data has one simple rule for when two members change it at once.

- **Live updates:** each open library subscribes to one Realtime channel filtered by `library_id` for videos, video\_tags, comments, pipeline\_items and alerts. Realtime applies row-level security, so members only receive rows they may read. On reconnect, the client refetches anything changed since its last `updated_at`.
- **Offline saves:** saves go to a Dexie queue with their `client_id` and are sent in order when online. A retry of the same save can’t create a duplicate, because the database is unique on library plus platform ID (and on `client_id`).
- **Cache:** TanStack Query in the web app and side panel; Dexie keeps the last library view so the side panel opens instantly.

| Data | Two members change it together | Rule |
| --- | --- | --- |
| Same video saved twice | Both saves arrive | One video row; each save adds a stats row; empty fields never overwrite filled ones |
| Tags on a video | Both add tags | Kept together; a removal only removes that one tag |
| AI tags | AI rerun after a member edited tags | Only `added_by = ai` tags are replaced |
| Notes, title, folder | Both edit | Last save wins; `updated_at` shown so a member can see who changed it |
| Pipeline card stage or due date | Both move the card | Update only if `version` still matches; otherwise the second member sees the newer card and is asked to retry |
| Comments | Both comment | Both kept; comments are only added, edited or deleted by their author |
| Breakdown | Two members run AI | Latest one kept, with provider and author |

## Mobile (Phase 7)

Every phone path ends in one new server function, `quick-save`, which checks a personal save key and saves the link to the Inbox. The phone app is the existing web app made installable. Planned, not built.

| Part | Kind | What it does |
| --- | --- | --- |
| Phone web app | `apps/web` + manifest + service worker | Installable; Android Share target (reads the text, title and url fields); Paste link button; IndexedDB queue for offline saves; Inbox, swipe and study screens |
| `quick-save` | Edge Function | Takes `x-save-key` + a link; allows youtube.com, youtu.be, tiktok.com, vm.tiktok.com and instagram.com only; opens short links (redirects followed only within those sites); strips tracking parts; saves as the key’s owner to their default library’s Inbox; 60 saves an hour per key; then runs `enrich-video` |
| Apple Shortcuts | Files you install from a link | Save from Share, and Save copied link (for Back Tap or the Action button): POST to `quick-save`, show “Saved” |
| `telegram-webhook` | Edge Function | Checks Telegram’s secret header; `/link CODE` ties a chat to a person; a message with a link goes to `quick-save`; replies with tag buttons whose presses add tags |
| Importer | Web app screen | Reads a TikTok or Instagram data download in the browser (the file never leaves the phone or computer), finds video links, sends them in batches of 50, skips ones already saved |
| Playlist import | Part of `track-accounts` | Reads each library’s chosen YouTube playlist daily and saves new items to the Inbox |
| Push | `track-accounts` + VAPID keys as secrets | Sends a Web Push for new outliers and, if chosen, friends’ saves |
| Voice notes | Storage bucket `voice-notes` | Recordings readable only by library members |
| Helper app (7e) | Optional Kotlin app | A Quick Settings tile that opens a small screen, reads the copied link, calls `quick-save` |

New tables and columns:

- `save_keys` (user, label, key hash, last used, cancelled at): the key is shown once, stored as a hash, can only save, and can be cancelled in Settings.
- `telegram_links` (user, chat id, one-time link code with a 10-minute expiry).
- `push_subscriptions` (user, endpoint, keys), removed when the push service says the phone is gone.
- `voice_notes` (video, path, length, text).
- `videos.saved_via` (extension, web, share, shortcut, telegram, import, tracked) and `videos.in_inbox`; `libraries.youtube_import_playlist_id`; `profiles.default_library_id`.
- An `activity` view over saves, tags and comments for the friend feed, under the same library rules.

Save from a phone:

1. The link reaches `quick-save` from Share, a Shortcut, the Paste button or Telegram.
2. The function checks the key, the site and the owner’s role (editor or owner) in the library.
3. It opens short links, removes tracking parts and looks for the same video already in the library.
4. If new, it saves the link to the Inbox through `save_video` with `saved_via` set; if not, it answers with who saved it and when.
5. `enrich-video` fills YouTube details from the API and TikTok’s title and creator from oEmbed; AI tag suggestions follow when a key is set.
6. Realtime shows the save to friends; the phone shows “Saved to Inbox”.

## Repo structure

One pnpm workspace; the page readers, types and AI layer live in `packages/core` so the extension and web app share them and they can be tested without a browser.

```
video-library/
  apps/
    extension/                 WXT, Manifest V3
      entrypoints/
        youtube.content.ts     save button + reader on YouTube and Shorts
        tiktok.content.ts
        instagram.content.ts
        profile.content.ts     snapshots on tracked profiles
        background.ts          login, Dexie queue, Supabase calls, alerts
        popup/                 save form and tag picker (from Linkwarden extension, MIT)
        sidepanel/             live library view
      wxt.config.ts
    web/                       Vite + React + shadcn/ui
      src/routes/              library, video, boards, products, pipeline, calendar, invite, settings
      src/components/
  packages/
    core/
      src/types.ts
      src/readers/             youtube.ts, tiktok.ts, instagram.ts + fixtures/
      src/ai/                  providers/nano.ts, gemini.ts, ollama.ts; breakdown.ts; prompts.ts
      src/transcripts/
      src/metrics.ts           views per hour, outlier ratio (mirrors the SQL)
    ui/                        shared shadcn components
  supabase/
    migrations/001_core.sql
    functions/enrich-video/index.ts
    functions/track-accounts/index.ts
    tests/rls.sql              role tests (made-up users)
  workers/cron/src/index.ts    Cloudflare daily trigger
  THIRD_PARTY_NOTICES.md       MIT notice for reused Linkwarden extension code
```

## Decisions and trade-offs

Eight decisions shape the build; each lists what we gave up so it can be revisited.

| # | Decision | Chosen | Alternatives | Why | Cost of the choice |
| --- | --- | --- | --- | --- | --- |
| 1 | Backend | Supabase free tier | PocketBase self-hosted; Firebase | Login, live sync and role rules in one free service, Postgres underneath | Pauses after 1 idle week; 500 MB limit; no automatic backups on free (to confirm) |
| 2 | Where AI runs | In each member’s browser | Server function with one shared key | No server key, no AI bill, each member picks their model | Quality depends on the member’s laptop or key |
| 3 | Extension framework | WXT | Plasmo (no commits since May 2025); plain Manifest V3 | Active, TypeScript, hot reload, cross-browser | One more tool to learn |
| 4 | TikTok and Instagram data | Read the open page on a member’s click or visit | Background crawling; paid third-party APIs | Free, low risk to members’ accounts | No numbers for posts nobody opened; tracking there is patchy |
| 5 | Folders | A `folders` table inside a library | Nested libraries (the plan’s first idea) | Membership stays on the library, so folders need no extra rules | Folders can’t be shared on their own |
| 6 | Roles | Fixed owner, editor, viewer | Per-member create, edit, delete rights (Linkwarden) | Simple rules, easy to test | Less fine control |
| 7 | Daily trigger | Cloudflare Workers cron | Supabase scheduled jobs | Outside call also keeps the free project awake | A second free account to manage |
| 8 | Sharing the extension with friends | Zip loaded as an unpacked extension | Chrome Web Store listing | Free and private | Each friend turns on developer mode and updates by hand; the Store asks for a one-time developer fee (to confirm) |

## Operations, limits and open questions

Running it takes one Supabase project, one Cloudflare account and a zip file for friends; at 10 members every free limit has wide room.

- **Deploy:** database changes through Supabase CLI migrations; edge functions with `supabase functions deploy`; web app to Cloudflare Pages from a build; extension as a zip.
- **Secrets:** YouTube key, Meta token, Telegram bot token and the cron secret live in Supabase function secrets. Member Gemini keys stay in that member’s browser storage.
- **Backups:** an Export button in settings downloads the library as JSON and CSV; a monthly export is a good habit until backups are confirmed on the free plan.
- **Errors:** readers report “not read” fields with the save, so broken readers show up in the library; edge function logs in Supabase.
- **Rollback:** each migration has a matching down script; the extension zip keeps the last version.

| Limit | Free allowance | Expected use at 10 members |
| --- | --- | --- |
| Database | 500 MB | Text rows only, well under 50 MB for thousands of saves |
| Realtime | 200 connections, 2 million messages a month | Under 20 connections |
| Edge Functions | 500,000 calls a month | A few thousand |
| YouTube Data API | 10,000 units a day | About 3 units per tracked channel a day |

Open questions for approval:

- Fine to require each friend to load the extension in developer mode, instead of a Web Store listing?
- Should viewers be allowed to comment (as designed), or read only?
- Default outlier alert at 3x the account’s median: right level?
