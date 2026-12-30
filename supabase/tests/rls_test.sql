-- Role tests with made-up users. Each check raises an error if the rule doesn't hold.
\set ON_ERROR_STOP 1
grant usage on schema public to authenticated;
grant all on all tables in schema public to authenticated;
grant usage on all sequences in schema public to authenticated;
-- Read before the next line opens every function to the made-up members
create temp table closed190 as select not has_function_privilege('authenticated', 'track_account_core(uuid, jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'save_link_core(uuid, jsonb)', 'execute') as ok;
grant execute on all functions in schema public to authenticated;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a','owner@example.com'),
  ('00000000-0000-0000-0000-00000000000b','editor@example.com'),
  ('00000000-0000-0000-0000-00000000000c','viewer@example.com'),
  ('00000000-0000-0000-0000-00000000000d','outsider@example.com');

create function pg_temp.check(ok boolean, what text) returns void language plpgsql as $$
begin
  if not ok then raise exception 'FAIL: %', what; end if;
  raise notice 'PASS: %', what;
end $$;
create function pg_temp.refused(stmt text, what text) returns void language plpgsql as $$
begin
  begin execute stmt; exception when others then raise notice 'PASS: % (refused: %)', what, sqlerrm; return; end;
  raise exception 'FAIL: % was allowed', what;
end $$;
grant execute on function pg_temp.check(boolean, text), pg_temp.refused(text, text) to authenticated;

select pg_temp.check((select count(*) from profiles) = 4, 'sign-up trigger makes a profile for each user');

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into libraries (id, name, owner_id) values ('11111111-1111-1111-1111-111111111111', 'Test library', '00000000-0000-0000-0000-00000000000a');
select pg_temp.check((select role from library_members where user_id = auth.uid()) = 'owner', 'creator becomes owner');
insert into invites (code, library_id, role, created_by) values
  ('edit1', '11111111-1111-1111-1111-111111111111', 'editor', '00000000-0000-0000-0000-00000000000a'),
  ('view1', '11111111-1111-1111-1111-111111111111', 'viewer', '00000000-0000-0000-0000-00000000000a');
select pg_temp.refused($$insert into invites (code, library_id, role, created_by) values ('own1','11111111-1111-1111-1111-111111111111','owner','00000000-0000-0000-0000-00000000000a')$$, 'invite that grants owner');

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select pg_temp.check(accept_invite('edit1') = '11111111-1111-1111-1111-111111111111', 'editor joins by invite');
select save_video('{"library_id":"11111111-1111-1111-1111-111111111111","platform":"tiktok","platform_id":"v1","format":"short","url":"https://example.com/v1","caption":"test","client_id":"22222222-2222-2222-2222-222222222222","stats":{"views":1000},"tags":[{"kind":"hook","name":"question"}]}');
select save_video('{"library_id":"11111111-1111-1111-1111-111111111111","platform":"tiktok","platform_id":"v1","format":"short","url":"https://example.com/v1","client_id":"33333333-3333-3333-3333-333333333333","stats":{"views":1500}}');
select pg_temp.check((select count(*) from videos) = 1, 'saving the same video twice keeps one row');
select pg_temp.check((select count(*) from video_stats) = 2, 'each save adds a stats row');
select pg_temp.check((select caption from videos) = 'test', 'an empty field does not overwrite a filled one');
select pg_temp.check((select count(*) from video_tags) = 1, 'tags saved with the video');
select save_video('{"library_id":"11111111-1111-1111-1111-111111111111","platform":"tiktok","platform_id":"v9","format":"short","url":"https://example.com/v9","author_handle":"@madeup","client_id":"66666666-6666-6666-6666-666666666666"}');
select pg_temp.check((select a.url from videos v join accounts a on a.id = v.account_id where v.platform_id = 'v9') = 'https://www.tiktok.com/@madeup', 'TikTok save links the creator account');
delete from videos where platform_id = 'v9';
select pg_temp.refused($$select save_video('{"library_id":"11111111-1111-1111-1111-111111111111","platform":"tiktok","platform_id":"bad","format":"short","url":"javascript:alert(1)","client_id":"77777777-7777-7777-7777-777777777777"}')$$, 'saving a javascript: link');
select pg_temp.refused($$insert into invites (code, library_id, role, created_by) values ('e2','11111111-1111-1111-1111-111111111111','viewer','00000000-0000-0000-0000-00000000000b')$$, 'editor creating an invite');

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select pg_temp.check(accept_invite('view1') is not null, 'viewer joins by invite');
select pg_temp.check((select count(*) from videos) = 1, 'viewer can read videos');
select pg_temp.refused($$select save_video('{"library_id":"11111111-1111-1111-1111-111111111111","platform":"youtube","platform_id":"y1","format":"long","url":"https://example.com/y1","client_id":"44444444-4444-4444-4444-444444444444"}')$$, 'viewer saving a video');
insert into comments (library_id, video_id, user_id, body) select library_id, id, auth.uid(), 'nice hook' from videos limit 1;
select pg_temp.check((select count(*) from comments) = 1, 'viewer can comment');
update library_members set role = 'owner' where user_id = auth.uid();
select pg_temp.check((select role from library_members where user_id = auth.uid()) = 'viewer', 'viewer cannot promote themselves');
update videos set notes = 'changed';
select pg_temp.check((select notes from videos) is null, 'viewer cannot edit a video');

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
delete from library_members where user_id = '00000000-0000-0000-0000-00000000000c';
select pg_temp.check((select count(*) from library_members) = 3, 'editor cannot remove a member');
select pg_temp.refused($$insert into comments (library_id, video_id, user_id, body) select library_id, id, '00000000-0000-0000-0000-00000000000c', 'fake' from videos limit 1$$, 'commenting as someone else');

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select pg_temp.check((select count(*) from videos) = 0, 'outsider sees no videos');
select pg_temp.check((select count(*) from libraries) = 0, 'outsider sees no libraries');
select pg_temp.check((select count(*) from profiles) = 1, 'outsider sees only their own profile');
select pg_temp.refused($$select accept_invite('edit1')$$, 'reusing a spent invite');
select pg_temp.refused($$select save_video('{"library_id":"11111111-1111-1111-1111-111111111111","platform":"youtube","platform_id":"y2","format":"long","url":"https://example.com/y2","client_id":"55555555-5555-5555-5555-555555555555"}')$$, 'outsider saving into the library');

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into accounts (id, library_id, platform, handle, url) values ('55555555-5555-5555-5555-555555555555','11111111-1111-1111-1111-111111111111','tiktok','test','https://example.com/@test');
do $$ declare i int; vid uuid; begin
  for i in 1..6 loop
    vid := save_video(jsonb_build_object('library_id','11111111-1111-1111-1111-111111111111','platform','tiktok','platform_id','p'||i,'format','short','url','https://example.com/p'||i,'author_handle','test','published_at',(now() - (i||' days')::interval)::text,'client_id',gen_random_uuid(),'stats',jsonb_build_object('views',1000)));
  end loop;
end $$;
-- 0.9.1: a later save (its own request, as in the app) is compared with the creator's earlier readings
do $$ declare vid uuid; begin
  vid := save_video(jsonb_build_object('library_id','11111111-1111-1111-1111-111111111111','platform','tiktok','platform_id','big','format','short','url','https://example.com/big','author_handle','test','published_at',now()::text,'client_id',gen_random_uuid(),'stats',jsonb_build_object('views',5000)));
end $$;
select pg_temp.check((select outlier_ratio(id) from videos where platform_id = 'big') = 5, 'outlier ratio is 5 for 5,000 views against 1,000');
select pg_temp.check((select count(*) from alerts a join videos v on v.id = a.video_id where v.platform_id = 'big') = 1, 'outlier post creates one alert');

-- Phase 2: members
select pg_temp.check((select count(*) from library_people('11111111-1111-1111-1111-111111111111')) = 3, 'owner sees the member list with names');
update library_members set role = 'editor' where user_id = '00000000-0000-0000-0000-00000000000c';
select pg_temp.check((select role from library_members where user_id = '00000000-0000-0000-0000-00000000000c') = 'editor', 'owner can change a member''s role');
update library_members set role = 'viewer' where user_id = '00000000-0000-0000-0000-00000000000c';
select pg_temp.refused($$update library_members set role = 'owner' where user_id = '00000000-0000-0000-0000-00000000000b'$$, 'making a second owner');
select pg_temp.refused($$update library_members set role = 'editor' where user_id = '00000000-0000-0000-0000-00000000000a'$$, 'demoting the owner');
select pg_temp.refused($$select leave_library('11111111-1111-1111-1111-111111111111')$$, 'owner leaving their own library');

-- Phase 4: tracked profile snapshot
update accounts set tracked = true where id = '55555555-5555-5555-5555-555555555555';
select pg_temp.check(record_profile_snapshot('{"library_id":"11111111-1111-1111-1111-111111111111","platform":"tiktok","handle":"@test","followers":12000,"items":[{"platform_id":"p1","url":"https://www.tiktok.com/@test/video/p1","views":1100},{"platform_id":"new1","url":"https://www.tiktok.com/@test/video/new1","views":9000}]}') = 2, 'profile snapshot stores visible posts');
select pg_temp.check((select source from videos where platform_id = 'new1') = 'tracked', 'unsaved posts are marked as tracked');
select pg_temp.check((select count(*) from alerts a join videos v on v.id = a.video_id where v.platform_id = 'new1') = 1, 'a tracked post far above usual views raises an alert');
select pg_temp.check(record_profile_snapshot('{"library_id":"11111111-1111-1111-1111-111111111111","platform":"tiktok","handle":"someone-untracked","items":[{"platform_id":"x","url":"https://www.tiktok.com/@x/video/x","views":1}]}') = 0, 'untracked accounts are ignored');

-- Phase 5: pipeline with version check
insert into pipeline_items (id, library_id, title) values ('88888888-8888-8888-8888-888888888888', '11111111-1111-1111-1111-111111111111', 'Script the gadget video');
select pg_temp.check(move_pipeline_item('88888888-8888-8888-8888-888888888888', 'scripted', null, 1) = 2, 'moving a pipeline card bumps its version');
select pg_temp.refused($$select move_pipeline_item('88888888-8888-8888-8888-888888888888', 'made', null, 1)$$, 'moving a card someone else already moved');
insert into products (library_id, name, price, currency, commission_pct) values ('11111111-1111-1111-1111-111111111111', 'Made-up gadget', 19.99, 'AUD', 12);
select pg_temp.check((select count(*) from products) = 1, 'owner adds a TikTok Shop product');

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select pg_temp.refused($$insert into products (library_id, name) values ('11111111-1111-1111-1111-111111111111', 'x')$$, 'viewer adding a product');
select pg_temp.refused($$select move_pipeline_item('88888888-8888-8888-8888-888888888888', 'made', null, 2)$$, 'viewer moving a pipeline card');
select leave_library('11111111-1111-1111-1111-111111111111');
select pg_temp.check((select count(*) from videos) = 0, 'after leaving, the viewer sees nothing');

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select pg_temp.check((select count(*) from library_people('11111111-1111-1111-1111-111111111111')) = 0, 'outsider cannot list members');

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
delete from libraries where id = '11111111-1111-1111-1111-111111111111';
select pg_temp.check((select count(*) from libraries) = 0, 'owner can delete the whole library');

-- v0.3: YouTube @name accounts become the real channel, merging with one the library already has
insert into libraries (id, name, owner_id) values ('11111111-1111-1111-1111-111111111112', 'V03 library', '00000000-0000-0000-0000-00000000000a');
insert into accounts (id, library_id, platform, handle, platform_account_id, url) values ('aaaaaaaa-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111112', 'youtube',
  'UCv03chan000000000000001', 'UCv03chan000000000000001', 'https://www.youtube.com/channel/UCv03chan000000000000001');
insert into videos (library_id, account_id, platform, platform_id, format, url, saved_by, client_id) values ('11111111-1111-1111-1111-111111111112', 'aaaaaaaa-0000-0000-0000-000000000001',
  'youtube', 'v03vid00001', 'long', 'https://www.youtube.com/watch?v=v03vid00001', auth.uid(), gen_random_uuid());
insert into accounts (id, library_id, platform, handle, url, tracked) values ('aaaaaaaa-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111112', 'youtube',
  '@madeupv03', 'https://www.youtube.com/@madeupv03', true);
select pg_temp.check(resolve_youtube_account('aaaaaaaa-0000-0000-0000-000000000002', 'UCv03chan000000000000001', 'Made Up V03') = 'aaaaaaaa-0000-0000-0000-000000000001', 'v0.3: @name account merges into the channel already in the library');
select pg_temp.check((select tracked and display_name = 'Made Up V03' and url = 'https://www.youtube.com/@madeupv03' from accounts where id = 'aaaaaaaa-0000-0000-0000-000000000001'), 'v0.3: merged channel keeps tracking, its name and the @ link');
select pg_temp.check((select count(*) from accounts where library_id = '11111111-1111-1111-1111-111111111112') = 1, 'v0.3: the @name row is gone after merging');
insert into accounts (id, library_id, platform, handle, url, tracked) values ('aaaaaaaa-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111112', 'youtube',
  '@freshv03', 'https://www.youtube.com/@freshv03', true);
select pg_temp.check(resolve_youtube_account('aaaaaaaa-0000-0000-0000-000000000003', 'UCv03chan000000000000002', null) = 'aaaaaaaa-0000-0000-0000-000000000003', 'v0.3: a new @name account keeps its row');
select pg_temp.check((select handle = 'UCv03chan000000000000002' and platform_account_id = handle from accounts where id = 'aaaaaaaa-0000-0000-0000-000000000003'), 'v0.3: it takes the channel ID');
select pg_temp.refused($$select resolve_youtube_account('aaaaaaaa-0000-0000-0000-000000000003', 'not-a-channel', null)$$, 'v0.3: resolving to something that is not a channel ID');
update accounts set last_checked_at = now(), last_error = 'Instagram token expired' where id = 'aaaaaaaa-0000-0000-0000-000000000003';
select pg_temp.check((select last_error from accounts where id = 'aaaaaaaa-0000-0000-0000-000000000003') = 'Instagram token expired', 'v0.3: tracking status is stored on the account');

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select pg_temp.refused($$select resolve_youtube_account('aaaaaaaa-0000-0000-0000-000000000003', 'UCv03chan000000000000003', 'x')$$, 'v0.3: an outsider resolving an account');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
delete from libraries where id = '11111111-1111-1111-1111-111111111112';
reset role;

-- v0.3: Google sign-in gives full_name, which becomes the display name
insert into auth.users (id, email, raw_user_meta_data) values ('00000000-0000-0000-0000-0000000000f7', 'google.madeup@example.com', '{"full_name":"Made Up Google"}');
select pg_temp.check((select display_name from profiles where id = '00000000-0000-0000-0000-0000000000f7') = 'Made Up Google', 'v0.3: Google sign-in uses the Google name');

-- v0.4: saving links from phones, save keys, Telegram linking, voice notes, activity, push
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into libraries (id, name, owner_id) values ('11111111-1111-1111-1111-111111111114', 'V04 library', '00000000-0000-0000-0000-00000000000a');
insert into invites (code, library_id, role, created_by) values
  ('edit4', '11111111-1111-1111-1111-111111111114', 'editor', '00000000-0000-0000-0000-00000000000a'),
  ('view4', '11111111-1111-1111-1111-111111111114', 'viewer', '00000000-0000-0000-0000-00000000000a');
insert into tags (id, library_id, kind, name) values ('bbbbbbbb-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111114', 'format', 'green screen');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select accept_invite('edit4');
select pg_temp.check((save_link('{"platform":"tiktok","platform_id":"7400000000000000001","format":"short","url":"https://www.tiktok.com/@madeup/video/7400000000000000001","saved_via":"share","tags":[{"kind":"hook","name":"POV"}],"notes":"made-up note"}')->>'status') = 'saved', 'v0.4: an editor saves a link to their only library');
select pg_temp.check((select in_inbox and saved_via = 'share' and saved_by = auth.uid() and notes = 'made-up note' from videos where platform_id = '7400000000000000001'), 'v0.4: the phone save lands in the Inbox, marked as shared');
select pg_temp.check((select count(*) from video_tags vt join videos v on v.id = vt.video_id where v.platform_id = '7400000000000000001' and vt.tagged_by = auth.uid()) = 1, 'v0.4: the tag records who added it');
select pg_temp.check((save_link('{"platform":"tiktok","platform_id":"7400000000000000001","url":"https://www.tiktok.com/@madeup/video/7400000000000000001"}')->>'status') = 'exists', 'v0.4: saving the same video again says it is already there');
select pg_temp.check((save_link('{"platform":"tiktok","platform_id":"7400000000000000002","url":"https://www.tiktok.com/@madeup/video/7400000000000000002","client_id":"44444444-4444-4444-4444-444444444444"}')->>'status') = 'saved', 'v0.4: an offline save');
select pg_temp.check((save_link('{"platform":"tiktok","platform_id":"7400000000000000002","url":"https://www.tiktok.com/@madeup/video/7400000000000000002","client_id":"44444444-4444-4444-4444-444444444444"}')->>'status') = 'saved', 'v0.4/v0.8.4: the same offline save sent twice answers saved both times');
select pg_temp.check((select count(*) from videos where platform_id = '7400000000000000002') = 1, 'v0.4: the same offline save sent twice is kept once');
select pg_temp.refused($$select save_link('{"platform":"tiktok","platform_id":"bad id!","url":"https://www.tiktok.com/x"}')$$, 'v0.4: a link with a bad video ID');
select pg_temp.refused($$select save_link('{"platform":"tiktok","platform_id":"7400000000000000003","url":"javascript:alert(1)"}')$$, 'v0.4: a link that is not https');
select pg_temp.check(tag_video_for(auth.uid(), (select id from videos where platform_id = '7400000000000000001'), 'bbbbbbbb-0000-0000-0000-000000000004') = 'green screen', 'v0.4: a Telegram tag button adds a tag');

set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select accept_invite('view4');
select pg_temp.refused($$select save_link('{"library_id":"11111111-1111-1111-1111-111111111114","platform":"tiktok","platform_id":"7400000000000000004","url":"https://www.tiktok.com/@madeup/video/7400000000000000004"}')$$, 'v0.4: a viewer saving a link');
select pg_temp.refused($$select tag_video_for(auth.uid(), (select id from videos where platform_id = '7400000000000000001'), 'bbbbbbbb-0000-0000-0000-000000000004')$$, 'v0.4: a viewer tagging through Telegram');
insert into voice_notes (library_id, video_id, path, seconds)
  select library_id, id, library_id || '/' || id || '/note1.webm', 12 from videos where platform_id = '7400000000000000001';
select pg_temp.check((select count(*) from voice_notes) = 1, 'v0.4: a viewer can leave a voice note, like a comment');
select pg_temp.refused($$insert into voice_notes (library_id, video_id, path, seconds) select library_id, id, 'elsewhere/note2.webm', 5 from videos where platform_id = '7400000000000000001'$$, 'v0.4: a voice note stored outside its video''s folder');
select pg_temp.check((select count(*) from activity where library_id = '11111111-1111-1111-1111-111111111114') >= 5, 'v0.4: members see saves, tags and voice notes in the activity feed');

reset role;
create temp table v4 as select id from videos where platform_id = '7400000000000000001';
grant select on v4 to authenticated;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select pg_temp.refused($$select save_link('{"library_id":"11111111-1111-1111-1111-111111111114","platform":"tiktok","platform_id":"7400000000000000005","url":"https://www.tiktok.com/@madeup/video/7400000000000000005"}')$$, 'v0.4: an outsider saving into someone else''s library');
select pg_temp.check((select count(*) from activity) = 0, 'v0.4: an outsider sees no activity');
select pg_temp.check((select count(*) from voice_notes) = 0, 'v0.4: an outsider sees no voice notes');
select pg_temp.refused($$insert into voice_notes (library_id, video_id, path, seconds) select '11111111-1111-1111-1111-111111111114', id, '11111111-1111-1111-1111-111111111114/' || id || '/n.webm', 5 from v4$$, 'v0.4: an outsider adding a voice note');

-- Save keys: shown once, stored as a hash, limited to 60 saves an hour, can be cancelled
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
create temp table k as select create_save_key('Made-up phone') as raw;
select pg_temp.check((select raw ~ '^vlk_[0-9a-f]{48}$' from k), 'v0.4: a new save key has the right shape');
select pg_temp.check((select count(*) from save_keys where key_hash = (select raw from k)) = 0, 'v0.4: the key itself is not stored');
select pg_temp.check(use_save_key((select raw from k)) = '00000000-0000-0000-0000-00000000000a', 'v0.4: the key belongs to its owner');
select pg_temp.refused($$select use_save_key('vlk_000000000000000000000000000000000000000000000000')$$, 'v0.4: a made-up key');
do $$ begin for i in 2..60 loop perform use_save_key((select raw from k)); end loop; end $$;
select pg_temp.refused($$select use_save_key((select raw from k))$$, 'v0.4: the 61st save in an hour');
select cancel_save_key((select id from save_keys limit 1));
update save_keys set window_count = 0;
select pg_temp.refused($$select use_save_key((select raw from k))$$, 'v0.4: a cancelled key');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select pg_temp.check((select count(*) from save_keys) = 0, 'v0.4: nobody sees someone else''s save keys');

-- Telegram linking with a one-time code
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
create temp table c as select create_telegram_link_code() as code;
select pg_temp.check(claim_telegram_link((select code from c), '123456789') is not null, 'v0.4: the code links a Telegram chat');
select pg_temp.check(claim_telegram_link((select code from c), '987654321') is null, 'v0.4: the code works only once');
select pg_temp.check((select chat_id from telegram_links) = '123456789', 'v0.4: the owner sees their linked chat');
select pg_temp.refused($$insert into telegram_links (user_id, chat_id) values (auth.uid(), '555555')$$, 'v0.4: linking a chat without a code');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select pg_temp.check((select count(*) from telegram_links) = 0, 'v0.4: nobody sees someone else''s Telegram link');
select save_push_subscription('https://push.example.com/made-up-endpoint', repeat('A', 87), repeat('B', 22), true);
select pg_temp.check((select count(*) from push_subscriptions) = 1, 'v0.4: a phone subscribes to push alerts');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select pg_temp.check((select count(*) from push_subscriptions) = 0, 'v0.4: nobody sees someone else''s push subscriptions');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
delete from libraries where id = '11111111-1111-1111-1111-111111111114';
reset role;


-- v0.6: creator tools
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into libraries (id, name, owner_id) values ('11111111-1111-1111-1111-111111111116', 'v06 library', '00000000-0000-0000-0000-00000000000a');
select pg_temp.refused($$update libraries set owner_id = '00000000-0000-0000-0000-00000000000b' where id = '11111111-1111-1111-1111-111111111116'$$, 'v0.6: changing a library''s owner');
update libraries set name = 'v06 library renamed' where id = '11111111-1111-1111-1111-111111111116';
select pg_temp.check((select name from libraries where id = '11111111-1111-1111-1111-111111111116') = 'v06 library renamed', 'v0.6: the owner can still rename it');
insert into invites (code, library_id, role, created_by) values ('v6edit', '11111111-1111-1111-1111-111111111116', 'editor', auth.uid()), ('v6view', '11111111-1111-1111-1111-111111111116', 'viewer', auth.uid());
insert into folders (id, library_id, name) values ('11111111-1111-1111-1111-1111111111f6', '11111111-1111-1111-1111-111111111116', 'Client picks');
insert into products (id, library_id, name) values ('11111111-1111-1111-1111-1111111111a6', '11111111-1111-1111-1111-111111111116', 'Made-up blender');
select save_video('{"library_id":"11111111-1111-1111-1111-111111111116","platform":"tiktok","platform_id":"v6a","format":"short","url":"https://example.com/v6a","caption":"pov you stopped buying smoothies","notes":"secret note","folder_id":"11111111-1111-1111-1111-1111111111f6","client_id":"66666666-6666-6666-6666-6666666666a1","stats":{"views":1000},"tags":[{"kind":"hook","name":"pov"},{"kind":"custom","name":"internal"}]}');
create temp table v6 as select id from videos where platform_id = 'v6a';
grant select on v6 to authenticated;
insert into video_stats (library_id, video_id, views, source, taken_at) select '11111111-1111-1111-1111-111111111116', id, 400, 'api', now() - interval '10 days' from v6;
insert into video_stats (library_id, video_id, views, source, taken_at) select '11111111-1111-1111-1111-111111111116', id, 100, 'api', now() - interval '40 days' from v6;
insert into video_stats (library_id, video_id, views, source) select '11111111-1111-1111-1111-111111111116', id, 2500, 'api' from v6;
select pg_temp.check((select views from video_momentum('11111111-1111-1111-1111-111111111116', 7)) = 2500, 'v0.6: momentum gives the latest views');
select pg_temp.check((select gained from video_momentum('11111111-1111-1111-1111-111111111116', 7)) = 2100, 'v0.6: momentum gives the views gained since the reading before the window');
select pg_temp.check((select gained from video_momentum('11111111-1111-1111-1111-111111111116', 60)) = 2400, 'v0.6: with no reading before the window it counts from the first one inside it');

-- Pipeline items keep scripts, platforms and the repurpose checklist; product and video must be in the same library
insert into pipeline_items (library_id, video_id, product_id, title, hook, script, platforms, repurpose)
select '11111111-1111-1111-1111-111111111116', id, '11111111-1111-1111-1111-1111111111a6', 'My version', 'POV: you stopped buying smoothies',
  '{"kind":"script","hooks":["a","b","c"]}', array['tiktok','reels'], '{"reels":true}' from v6;
select pg_temp.check((select platforms from pipeline_items where title = 'My version') = array['tiktok','reels'], 'v0.6: a pipeline item keeps where it will be posted');
select pg_temp.refused($$insert into pipeline_items (library_id, title, platforms) values ('11111111-1111-1111-1111-111111111116', 'bad', array['myspace'])$$, 'v0.6: an unknown platform');
select pg_temp.refused($$insert into pipeline_items (library_id, title, script) values ('11111111-1111-1111-1111-111111111116', 'bad', '"text"')$$, 'v0.6: a script that is not an object');
select pg_temp.refused($$insert into pipeline_items (library_id, title, product_id) values ('11111111-1111-1111-1111-111111111111', 'cross', '11111111-1111-1111-1111-1111111111a6')$$, 'v0.6: a product from another library');

-- Share links: editors make them, anyone with the link sees only that folder, no custom tags, no notes unless chosen
create temp table sh as select create_folder_share('11111111-1111-1111-1111-1111111111f6', 7, false) as raw;
grant select on sh to authenticated;
select pg_temp.check((select raw ~ '^vls_[0-9a-f]{48}$' from sh), 'v0.6: a share link token has the right shape');
select pg_temp.check((select count(*) from folder_shares where token_hash = (select raw from sh)) = 0, 'v0.6: the link itself is not stored');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select pg_temp.check((select jsonb_array_length(shared_folder((select raw from sh))->'videos')) = 1, 'v0.6: an outsider with the link sees the folder''s video');
select pg_temp.check((select shared_folder((select raw from sh))->'videos'->0->>'notes') is null, 'v0.6: notes stay hidden by default');
select pg_temp.check((select shared_folder((select raw from sh))->'videos'->0->'tags') = '["hook: pov"]'::jsonb, 'v0.6: only hook and format tags are shown');
select pg_temp.check((select (shared_folder((select raw from sh))->'videos'->0->>'views')::int) = 2500, 'v0.6: the link shows the latest views');
select pg_temp.check(shared_folder('vls_000000000000000000000000000000000000000000000000') is null, 'v0.6: a made-up link shows nothing');
select pg_temp.check(shared_folder('not a token') is null, 'v0.6: a malformed link shows nothing');
select pg_temp.check((select count(*) from folder_shares) = 0, 'v0.6: an outsider can''t list share links');
select pg_temp.refused($$select create_folder_share('11111111-1111-1111-1111-1111111111f6', 7, true)$$, 'v0.6: an outsider sharing someone else''s folder');
select pg_temp.check((select count(*) from video_momentum('11111111-1111-1111-1111-111111111116', 7)) = 0, 'v0.6: an outsider gets no momentum rows');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select accept_invite('v6view');
select pg_temp.refused($$select create_folder_share('11111111-1111-1111-1111-1111111111f6', 7, true)$$, 'v0.6: a viewer sharing a folder');
select pg_temp.check((select count(*) from folder_shares) = 1, 'v0.6: a viewer sees the library''s share links');
select revoke_folder_share((select id from folder_shares limit 1));
select pg_temp.check((select revoked_at from folder_shares limit 1) is null, 'v0.6: a viewer can''t turn a share link off');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
create temp table sh2 as select create_folder_share('11111111-1111-1111-1111-1111111111f6', 0, true) as raw;
grant select on sh2 to authenticated;
select pg_temp.check((select shared_folder((select raw from sh2))->'videos'->0->>'notes') = 'secret note', 'v0.6: notes show when the sharer chose so');
select revoke_folder_share(id) from folder_shares;
select pg_temp.check(shared_folder((select raw from sh)) is null and shared_folder((select raw from sh2)) is null, 'v0.6: a turned-off link shows nothing');

-- Alerts: mark all read in one step, only for members
insert into alerts (library_id, video_id, ratio) select '11111111-1111-1111-1111-111111111116', id, 4 from v6;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select pg_temp.check(mark_all_alerts_read('11111111-1111-1111-1111-111111111116') = 0, 'v0.6: an outsider marks nothing read');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select pg_temp.check(mark_all_alerts_read('11111111-1111-1111-1111-111111111116') = 1, 'v0.6: a viewer marks all alerts read');
select pg_temp.check(mark_all_alerts_read('11111111-1111-1111-1111-111111111116') = 0, 'v0.6: marking again changes nothing');

-- AI limits per person per day
select pg_temp.check(take_ai_quota('script') = 29, 'v0.6: an AI request counts against today''s limit');
do $$ begin for i in 2..30 loop perform take_ai_quota('script'); end loop; end $$;
select pg_temp.refused($$select take_ai_quota('script')$$, 'v0.6: the 31st script today');
select pg_temp.check(take_ai_quota('brief') = 29, 'v0.6: each kind has its own limit');
select pg_temp.refused($$select take_ai_quota('anything')$$, 'v0.6: an unknown AI task');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select pg_temp.check((select count(*) from ai_usage) = 0, 'v0.6: nobody sees someone else''s AI use');
select pg_temp.refused($$insert into ai_usage (user_id, day, kind, count) values (auth.uid(), current_date, 'script', -100)$$, 'v0.6: writing AI use directly');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
delete from libraries where id = '11111111-1111-1111-1111-111111111116';

-- v0.7: TikTok handles match in any case; a note on an already saved link goes under the old one; format check column
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into libraries (id, name, owner_id) values ('11111111-1111-1111-1111-111111111117', 'Made Up v0.7', '00000000-0000-0000-0000-00000000000a');
insert into accounts (library_id, platform, handle, url, tracked) values ('11111111-1111-1111-1111-111111111117', 'tiktok', 'MadeUpCase', 'https://www.tiktok.com/@madeupcase', true);
select pg_temp.check(record_profile_snapshot('{"library_id":"11111111-1111-1111-1111-111111111117","platform":"tiktok","handle":"@madeupcase","items":[{"platform_id":"v7case","url":"https://www.tiktok.com/@madeupcase/video/v7case","views":5}]}') = 1, 'v0.7: a profile visit matches the tracked handle in any case');
create temp table s7 as select save_link('{"library_id":"11111111-1111-1111-1111-111111111117","platform":"youtube","platform_id":"v7noteAAAA1","format":"long","url":"https://www.youtube.com/watch?v=v7noteAAAA1","notes":"first note"}') as r;
grant select on s7 to authenticated;
select pg_temp.check((select r->>'status' from s7) = 'saved', 'v0.7: a new link is saved with its note');
select pg_temp.check(save_link('{"library_id":"11111111-1111-1111-1111-111111111117","platform":"youtube","platform_id":"v7noteAAAA1","format":"long","url":"https://www.youtube.com/watch?v=v7noteAAAA1","notes":"second note"}')->>'status' = 'exists', 'v0.7: the same link again says it exists');
select pg_temp.check((select notes from videos where platform_id = 'v7noteAAAA1') = E'first note\nsecond note', 'v0.7: the second note goes under the first, not lost');
select save_link('{"library_id":"11111111-1111-1111-1111-111111111117","platform":"youtube","platform_id":"v7noteAAAA1","format":"long","url":"https://www.youtube.com/watch?v=v7noteAAAA1","notes":"second note"}');
select pg_temp.check((select notes from videos where platform_id = 'v7noteAAAA1') = E'first note\nsecond note', 'v0.7: the same note twice is kept once');
update videos set format_checked_at = now() where platform_id = 'v7noteAAAA1';
select pg_temp.check((select format_checked_at is not null from videos where platform_id = 'v7noteAAAA1'), 'v0.7: an editor can mark the format checked');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select pg_temp.check((select count(*) from videos where platform_id = 'v7noteAAAA1') = 0, 'v0.7: an outsider sees none of it');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
delete from libraries where id = '11111111-1111-1111-1111-111111111117';
-- v0.8: save_product (find or create, link to a video, row rules apply) and the idea angle
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into libraries (id, name, owner_id) values ('11111111-1111-1111-1111-111111111118', 'Made Up v0.8', '00000000-0000-0000-0000-00000000000a');
insert into libraries (id, name, owner_id) values ('11111111-1111-1111-1111-111111111119', 'Made Up v0.8 other', '00000000-0000-0000-0000-00000000000a');
insert into invites (code, library_id, role, created_by) values ('v8edit', '11111111-1111-1111-1111-111111111118', 'editor', auth.uid()), ('v8view', '11111111-1111-1111-1111-111111111118', 'viewer', auth.uid());
select save_video('{"library_id":"11111111-1111-1111-1111-111111111118","platform":"tiktok","platform_id":"v8a","format":"short","url":"https://example.com/v8a","client_id":"88888888-8888-8888-8888-8888888888a1"}');
select save_video('{"library_id":"11111111-1111-1111-1111-111111111119","platform":"tiktok","platform_id":"v8x","format":"short","url":"https://example.com/v8x","client_id":"88888888-8888-8888-8888-8888888888a2"}');
create temp table v8 as select id, platform_id from videos where platform_id in ('v8a', 'v8x');
grant select on v8 to authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select pg_temp.check(accept_invite('v8edit') is not null, 'v0.8: editor joins');
create temp table p8 as select save_product(jsonb_build_object('library_id', '11111111-1111-1111-1111-111111111118', 'name', '  Made-up   mini blender ', 'url', 'https://shop.example.com/p/1',
  'price_text', '$19.99', 'price', '19.99', 'video_id', (select id from v8 where platform_id = 'v8a'))) as r;
grant select on p8 to authenticated;
select pg_temp.check((select (r->>'created')::boolean from p8), 'v0.8: an editor saves a new product from a page');
select pg_temp.check((select name from products where library_id = '11111111-1111-1111-1111-111111111118') = 'Made-up mini blender', 'v0.8: the name is tidied (spaces)');
select pg_temp.check((select price_text from products where library_id = '11111111-1111-1111-1111-111111111118') = '$19.99', 'v0.8: the price is kept as the shop showed it');
select pg_temp.check((select count(*) from video_products where library_id = '11111111-1111-1111-1111-111111111118') = 1, 'v0.8: the product is linked to the video');
update products set name = 'My own name', price = 18 where library_id = '11111111-1111-1111-1111-111111111118';
select pg_temp.check((save_product('{"library_id":"11111111-1111-1111-1111-111111111118","name":"Page name","url":"HTTPS://shop.example.com/p/1","price":"25","shop_name":"Made-up shop"}')->>'created')::boolean = false, 'v0.8: the same link again finds the same product');
select pg_temp.check((select count(*) from products where library_id = '11111111-1111-1111-1111-111111111118') = 1, 'v0.8: still one product');
select pg_temp.check((select name = 'My own name' and price = 18 and shop_name = 'Made-up shop' from products where library_id = '11111111-1111-1111-1111-111111111118'), 'v0.8: what someone typed is kept; only gaps are filled');
select pg_temp.check((save_product('{"library_id":"11111111-1111-1111-1111-111111111118","name":"Pasted gadget"}')->>'created')::boolean, 'v0.8: a product with only a name');
select pg_temp.check((save_product('{"library_id":"11111111-1111-1111-1111-111111111118","name":"pasted GADGET"}')->>'created')::boolean = false, 'v0.8: the same name with no link is found again');
select pg_temp.refused($$select save_product('{"library_id":"11111111-1111-1111-1111-111111111118","name":"x","url":"javascript:alert(1)"}')$$, 'v0.8: a javascript: product link');
select pg_temp.refused($$select save_product('{"library_id":"11111111-1111-1111-1111-111111111118","name":"   "}')$$, 'v0.8: a product with no name');
select pg_temp.refused($$select save_product(jsonb_build_object('library_id', '11111111-1111-1111-1111-111111111118', 'name', 'Cross', 'video_id', (select id from v8 where platform_id = 'v8x')))$$, 'v0.8: linking a video from another library');
select pg_temp.refused($$select save_product('{"library_id":"11111111-1111-1111-1111-111111111119","name":"Not mine"}')$$, 'v0.8: saving a product in a library you are not in');
insert into pipeline_items (library_id, title, angle) values ('11111111-1111-1111-1111-111111111118', 'Made-up idea', 'Dorm students on a budget');
select pg_temp.check((select angle from pipeline_items where library_id = '11111111-1111-1111-1111-111111111118') = 'Dorm students on a budget', 'v0.8: an idea keeps its angle');
select pg_temp.refused($$insert into pipeline_items (library_id, title, angle) values ('11111111-1111-1111-1111-111111111118', 'x', repeat('a', 501))$$, 'v0.8: an angle over 500 characters');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select pg_temp.check(accept_invite('v8view') is not null, 'v0.8: viewer joins');
select pg_temp.refused($$select save_product('{"library_id":"11111111-1111-1111-1111-111111111118","name":"Viewer gadget"}')$$, 'v0.8: a viewer saving a product');
select pg_temp.check((select count(*) from products where library_id = '11111111-1111-1111-1111-111111111118') = 2, 'v0.8: a viewer sees the products');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select pg_temp.refused($$select save_product('{"library_id":"11111111-1111-1111-1111-111111111118","name":"Outsider gadget"}')$$, 'v0.8: an outsider saving a product');
select pg_temp.check((select count(*) from products where library_id = '11111111-1111-1111-1111-111111111118') = 0, 'v0.8: an outsider sees no products');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
delete from libraries where id in ('11111111-1111-1111-1111-111111111118', '11111111-1111-1111-1111-111111111119');
-- v0.8.1: a video link opened while another library is shown reads the video by id (another library of the member), the current
-- library is kept in the account, and phone saves follow it. Made-up users and ids only.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into libraries (id, name, owner_id) values
  ('11111111-1111-1111-1111-11111111181a', 'viral', '00000000-0000-0000-0000-00000000000a'),
  ('11111111-1111-1111-1111-11111111181b', 'yt viral', '00000000-0000-0000-0000-00000000000a');
reset role;
create temp table v81 (id uuid);
grant select, insert on v81 to authenticated;
set role authenticated;
insert into v81 select save_video('{"library_id":"11111111-1111-1111-1111-11111111181b","platform":"youtube","platform_id":"nowVIDEO222","format":"long","url":"https://www.youtube.com/watch?v=nowVIDEO222","client_id":"44444444-4444-4444-4444-44444444481a"}');
select pg_temp.check((select library_id from videos where id = (select id from v81)) = '11111111-1111-1111-1111-11111111181b', 'v0.8.1: the owner reads a video of another of their libraries by its id');
update profiles set default_library_id = '11111111-1111-1111-1111-11111111181a' where id = auth.uid();
select pg_temp.check((select default_library_id from profiles where id = auth.uid()) = '11111111-1111-1111-1111-11111111181a', 'v0.8.1: switching library in the app is kept in the account');
select pg_temp.check((save_link('{"platform":"youtube","platform_id":"phoneVID333","format":"long","url":"https://www.youtube.com/watch?v=phoneVID333"}')->>'library_id') = '11111111-1111-1111-1111-11111111181a', 'v0.8.1: a phone save with no library goes to the library picked in the app');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select pg_temp.check((select count(*) from videos where id = (select id from v81)) = 0, 'v0.8.1: an outsider cannot read it by id (the panel says not found)');
update profiles set default_library_id = '11111111-1111-1111-1111-11111111181b' where id = '00000000-0000-0000-0000-00000000000a';
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select pg_temp.check((select default_library_id from profiles where id = auth.uid()) = '11111111-1111-1111-1111-11111111181a', 'v0.8.1: nobody else can change the current library of a member');
update profiles set default_library_id = null where id = auth.uid();
delete from libraries where id in ('11111111-1111-1111-1111-11111111181a', '11111111-1111-1111-1111-11111111181b');
reset role;

-- v0.8.2: saving a video again brings back one that was removed (archived) or that came from competitor tracking,
-- through the extension (save_video) and the phone/web path (save_link). Made-up ids only.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into libraries (id, name, owner_id) values ('11111111-1111-1111-1111-11111111182a', 'resave', '00000000-0000-0000-0000-00000000000a');
select save_video('{"library_id":"11111111-1111-1111-1111-11111111182a","platform":"youtube","platform_id":"resaveVID01","format":"long","url":"https://www.youtube.com/watch?v=resaveVID01","notes":"first note","client_id":"55555555-5555-5555-5555-55555555821a"}');
update videos set archived_at = now() where platform_id = 'resaveVID01';
select save_video('{"library_id":"11111111-1111-1111-1111-11111111182a","platform":"youtube","platform_id":"resaveVID01","format":"long","url":"https://www.youtube.com/watch?v=resaveVID01","notes":"second note","client_id":"55555555-5555-5555-5555-55555555821b"}');
select pg_temp.check((select archived_at is null from videos where platform_id = 'resaveVID01'), 'v0.8.2: saving a removed video again brings it back');
select pg_temp.check((select notes from videos where platform_id = 'resaveVID01') = E'first note\nsecond note', 'v0.8.2: a note typed when saving again is kept under the old one');
insert into videos (library_id, platform, platform_id, format, url, source, saved_via, client_id) values
  ('11111111-1111-1111-1111-11111111182a', 'tiktok', '7400000000000000821', 'short', 'https://www.tiktok.com/@made.up/video/7400000000000000821', 'tracked', 'tracked', gen_random_uuid()),
  ('11111111-1111-1111-1111-11111111182a', 'tiktok', '7400000000000000822', 'short', 'https://www.tiktok.com/@made.up/video/7400000000000000822', 'tracked', 'tracked', gen_random_uuid());
select save_video('{"library_id":"11111111-1111-1111-1111-11111111182a","platform":"tiktok","platform_id":"7400000000000000821","format":"short","url":"https://www.tiktok.com/@made.up/video/7400000000000000821","client_id":"55555555-5555-5555-5555-55555555821c"}');
select pg_temp.check((select source = 'saved' and saved_by = auth.uid() and saved_via = 'extension' from videos where platform_id = '7400000000000000821'), 'v0.8.2: saving a tracked post makes it a saved video of the member');
select pg_temp.check((save_link('{"library_id":"11111111-1111-1111-1111-11111111182a","platform":"tiktok","platform_id":"7400000000000000822","format":"short","url":"https://www.tiktok.com/@made.up/video/7400000000000000822","saved_via":"android"}')->>'status') = 'saved', 'v0.8.2: a phone save of a tracked post answers saved');
select pg_temp.check((select source = 'saved' and in_inbox and saved_via = 'android' from videos where platform_id = '7400000000000000822'), 'v0.8.2: it joins the library in the Inbox');
update videos set archived_at = now(), in_inbox = false where platform_id = '7400000000000000822';
select pg_temp.check((save_link('{"library_id":"11111111-1111-1111-1111-11111111182a","platform":"tiktok","platform_id":"7400000000000000822","format":"short","url":"https://www.tiktok.com/@made.up/video/7400000000000000822"}')->>'status') = 'saved', 'v0.8.2: a phone save of a removed video answers saved');
select pg_temp.check((select archived_at is null and in_inbox from videos where platform_id = '7400000000000000822'), 'v0.8.2: and it is back, in the Inbox');
select pg_temp.check((save_link('{"library_id":"11111111-1111-1111-1111-11111111182a","platform":"tiktok","platform_id":"7400000000000000822","format":"short","url":"https://www.tiktok.com/@made.up/video/7400000000000000822"}')->>'status') = 'exists', 'v0.8.2: a video that is in the library still answers exists');
delete from libraries where id = '11111111-1111-1111-1111-11111111182a';
reset role;

-- v0.8.4: a save sent twice answers "saved"; a true duplicate says "exists"; products remember their source video.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into libraries (id, name, owner_id) values ('11111111-1111-1111-1111-11111111184a', 'viral', '00000000-0000-0000-0000-00000000000a'),
  ('11111111-1111-1111-1111-11111111184b', 'other 0.8.4', '00000000-0000-0000-0000-00000000000a');
create temp table s84 as select save_link('{"library_id":"11111111-1111-1111-1111-11111111184a","platform":"tiktok","platform_id":"7400000000000000841","format":"short","url":"https://www.tiktok.com/@made.up.shop/video/7400000000000000841","client_id":"84848484-8484-8484-8484-848484848401"}') as r;
select pg_temp.check((select r->>'status' from s84) = 'saved' and (select (r->>'needs_details')::boolean from s84), 'v0.8.4: a first save answers saved and needs details');
select pg_temp.check((save_link('{"library_id":"11111111-1111-1111-1111-11111111184a","platform":"tiktok","platform_id":"7400000000000000841","format":"short","url":"https://www.tiktok.com/@made.up.shop/video/7400000000000000841","client_id":"84848484-8484-8484-8484-848484848401"}')->>'status') = 'saved', 'v0.8.4: the same save sent again (same client id) still answers saved');
select pg_temp.check((save_link('{"library_id":"11111111-1111-1111-1111-11111111184a","platform":"tiktok","platform_id":"7400000000000000841","format":"short","url":"https://www.tiktok.com/@made.up.shop/video/7400000000000000841","client_id":"84848484-8484-8484-8484-848484848402"}')->>'status') = 'exists', 'v0.8.4: a new save of the same video answers exists');
select pg_temp.check((save_link('{"library_id":"11111111-1111-1111-1111-11111111184a","platform":"tiktok","platform_id":"7400000000000000841","format":"short","url":"https://www.tiktok.com/@made.up.shop/video/7400000000000000841"}')->>'status') = 'exists', 'v0.8.4: a save with no client id of a video already there answers exists');
update videos set title = 'Made-up title' where platform_id = '7400000000000000841';
select pg_temp.check((save_link('{"library_id":"11111111-1111-1111-1111-11111111184a","platform":"tiktok","platform_id":"7400000000000000841","format":"short","url":"https://www.tiktok.com/@made.up.shop/video/7400000000000000841"}')->>'needs_details')::boolean = false, 'v0.8.4: a video with a title needs no details');
select pg_temp.check((select count(*) from videos where platform_id = '7400000000000000841') = 1, 'v0.8.4: still one row');
select save_video('{"library_id":"11111111-1111-1111-1111-11111111184b","platform":"youtube","platform_id":"otherLIB841","format":"long","url":"https://www.youtube.com/watch?v=otherLIB841","client_id":"84848484-8484-8484-8484-848484848403"}');
reset role;
create temp table v84 as select id, platform_id from videos where platform_id in ('7400000000000000841', 'otherLIB841');
grant select on v84 to authenticated;
set role authenticated;
select pg_temp.check((save_product(jsonb_build_object('library_id', '11111111-1111-1111-1111-11111111184a', 'name', 'Made-up desk lamp', 'url', 'https://shop.example.com/products/made-up-desk-lamp',
  'video_id', (select id from v84 where platform_id = '7400000000000000841'), 'source', 'youtube_description'))->>'created')::boolean, 'v0.8.4: a product read from a video is saved');
select pg_temp.check((select source_video_id = (select id from v84 where platform_id = '7400000000000000841') and source = 'youtube_description' from products where url = 'https://shop.example.com/products/made-up-desk-lamp'), 'v0.8.4: it remembers its source video and how it was read');
select pg_temp.check((save_product('{"library_id":"11111111-1111-1111-1111-11111111184a","name":"Made-up mug","source":"not-a-source"}')->>'created')::boolean, 'v0.8.4: an unknown source is dropped, the product still saves');
select pg_temp.check((select source is null and source_video_id is null from products where name = 'Made-up mug'), 'v0.8.4: no source and no video for a product typed with neither');
update products set source_video_id = (select id from v84 where platform_id = 'otherLIB841') where name = 'Made-up mug';
select pg_temp.check((select source_video_id is null from products where name = 'Made-up mug'), 'v0.8.4: a video from another library is never a product''s source');
select pg_temp.refused($$select save_product(jsonb_build_object('library_id', '11111111-1111-1111-1111-11111111184a', 'name', 'Cross 0.8.4', 'video_id', (select id from v84 where platform_id = 'otherLIB841')))$$, 'v0.8.4: linking a video from another library');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select pg_temp.check((select count(*) from products where library_id = '11111111-1111-1111-1111-11111111184a') = 0, 'v0.8.4: an outsider still sees no products');
update products set source_video_id = null, source = 'by_hand' where library_id = '11111111-1111-1111-1111-11111111184a';
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select pg_temp.check((select source = 'youtube_description' and source_video_id is not null from products where url = 'https://shop.example.com/products/made-up-desk-lamp'), 'v0.8.4: an outsider cannot change a product''s source');
delete from libraries where id in ('11111111-1111-1111-1111-11111111184a', '11111111-1111-1111-1111-11111111184b');
reset role;

-- v0.9.0: creator stats from an open profile, latest counts on videos, top and lowest videos, YouTube expiry. Made-up only.
reset role;
revoke execute on function expire_old_youtube_stats() from authenticated;
revoke execute on function upsert_tracked_videos(jsonb) from authenticated;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into libraries (id, name, owner_id) values ('11111111-1111-1111-1111-11111111190a', 'stats 0.9', '00000000-0000-0000-0000-00000000000a');
reset role;
insert into library_members (library_id, user_id, role) values ('11111111-1111-1111-1111-11111111190a', '00000000-0000-0000-0000-00000000000b', 'editor'),
  ('11111111-1111-1111-1111-11111111190a', '00000000-0000-0000-0000-00000000000c', 'viewer');
create temp table r90 (r jsonb);
grant select, insert on r90 to authenticated;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into r90 select record_creator_stats('{"library_id":"11111111-1111-1111-1111-11111111190a","platform":"tiktok","handle":"@Made.Up.Kitchen","display_name":"Made-up Kitchen","track":true,
  "stats":{"followers":1234567,"following":321,"total_likes":98765432,"video_count":456},
  "items":[{"platform_id":"7400000000000000901","caption":"Mini blender","published_at":"2026-12-01T10:00:00Z","views":4200000,"likes":310000,"comments":1200,"shares":5400,"saves":22000},
           {"platform_id":"7400000000000000902","published_at":"2026-12-02T10:00:00Z","views":12300},
           {"platform_id":"7400000000000000903","views":987,"likes":null},
           {"platform_id":"javascript:alert(1)","views":5},
           {"platform_id":"7400000000000000904","thumbnail_url":"javascript:alert(1)"}],
  "save_ids":["7400000000000000902"]}');
select pg_temp.check((select (r->>'videos')::int from r90) = 4, 'v0.9.0: an editor sends a profile''s loaded videos in one call (a bad id is skipped)');
select pg_temp.check((select followers = 1234567 and following = 321 and total_likes = 98765432 and video_count = 456 and total_views is null and stats_source = 'tiktok_page' and stats_checked_at is not null and tracked
  from accounts where library_id = '11111111-1111-1111-1111-11111111190a' and handle = 'made.up.kitchen'), 'v0.9.0: the creator''s totals are kept, unknown total views stays null');
select pg_temp.check((select count(*) from account_snapshots s join accounts a on a.id = s.account_id where a.handle = 'made.up.kitchen' and s.total_likes = 98765432 and s.detail_source = 'tiktok_page') = 1, 'v0.9.0: and a history row');
select pg_temp.check((select views = 4200000 and likes = 310000 and comments = 1200 and shares = 5400 and saves = 22000 and counts_source = 'tiktok_page' from videos where platform_id = '7400000000000000901'), 'v0.9.0: a video keeps its latest counts');
select pg_temp.check((select views = 987 and likes is null from videos where platform_id = '7400000000000000903'), 'v0.9.0: an unknown like count stays null, not 0');
select pg_temp.check((select url from videos where platform_id = '7400000000000000901') = 'https://www.tiktok.com/@made.up.kitchen/video/7400000000000000901', 'v0.9.0: the link is built from the handle and id');
select pg_temp.check((select thumbnail_url is null from videos where platform_id = '7400000000000000904'), 'v0.9.0: a javascript: picture link is dropped');
select pg_temp.check((select source = 'tracked' and not in_inbox from videos where platform_id = '7400000000000000901'), 'v0.9.0: loaded videos are tracked rows, not in the Library or Inbox');
select pg_temp.check((select source = 'saved' and in_inbox and saved_by = auth.uid() from videos where platform_id = '7400000000000000902'), 'v0.9.0: a picked video joins the library in the Inbox');
select pg_temp.check((select (r->>'saved')::int = 1 from r90), 'v0.9.0: the answer counts it');
select pg_temp.check((select count(*) from video_stats s join videos v on v.id = s.video_id where v.platform_id = '7400000000000000901') = 1, 'v0.9.0: one reading per video');
select record_creator_stats('{"library_id":"11111111-1111-1111-1111-11111111190a","platform":"tiktok","handle":"made.up.kitchen","items":[{"platform_id":"7400000000000000901","views":4200000,"likes":310000}],"save_ids":["7400000000000000902"]}');
select pg_temp.check((select count(*) from video_stats s join videos v on v.id = s.video_id where v.platform_id = '7400000000000000901') = 1, 'v0.9.0: the same numbers again within 30 minutes add no reading');
select pg_temp.check((select (record_creator_stats('{"library_id":"11111111-1111-1111-1111-11111111190a","platform":"tiktok","handle":"made.up.kitchen","items":[{"platform_id":"7400000000000000902"}],"save_ids":["7400000000000000902"]}')->>'already')::int) = 1, 'v0.9.0: saving it again says already there');
select pg_temp.check((select followers from accounts where handle = 'made.up.kitchen' and library_id = '11111111-1111-1111-1111-11111111190a') = 1234567, 'v0.9.0: a call without totals keeps the known ones');
select pg_temp.check((record_creator_stats('{"library_id":"11111111-1111-1111-1111-11111111190a","platform":"instagram","handle":"made.up.unknown","only_tracked":true,"items":[{"platform_id":"CmadeUp0901","views":10}]}')->>'skipped') = 'not tracked', 'v0.9.0: the automatic send skips creators nobody tracks');
select pg_temp.check((select count(*) from accounts where handle = 'made.up.unknown') = 0, 'v0.9.0: and adds no account');
select pg_temp.refused($$select record_creator_stats('{"library_id":"11111111-1111-1111-1111-11111111190a","platform":"youtube","handle":"@madeup","items":[]}')$$, 'v0.9.0: YouTube numbers from a page');
select pg_temp.refused($$select record_creator_stats('{"library_id":"11111111-1111-1111-1111-11111111190a","platform":"tiktok","handle":"bad handle!","items":[]}')$$, 'v0.9.0: a bad profile name');
select pg_temp.check((select count(*) from creator_top_videos('11111111-1111-1111-1111-11111111190a', 2) where kind = 'top') = 2, 'v0.9.0: top videos by views');
select pg_temp.check((select array_agg(views order by rank) from creator_top_videos('11111111-1111-1111-1111-11111111190a', 2) where kind = 'top') = '{4200000,12300}', 'v0.9.0: most viewed first');
select pg_temp.check((select array_agg(views order by rank) from creator_top_videos('11111111-1111-1111-1111-11111111190a', 2) where kind = 'low') = '{987,12300}', 'v0.9.0: lowest first, videos with no views left out');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select pg_temp.refused($$select record_creator_stats('{"library_id":"11111111-1111-1111-1111-11111111190a","platform":"tiktok","handle":"made.up.kitchen","stats":{"followers":1}}')$$, 'v0.9.0: a viewer sending stats');
select pg_temp.check((select count(*) from creator_top_videos('11111111-1111-1111-1111-11111111190a', 5)) > 0, 'v0.9.0: a viewer can read top videos');
select pg_temp.refused($$select expire_old_youtube_stats()$$, 'v0.9.0: a member running the YouTube expiry');
select pg_temp.refused($$select upsert_tracked_videos('[]')$$, 'v0.9.0: a member using the daily run''s batch write');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select pg_temp.refused($$select record_creator_stats('{"library_id":"11111111-1111-1111-1111-11111111190a","platform":"tiktok","handle":"made.up.kitchen","stats":{"followers":1}}')$$, 'v0.9.0: an outsider sending stats');
select pg_temp.check((select count(*) from creator_top_videos('11111111-1111-1111-1111-11111111190a', 5)) = 0, 'v0.9.0: an outsider sees no top videos');
select pg_temp.check((select count(*) from accounts where library_id = '11111111-1111-1111-1111-11111111190a') = 0, 'v0.9.0: or the creator');
reset role;
-- YouTube API numbers: kept as the latest counts, then dropped after 30 days by the daily run
insert into accounts (id, library_id, platform, handle, url, tracked, followers, video_count, total_views, stats_source, stats_checked_at)
values ('55555555-5555-5555-5555-55555555590a', '11111111-1111-1111-1111-11111111190a', 'youtube', 'UCmadeupmadeupmadeup9001', 'https://www.youtube.com/channel/UCmadeupmadeupmadeup9001', true, 1230000, 340, 98000000, 'youtube_api', now() - interval '31 days');
insert into videos (id, library_id, account_id, platform, platform_id, format, url, source, client_id)
values ('66666666-6666-6666-6666-66666666690a', '11111111-1111-1111-1111-11111111190a', '55555555-5555-5555-5555-55555555590a', 'youtube', 'madeupYT901', 'long', 'https://www.youtube.com/watch?v=madeupYT901', 'tracked', gen_random_uuid()),
       ('66666666-6666-6666-6666-66666666690b', '11111111-1111-1111-1111-11111111190a', '55555555-5555-5555-5555-55555555590a', 'youtube', 'madeupYT902', 'long', 'https://www.youtube.com/watch?v=madeupYT902', 'tracked', gen_random_uuid());
insert into video_stats (library_id, video_id, views, likes, comments, source, taken_at) values
  ('11111111-1111-1111-1111-11111111190a', '66666666-6666-6666-6666-66666666690a', 500, 50, 5, 'api', now() - interval '40 days'),
  ('11111111-1111-1111-1111-11111111190a', '66666666-6666-6666-6666-66666666690b', 900, null, 9, 'api', now() - interval '2 days');
select pg_temp.check((select views = 900 and likes is null and counts_source = 'youtube_api' from videos where id = '66666666-6666-6666-6666-66666666690b'), 'v0.9.0: an API answer is taken as is (no likes means hidden)');
insert into video_stats (library_id, video_id, views, source, taken_at) values ('11111111-1111-1111-1111-11111111190a', '66666666-6666-6666-6666-66666666690b', 100, 'api', now() - interval '5 days');
select pg_temp.check((select views from videos where id = '66666666-6666-6666-6666-66666666690b') = 900, 'v0.9.0: an older reading never overwrites a newer one');
select pg_temp.check((select count(*) from creator_top_videos('11111111-1111-1111-1111-11111111190a', 5) where platform = 'youtube') = 2, 'v0.9.0: a YouTube video read within 30 days is listed (top and lowest)');
select pg_temp.check(upsert_tracked_videos(jsonb_build_array(
  jsonb_build_object('library_id', '11111111-1111-1111-1111-11111111190a', 'account_id', '55555555-5555-5555-5555-55555555590a', 'platform', 'youtube', 'platform_id', 'madeupYT903', 'format', 'short',
    'url', 'https://www.youtube.com/shorts/madeupYT903', 'title', 'Made-up short', 'published_at', '2026-12-20T00:00:00Z', 'caption', 'Made-up description', 'stats', jsonb_build_object('views', 7000, 'likes', 70, 'comments', null)),
  jsonb_build_object('library_id', '11111111-1111-1111-1111-11111111190a', 'account_id', '55555555-5555-5555-5555-55555555590a', 'platform', 'youtube', 'platform_id', 'madeupYT902', 'format', 'long',
    'url', 'https://www.youtube.com/watch?v=madeupYT902', 'title', 'Made-up long', 'stats', jsonb_build_object('views', 950)))) = 2, 'v0.9.0: the daily run writes a channel''s videos in one call');
select pg_temp.check((select views = 7000 and likes = 70 and caption = 'Made-up description' and source = 'tracked' from videos where platform_id = 'madeupYT903'), 'v0.9.0: with their counts and description');
select pg_temp.check((select views from videos where platform_id = 'madeupYT902') = 950, 'v0.9.0: and new counts for videos it had');
select pg_temp.check((select (expire_old_youtube_stats()->>'videos')::int) = 1, 'v0.9.0: the daily run drops YouTube counts older than 30 days');
select pg_temp.check((select views is null and counts_source is null from videos where id = '66666666-6666-6666-6666-66666666690a'), 'v0.9.0: that video''s counts are gone');
select pg_temp.check((select views = 950 from videos where id = '66666666-6666-6666-6666-66666666690b'), 'v0.9.0: a fresh one stays');
select pg_temp.check((select followers is null and total_views is null and stats_source is null from accounts where id = '55555555-5555-5555-5555-55555555590a'), 'v0.9.0: channel totals older than 30 days are gone too');
select pg_temp.check((select count(*) from video_stats where video_id = '66666666-6666-6666-6666-66666666690a') = 0, 'v0.9.0: and the old readings');
select pg_temp.check((select followers from accounts where handle = 'made.up.kitchen' and library_id = '11111111-1111-1111-1111-11111111190a') = 1234567, 'v0.9.0: TikTok page numbers are not touched');
delete from libraries where id = '11111111-1111-1111-1111-11111111190a';

-- ---------- 0.9.1: no alert flood when a creator is first tracked ----------
-- Each statement below is its own transaction, like one run of the daily job or one press in the extension.
reset role;
insert into libraries (id, name, owner_id) values ('11111111-1111-1111-1111-11111111191a', 'alerts 0.9.1', '00000000-0000-0000-0000-00000000000a');
insert into library_members (library_id, user_id, role) values ('11111111-1111-1111-1111-11111111191a', '00000000-0000-0000-0000-00000000000b', 'editor');
insert into accounts (id, library_id, platform, handle, url, tracked)
values ('55555555-5555-5555-5555-55555555591a', '11111111-1111-1111-1111-11111111191a', 'youtube', 'UCmadeupTESTalerts0000091', 'https://www.youtube.com/channel/UCmadeupTESTalerts0000091', true);
-- A made-up scan: 40 videos, one a day back from today, 1,000 views each except the ones given in "big"
create function pg_temp.scan(big jsonb) returns int language sql as $$
  select upsert_tracked_videos(jsonb_agg(jsonb_build_object(
    'library_id', '11111111-1111-1111-1111-11111111191a', 'account_id', '55555555-5555-5555-5555-55555555591a', 'platform', 'youtube',
    'platform_id', 'TESTal' || lpad(i::text, 5, '0'), 'format', 'short', 'url', 'https://www.youtube.com/shorts/TESTal' || lpad(i::text, 5, '0'),
    'title', 'TEST video ' || i, 'published_at', to_char((now() - (i || ' days')::interval) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'stats', jsonb_build_object('views', coalesce((big->>i::text)::bigint, 1000)))))
  from generate_series(0, 39) i
$$;
create function pg_temp.alerts91() returns bigint language sql as $$
  select count(*) from alerts where library_id = '11111111-1111-1111-1111-11111111191a'
$$;
-- First scan: eight "outliers" (old and new) in the back catalogue, but no baseline yet
select pg_temp.check(pg_temp.scan('{"1":9000,"2":8000,"3":7000,"4":6000,"5":5000,"20":50000,"30":40000,"35":30000}') = 40, 'v0.9.1: the first scan of a channel stores its videos');
select pg_temp.check(pg_temp.alerts91() = 0, 'v0.9.1: the first scan records the baseline and raises no alerts');
-- Second run: the same old outliers, and five recent ones
select pg_temp.scan('{"1":9100,"2":8100,"3":7100,"4":6100,"5":5100,"20":50000,"30":40000,"35":30000}');
select pg_temp.check(pg_temp.alerts91() = 3, 'v0.9.1: a later run raises at most 3 alerts for a creator');
select pg_temp.check((select array_agg(v.platform_id order by a.ratio desc) from alerts a join videos v on v.id = a.video_id where a.library_id = '11111111-1111-1111-1111-11111111191a')
  = '{TESTal00001,TESTal00002,TESTal00003}', 'v0.9.1: the best three, highest first');
select pg_temp.check((select count(*) from alerts a join videos v on v.id = a.video_id where a.library_id = '11111111-1111-1111-1111-11111111191a' and v.published_at < now() - interval '14 days') = 0,
  'v0.9.1: videos older than 14 days never alert');
-- Third run: the two recent outliers left get their alerts; the three made already are kept (ratio can rise)
select pg_temp.scan('{"1":20000,"2":8200,"3":7200,"4":6200,"5":5200,"20":50000,"30":40000,"35":30000}');
select pg_temp.check(pg_temp.alerts91() = 5, 'v0.9.1: the next run alerts the rest, still within the limit');
select pg_temp.check((select a.ratio from alerts a join videos v on v.id = a.video_id where v.platform_id = 'TESTal00001') >= 19, 'v0.9.1: an alert already made keeps the higher ratio');
-- A single new reading (one save or refresh) of an old video: no alert; of a new one: an alert
insert into video_stats (library_id, video_id, views, source) select library_id, id, 90000, 'api' from videos where platform_id = 'TESTal00025';
select pg_temp.check(pg_temp.alerts91() = 5, 'v0.9.1: a reading of an old video raises nothing');
insert into video_stats (library_id, video_id, views, source) select library_id, id, 90000, 'api' from videos where platform_id = 'TESTal00000';
select pg_temp.check(pg_temp.alerts91() = 6, 'v0.9.1: a reading of a recent video still raises one');
-- A batch of readings in one request (like the daily refresh) is held to 3 new alerts per creator too
delete from alerts where library_id = '11111111-1111-1111-1111-11111111191a';
insert into video_stats (library_id, video_id, views, source) select library_id, id, 60000, 'api' from videos where account_id = '55555555-5555-5555-5555-55555555591a' and published_at > now() - interval '4 days 12 hours';
select pg_temp.check(pg_temp.alerts91() = 3, 'v0.9.1: many readings in one request still make at most 3 alerts');
-- Picking alerts on its own (a request of its own) does nothing
delete from alerts where library_id = '11111111-1111-1111-1111-11111111191a';
select pg_temp.check(pick_scan_alerts(array['55555555-5555-5555-5555-55555555591a']::uuid[]) = 0, 'v0.9.1: picking alerts outside a scan does nothing');
-- The extension's first send of a TikTok profile (old and new videos, some far above the rest) raises nothing either
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select record_creator_stats(jsonb_build_object('library_id', '11111111-1111-1111-1111-11111111191a', 'platform', 'tiktok', 'handle', 'made.up.alerts', 'track', true,
  'items', (select jsonb_agg(jsonb_build_object('platform_id', (7410000000000000000 + i)::text, 'published_at', to_char((now() - (i || ' days')::interval) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'views', case when i < 6 then 80000 + i else 1000 end)) from generate_series(0, 29) i)));
select pg_temp.check((select count(*) from alerts a join videos v on v.id = a.video_id where v.platform = 'tiktok' and a.library_id = '11111111-1111-1111-1111-11111111191a') = 0,
  'v0.9.1: the first send from a profile page raises no alerts');
-- A second send 31 minutes later (made-up: earlier readings moved back) picks at most 3, best first
reset role;
update video_stats set taken_at = taken_at - interval '31 minutes' where library_id = '11111111-1111-1111-1111-11111111191a' and video_id in (select id from videos where platform = 'tiktok');
set role authenticated;
select record_creator_stats(jsonb_build_object('library_id', '11111111-1111-1111-1111-11111111191a', 'platform', 'tiktok', 'handle', 'made.up.alerts',
  'items', (select jsonb_agg(jsonb_build_object('platform_id', (7410000000000000000 + i)::text, 'views', case when i < 6 then 90000 + i * 1000 else 1000 end)) from generate_series(0, 29) i)));
select pg_temp.check((select array_agg(v.platform_id order by a.ratio desc) from alerts a join videos v on v.id = a.video_id where v.platform = 'tiktok' and a.library_id = '11111111-1111-1111-1111-11111111191a')
  = '{7410000000000000005,7410000000000000004,7410000000000000003}', 'v0.9.1: a later send from the page alerts the best 3');
reset role;
delete from libraries where id = '11111111-1111-1111-1111-11111111191a';

-- 0.9.2: creator details, and who may keep covers
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into libraries (id, name, owner_id) values ('11111111-1111-1111-1111-11111111192a', 'Covers test', '00000000-0000-0000-0000-00000000000a');
insert into invites (code, library_id, role, created_by) values
  ('edit92', '11111111-1111-1111-1111-11111111192a', 'editor', '00000000-0000-0000-0000-00000000000a'),
  ('view92', '11111111-1111-1111-1111-11111111192a', 'viewer', '00000000-0000-0000-0000-00000000000a');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select accept_invite('edit92');
insert into accounts (id, library_id, platform, handle, url) values ('55555555-5555-5555-5555-55555555592a', '11111111-1111-1111-1111-11111111192a', 'tiktok', 'made.up.bio', 'https://www.tiktok.com/@made.up.bio');
update accounts set bio = 'Made-up gadgets', category = 'Home', avatar_url = 'https://example.com/a.jpg', bio_link = 'https://example.com', verified = true where id = '55555555-5555-5555-5555-55555555592a';
select pg_temp.check((select bio from accounts where id = '55555555-5555-5555-5555-55555555592a') = 'Made-up gadgets', 'v0.9.2: an editor stores a creator''s details');
select pg_temp.refused($$update accounts set bio_link = 'javascript:alert(1)' where id = '55555555-5555-5555-5555-55555555592a'$$, 'v0.9.2: a bio link that is not a web address');
insert into storage.objects (bucket_id, name) values ('covers', '11111111-1111-1111-1111-11111111192a/v.jpg');
update storage.objects set owner_id = 'again' where bucket_id = 'covers';
select pg_temp.check((select owner_id from storage.objects where bucket_id = 'covers') = 'again', 'v0.9.2: an editor adds and replaces a cover');
select pg_temp.refused($$insert into storage.objects (bucket_id, name) values ('covers', 'not-a-library/v.jpg')$$, 'v0.9.2: a cover outside a library');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select accept_invite('view92');
select pg_temp.refused($$insert into storage.objects (bucket_id, name) values ('covers', '11111111-1111-1111-1111-11111111192a/w.jpg')$$, 'v0.9.2: a viewer adding a cover');
update storage.objects set owner_id = 'viewer' where bucket_id = 'covers';
delete from storage.objects where bucket_id = 'covers';
select pg_temp.check((select owner_id from storage.objects where bucket_id = 'covers') = 'again', 'v0.9.2: a viewer can neither replace nor delete a cover');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select pg_temp.check((select count(*) from storage.objects where bucket_id = 'covers') = 0, 'v0.9.2: an outsider cannot list covers');
select pg_temp.refused($$insert into storage.objects (bucket_id, name) values ('covers', '11111111-1111-1111-1111-11111111192a/x.jpg')$$, 'v0.9.2: an outsider adding a cover');
reset role;
delete from storage.objects where bucket_id = 'covers';
delete from libraries where id = '11111111-1111-1111-1111-11111111192a';

-- 0.13.0: what sort of video an idea is, its series, and the work on it
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into libraries (id, name, owner_id) values ('11111111-1111-1111-1111-11111111130a', 'Pipeline test', '00000000-0000-0000-0000-00000000000a');
insert into invites (code, library_id, role, created_by) values ('view130', '11111111-1111-1111-1111-11111111130a', 'viewer', '00000000-0000-0000-0000-00000000000a');
insert into pipeline_items (library_id, title) values ('11111111-1111-1111-1111-11111111130a', 'Plain');
select pg_temp.check((select kind = 'content' and work = '{}' and series is null from pipeline_items where title = 'Plain'), 'v0.13: an idea added the old way is a social video');
insert into pipeline_items (library_id, title, kind, series, work) values ('11111111-1111-1111-1111-11111111130a', 'Ep 1', 'film', 'Made-up drama', '{"done":["script"],"shots":[{"picture":"a door"}]}');
select pg_temp.check((select work->'shots'->0->>'picture' from pipeline_items where title = 'Ep 1') = 'a door', 'v0.13: an idea keeps its shot list');
select pg_temp.refused($$insert into pipeline_items (library_id, title, kind) values ('11111111-1111-1111-1111-11111111130a', 'x', 'opera')$$, 'v0.13: an unknown sort of video');
select pg_temp.refused($$insert into pipeline_items (library_id, title, work) values ('11111111-1111-1111-1111-11111111130a', 'x', '[]')$$, 'v0.13: work that is not an object');
select pg_temp.refused($$insert into pipeline_items (library_id, title, series) values ('11111111-1111-1111-1111-11111111130a', 'x', repeat('a', 121))$$, 'v0.13: a series name over 120 characters');
insert into channels (library_id, name, platform, url) values ('11111111-1111-1111-1111-11111111130a', 'Made-up gadgets 1', 'tiktok', 'https://www.tiktok.com/@made.up.one');
select pg_temp.refused($$insert into channels (library_id, name, platform, url) values ('11111111-1111-1111-1111-11111111130a', 'x', 'tiktok', 'javascript:alert(1)')$$, 'v0.13: a channel link that is not a web address');
select pg_temp.refused($$insert into channels (library_id, name, platform) values ('11111111-1111-1111-1111-11111111130a', 'x', 'myspace')$$, 'v0.13: a channel on an unknown platform');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select pg_temp.check((select count(*) from channels) = 0, 'v0.13: an outsider sees no channels');
select pg_temp.refused($$insert into channels (library_id, name, platform) values ('11111111-1111-1111-1111-11111111130a', 'x', 'tiktok')$$, 'v0.13: an outsider adding a channel');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select accept_invite('view130');
select pg_temp.check((select count(*) from channels) = 1, 'v0.13: a viewer sees the channels');
select pg_temp.refused($$insert into channels (library_id, name, platform) values ('11111111-1111-1111-1111-11111111130a', 'x', 'tiktok')$$, 'v0.13: a viewer adding a channel');
delete from channels where library_id = '11111111-1111-1111-1111-11111111130a';
select pg_temp.check((select count(*) from channels) = 1, 'v0.13: a viewer cannot delete a channel');
select pg_temp.refused($$insert into pipeline_items (library_id, title, kind) values ('11111111-1111-1111-1111-11111111130a', 'x', 'ad')$$, 'v0.13: a viewer adding an idea');
update pipeline_items set series = 'viewer' where library_id = '11111111-1111-1111-1111-11111111130a';
select pg_temp.check((select count(*) from pipeline_items where series = 'viewer') = 0, 'v0.13: a viewer cannot change the work');
reset role;
delete from libraries where id = '11111111-1111-1111-1111-11111111130a';

-- 0.13.0 team: managers, team members with chosen areas, pausing, tasks, who added what
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into libraries (id, name, owner_id) values ('11111111-1111-1111-1111-11111111131a', 'Team test', '00000000-0000-0000-0000-00000000000a');
insert into invites (code, library_id, role, manager, areas, created_by) values
  ('mgr131', '11111111-1111-1111-1111-11111111131a', 'editor', true, null, '00000000-0000-0000-0000-00000000000a'),
  ('team131', '11111111-1111-1111-1111-11111111131a', 'editor', true, '{}', '00000000-0000-0000-0000-00000000000a');
insert into channels (id, library_id, name, platform) values ('88888888-8888-8888-8888-88888888131a', '11111111-1111-1111-1111-11111111131a', 'One', 'tiktok'),
  ('88888888-8888-8888-8888-88888888131b', '11111111-1111-1111-1111-11111111131a', 'Two', 'tiktok');
insert into products (id, library_id, name) values ('77777777-7777-7777-7777-77777777131a', '11111111-1111-1111-1111-11111111131a', 'Made-up lamp'),
  ('77777777-7777-7777-7777-77777777131b', '11111111-1111-1111-1111-11111111131a', 'Made-up cup');
select save_video(jsonb_build_object('library_id', '11111111-1111-1111-1111-11111111131a', 'platform', 'tiktok', 'platform_id', '7413100000000000001', 'format', 'short',
  'url', 'https://www.tiktok.com/@made.up/video/7413100000000000001', 'title', 'Owner video', 'author_handle', 'made.up', 'client_id', gen_random_uuid(), 'stats', jsonb_build_object('views', 10)));
insert into pipeline_items (id, library_id, title, product_id, video_id, work) values
  ('99999999-9999-9999-9999-99999999131a', '11111111-1111-1111-1111-11111111131a', 'Given idea', '77777777-7777-7777-7777-77777777131a', null, '{}'),
  ('99999999-9999-9999-9999-99999999131b', '11111111-1111-1111-1111-11111111131a', 'Other idea', null, null, '{"channels":{"88888888-8888-8888-8888-88888888131a":null}}');
select pg_temp.check((select added_by from products where name = 'Made-up lamp') = '00000000-0000-0000-0000-00000000000a', 'v0.13 team: a product knows who added it');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select accept_invite('mgr131');
insert into products (library_id, name, added_by) values ('11111111-1111-1111-1111-11111111131a', 'Forged', '00000000-0000-0000-0000-00000000000a');
update products set added_by = '00000000-0000-0000-0000-00000000000a' where name = 'Forged';
select pg_temp.check((select added_by from products where name = 'Forged') = '00000000-0000-0000-0000-00000000000b', 'v0.13 team: nobody signs with another name');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select accept_invite('team131');
select pg_temp.check((select role::text || manager::text from library_members where library_id = '11111111-1111-1111-1111-11111111131a') = 'viewerfalse', 'v0.13 team: a team member with no areas is never a manager or an editor, and sees only their own membership');
select pg_temp.check((select count(*) from libraries where id = '11111111-1111-1111-1111-11111111131a') = 1, 'v0.13 team: a team member sees that the library exists');
select pg_temp.check((select count(*) from library_people('11111111-1111-1111-1111-11111111131a')) = 3, 'v0.13 team: a team member knows the names');
create or replace function pg_temp.seen131() returns bigint language sql as $$
  select (select count(*) from videos where library_id = l) + (select count(*) from video_stats where library_id = l) + (select count(*) from products where library_id = l) + (select count(*) from accounts where library_id = l)
    + (select count(*) from pipeline_items where library_id = l) + (select count(*) from channels where library_id = l) + (select count(*) from tasks where library_id = l) + (select count(*) from activity where library_id = l)
    + (select count(*) from invites where library_id = l) from (select '11111111-1111-1111-1111-11111111131a'::uuid l) x $$;
select pg_temp.check(pg_temp.seen131() = 0, 'v0.13 team: with no areas and no tasks a team member sees nothing');
select pg_temp.refused($$insert into products (library_id, name) values ('11111111-1111-1111-1111-11111111131a', 'x')$$, 'v0.13 team: a team member adding to an area that is off');
select pg_temp.refused($$insert into pipeline_items (library_id, title) values ('11111111-1111-1111-1111-11111111131a', 'x')$$, 'v0.13 team: a team member adding an idea');
update library_members set areas = null, role = 'editor' where user_id = auth.uid() and library_id = '11111111-1111-1111-1111-11111111131a';
select pg_temp.check((select areas from library_members where library_id = '11111111-1111-1111-1111-11111111131a') = '{}', 'v0.13 team: nobody widens their own access');
select pg_temp.refused($$insert into tasks (library_id, title, assignee_id) values ('11111111-1111-1111-1111-11111111131a', 'x', '00000000-0000-0000-0000-00000000000c')$$, 'v0.13 team: a team member giving out tasks');
-- The manager gives a task
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
insert into tasks (id, library_id, item_id, step, title, assignee_id, due) values ('66666666-6666-6666-6666-66666666131a', '11111111-1111-1111-1111-11111111131a', '99999999-9999-9999-9999-99999999131a', 'edit', 'Edit it', '00000000-0000-0000-0000-00000000000c', current_date);
select pg_temp.refused($$insert into tasks (library_id, title, assignee_id) values ('11111111-1111-1111-1111-11111111131a', 'x', '00000000-0000-0000-0000-00000000000d')$$, 'v0.13 team: a task for someone outside the library');
select pg_temp.refused($$insert into tasks (library_id, title, assignee_id, link) values ('11111111-1111-1111-1111-11111111131a', 'x', '00000000-0000-0000-0000-00000000000c', 'javascript:alert(1)')$$, 'v0.13 team: a task link that is not a web address');
select pg_temp.refused($$select submit_task('66666666-6666-6666-6666-66666666131a', 'https://example.com/a', null)$$, 'v0.13 team: handing in someone else''s task');
update library_members set paused = true where user_id = '00000000-0000-0000-0000-00000000000c' and library_id = '11111111-1111-1111-1111-11111111131a';
delete from library_members where user_id = '00000000-0000-0000-0000-00000000000c' and library_id = '11111111-1111-1111-1111-11111111131a';
select pg_temp.check((select not paused from library_members where user_id = '00000000-0000-0000-0000-00000000000c' and library_id = '11111111-1111-1111-1111-11111111131a'), 'v0.13 team: a manager neither pauses nor removes people');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select pg_temp.check((select string_agg(title, ',') from pipeline_items where library_id = '11111111-1111-1111-1111-11111111131a') = 'Given idea', 'v0.13 team: the idea behind a task is visible, the others are not');
select pg_temp.check((select string_agg(name, ',') from products where library_id = '11111111-1111-1111-1111-11111111131a') = 'Made-up lamp', 'v0.13 team: and its product');
update tasks set status = 'done' where id = '66666666-6666-6666-6666-66666666131a';
select pg_temp.check((select status from tasks where id = '66666666-6666-6666-6666-66666666131a') = 'todo', 'v0.13 team: nobody approves by editing the row');
select pg_temp.refused($$select review_task('66666666-6666-6666-6666-66666666131a', true, null)$$, 'v0.13 team: approving one''s own work without being a manager');
select pg_temp.refused($$select submit_task('66666666-6666-6666-6666-66666666131a', '', ' ')$$, 'v0.13 team: handing in nothing');
select pg_temp.refused($$select submit_task('66666666-6666-6666-6666-66666666131a', 'javascript:alert(1)', null)$$, 'v0.13 team: handing in something that is not a web link');
select submit_task('66666666-6666-6666-6666-66666666131a', 'https://example.com/cut-1', 'First cut');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select pg_temp.refused($$select review_task('66666666-6666-6666-6666-66666666131a', false, '')$$, 'v0.13 team: sending work back without saying why');
select review_task('66666666-6666-6666-6666-66666666131a', false, 'Faster start');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select pg_temp.check((select status || sent_back || feedback from tasks where id = '66666666-6666-6666-6666-66666666131a') = 'changes1Faster start', 'v0.13 team: the person reads what to change');
select submit_task('66666666-6666-6666-6666-66666666131a', 'https://example.com/cut-2', null);
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select review_task('66666666-6666-6666-6666-66666666131a', true, null);
select review_task('66666666-6666-6666-6666-66666666131a', true, null);
select pg_temp.check((select work->'done' from pipeline_items where title = 'Given idea') = '["edit"]', 'v0.13 team: approving ticks the step once');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select pg_temp.refused($$select submit_task('66666666-6666-6666-6666-66666666131a', 'https://example.com/late', null)$$, 'v0.13 team: handing in again after approval');
-- Areas, one at a time (only the owner sets them)
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select pg_temp.refused($$update library_members set areas = '{everything}' where user_id = '00000000-0000-0000-0000-00000000000c' and library_id = '11111111-1111-1111-1111-11111111131a'$$, 'v0.13 team: an unknown area');
update library_members set areas = '{ch:88888888-8888-8888-8888-88888888131a}' where user_id = '00000000-0000-0000-0000-00000000000c' and library_id = '11111111-1111-1111-1111-11111111131a';
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select pg_temp.check((select string_agg(name, ',') from channels where library_id = '11111111-1111-1111-1111-11111111131a') = 'One'
  and (select count(*) from pipeline_items where library_id = '11111111-1111-1111-1111-11111111131a') = 2, 'v0.13 team: one channel opens that channel and its ideas');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update library_members set areas = '{library}' where user_id = '00000000-0000-0000-0000-00000000000c' and library_id = '11111111-1111-1111-1111-11111111131a';
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select pg_temp.check((select count(*) from videos where library_id = '11111111-1111-1111-1111-11111111131a') = 1 and (select count(*) from video_stats where library_id = '11111111-1111-1111-1111-11111111131a') = 1
  and (select count(*) from accounts where library_id = '11111111-1111-1111-1111-11111111131a') = 1 and (select count(*) from products where name = 'Made-up cup') = 0, 'v0.13 team: seeing the Library opens videos, their numbers and creators, not the products');
update videos set title = 'changed' where library_id = '11111111-1111-1111-1111-11111111131a';
select pg_temp.check((select title from videos where library_id = '11111111-1111-1111-1111-11111111131a') = 'Owner video', 'v0.13 team: seeing is not changing');
select pg_temp.refused($$select save_link(jsonb_build_object('library_id', '11111111-1111-1111-1111-11111111131a', 'platform', 'tiktok', 'platform_id', '7413100000000000009', 'url', 'https://www.tiktok.com/@made.up/video/7413100000000000009'))$$, 'v0.13 team: saving with only a look at the Library');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update library_members set areas = '{library+,products+}' where user_id = '00000000-0000-0000-0000-00000000000c' and library_id = '11111111-1111-1111-1111-11111111131a';
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select save_link(jsonb_build_object('library_id', '11111111-1111-1111-1111-11111111131a', 'platform', 'tiktok', 'platform_id', '7413100000000000009', 'url', 'https://www.tiktok.com/@made.up/video/7413100000000000009'));
select save_video(jsonb_build_object('library_id', '11111111-1111-1111-1111-11111111131a', 'platform', 'tiktok', 'platform_id', '7413100000000000010', 'format', 'short',
  'url', 'https://www.tiktok.com/@made.new/video/7413100000000000010', 'title', 'Team video', 'author_handle', 'made.new', 'client_id', gen_random_uuid(), 'stats', jsonb_build_object('views', 5), 'tags', '[{"kind":"custom","name":"team"}]'::jsonb));
insert into products (library_id, name) values ('11111111-1111-1111-1111-11111111131a', 'Team product');
update videos set saved_by = auth.uid() where title = 'Owner video';
delete from videos where library_id = '11111111-1111-1111-1111-11111111131a';
delete from products where library_id = '11111111-1111-1111-1111-11111111131a';
select pg_temp.check((select string_agg(title, ',') from videos where library_id = '11111111-1111-1111-1111-11111111131a') = 'Owner video'
  and (select count(*) from products where name in ('Team product')) = 0 and (select count(*) from products where library_id = '11111111-1111-1111-1111-11111111131a') = 3, 'v0.13 team: a team member adds, and deletes only what they added');
select pg_temp.refused($$insert into pipeline_items (library_id, title) values ('11111111-1111-1111-1111-11111111131a', 'x')$$, 'v0.13 team: other areas stay closed');
-- Pausing
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update library_members set paused = true where user_id = '00000000-0000-0000-0000-00000000000c' and library_id = '11111111-1111-1111-1111-11111111131a';
select pg_temp.refused($$insert into tasks (library_id, title, assignee_id) values ('11111111-1111-1111-1111-11111111131a', 'x', '00000000-0000-0000-0000-00000000000c')$$, 'v0.13 team: a task for a paused person');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select pg_temp.check(pg_temp.seen131() = 0 and (select count(*) from libraries where id = '11111111-1111-1111-1111-11111111131a') = 0, 'v0.13 team: a paused person sees nothing, not even their tasks');
select pg_temp.check((select paused from library_members where library_id = '11111111-1111-1111-1111-11111111131a'), 'v0.13 team: but learns that they are paused');
do $$ begin
  perform save_link(jsonb_build_object('library_id', '11111111-1111-1111-1111-11111111131a', 'platform', 'tiktok', 'platform_id', '7413100000000000011', 'url', 'https://www.tiktok.com/@made.up/video/7413100000000000011'));
exception when others then null; end $$;
reset role;
select pg_temp.check((select count(*) from videos where library_id = '11111111-1111-1111-1111-11111111131a' and platform_id = '7413100000000000011') = 0, 'v0.13 team: a paused person''s phone saves nothing here');
update library_members set paused = false, areas = null, role = 'viewer' where user_id = '00000000-0000-0000-0000-00000000000c' and library_id = '11111111-1111-1111-1111-11111111131a';
set role authenticated;
select pg_temp.check((select count(*) from products where library_id = '11111111-1111-1111-1111-11111111131a') = 3, 'v0.13 team: back as a viewer, everything shows again');
select pg_temp.refused($$insert into products (library_id, name) values ('11111111-1111-1111-1111-11111111131a', 'x')$$, 'v0.13 team: a viewer still adds nothing');
reset role;
delete from libraries where id = '11111111-1111-1111-1111-11111111131a';

-- ---------- 0.14.0: growth, honest 7-day numbers, what a product earns ----------
insert into libraries (id, name, owner_id) values ('11111111-1111-1111-1111-1111111114a0', 'Growth', '00000000-0000-0000-0000-00000000000a') on conflict do nothing;
insert into library_members (library_id, user_id, role) values ('11111111-1111-1111-1111-1111111114a0', '00000000-0000-0000-0000-00000000000a', 'owner') on conflict do nothing;
insert into accounts (id, library_id, platform, handle, url, tracked) values ('00000000-0000-0000-0014-000000000001', '11111111-1111-1111-1111-1111111114a0', 'youtube', 'UCmadeupgrowth0000000001', 'https://www.youtube.com/channel/UCmadeupgrowth0000000001', true);
insert into account_snapshots (library_id, account_id, followers, total_views, taken_at, source) values
  ('11111111-1111-1111-1111-1111111114a0', '00000000-0000-0000-0014-000000000001', 100, 1000, now() - interval '7 days', 'api'),
  ('11111111-1111-1111-1111-1111111114a0', '00000000-0000-0000-0014-000000000001', 140, 1900, now() - interval '1 second', 'api'),
  ('11111111-1111-1111-1111-1111111114a0', '00000000-0000-0000-0014-000000000001', 150, 2000, now(), 'api');
select upsert_tracked_videos(jsonb_build_array(jsonb_build_object('library_id', '11111111-1111-1111-1111-1111111114a0', 'account_id', '00000000-0000-0000-0014-000000000001', 'platform', 'youtube', 'platform_id', 'madeupG0001',
  'format', 'long', 'url', 'https://www.youtube.com/watch?v=madeupG0001', 'title', 'Made up', 'duration_s', 412, 'stats', jsonb_build_object('views', 500))));
select pg_temp.check((select duration_s from videos where platform_id = 'madeupG0001') = 412, 'v0.14: the daily run keeps how long a video is');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select pg_temp.check((select gained from video_momentum('11111111-1111-1111-1111-1111111114a0', 7)) is null and (select views from video_momentum('11111111-1111-1111-1111-1111111114a0', 7)) = 500, 'v0.14: a video read once has no "gained", not 0');
select pg_temp.check(jsonb_array_length(account_history('11111111-1111-1111-1111-1111111114a0', 90)->'00000000-0000-0000-0014-000000000001') = 2
  and account_history('11111111-1111-1111-1111-1111111114a0', 90)->'00000000-0000-0000-0014-000000000001'->1->>1 = '150', 'v0.14: history has one reading a day, the last one');
insert into products (library_id, name, price, cost, shipping, fee_pct, stage, offers) values ('11111111-1111-1111-1111-1111111114a0', 'Made-up lamp', 30, 8, 4, 10, 'testing', '[{"kind":"supplier","name":"Made-up supplier","price":8}]');
select pg_temp.refused($$update products set stage = 'maybe' where name = 'Made-up lamp'$$, 'v0.14: an unknown product stage');
select pg_temp.refused($$update products set cost = -1 where name = 'Made-up lamp'$$, 'v0.14: a cost below zero');
select pg_temp.refused($$update products set offers = '{}' where name = 'Made-up lamp'$$, 'v0.14: prices that are not a list');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select pg_temp.check(account_history('11111111-1111-1111-1111-1111111114a0', 90) = '{}'::jsonb, 'v0.14: an outsider sees no history');
reset role;
delete from libraries where id = '11111111-1111-1111-1111-1111111114a0';

-- ---------- 0.19.0: more apps, and Competitors from a phone ----------
insert into libraries (id, name, owner_id) values ('11111111-1111-1111-1111-1111111119a0', 'More apps', '00000000-0000-0000-0000-00000000000a') on conflict do nothing;
insert into library_members (library_id, user_id, role) values ('11111111-1111-1111-1111-1111111119a0', '00000000-0000-0000-0000-00000000000a', 'owner') on conflict do nothing;
select pg_temp.check((select bool_and(save_link_core('00000000-0000-0000-0000-00000000000a', jsonb_build_object('library_id', '11111111-1111-1111-1111-1111111119a0', 'platform', x, 'platform_id', repeat('Ab3_', 20), 'url', 'https://example.com/v'))->>'status' = 'saved')
  from unnest(array['douyin','kuaishou','xiaohongshu','bilibili','weibo','facebook','x','pinterest','snapchat','likee']) x), 'v0.19: the ten new sites save');
select pg_temp.check(track_account_core('00000000-0000-0000-0000-00000000000a', '{"library_id":"11111111-1111-1111-1111-1111111119a0","platform":"tiktok","handle":"made.up.kitchen","url":"https://www.tiktok.com/@made.up.kitchen"}')->>'status' = 'added'
  and (select tracked from accounts where library_id = '11111111-1111-1111-1111-1111111119a0' and handle = 'made.up.kitchen'), 'v0.19: a creator is added to Competitors');
select pg_temp.check(track_account_core('00000000-0000-0000-0000-00000000000a', '{"library_id":"11111111-1111-1111-1111-1111111119a0","platform":"tiktok","handle":"Made.Up.Kitchen","url":"https://www.tiktok.com/@made.up.kitchen"}')->>'status' = 'exists'
  and (select count(*) from accounts where library_id = '11111111-1111-1111-1111-1111111119a0' and platform = 'tiktok') = 1, 'v0.19: twice is one creator, whatever the letters');
insert into library_members (library_id, user_id, role, areas) values ('11111111-1111-1111-1111-1111111119a0', '00000000-0000-0000-0000-00000000000c', 'viewer', '{library+}') on conflict do nothing;
create or replace function pg_temp.adds190() returns boolean language plpgsql as $$ begin
  return track_account_core('00000000-0000-0000-0000-00000000000c', '{"library_id":"11111111-1111-1111-1111-1111111119a0","platform":"x","handle":"made_up","url":"https://x.com/made_up"}')->>'library_id' = '11111111-1111-1111-1111-1111111119a0';
exception when others then return false; end $$;
select pg_temp.check(not pg_temp.adds190(), 'v0.19: a team member without Competitors adds none here');
update library_members set areas = '{competitors+}' where user_id = '00000000-0000-0000-0000-00000000000c' and library_id = '11111111-1111-1111-1111-1111111119a0';
select pg_temp.check(pg_temp.adds190(), 'v0.19: with it, they do');
update library_members set paused = true where user_id = '00000000-0000-0000-0000-00000000000c' and library_id = '11111111-1111-1111-1111-1111111119a0';
select pg_temp.check(not pg_temp.adds190(), 'v0.19: nor while paused');
select pg_temp.check((select ok from closed190), 'v0.19: only the server may save or add in a person''s name');
delete from libraries where id = '11111111-1111-1111-1111-1111111119a0';

select 'ALL ROLE TESTS PASSED' as result;

