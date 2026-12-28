\set ON_ERROR_STOP 0
grant usage on schema public to authenticated;
grant all on all tables in schema public to authenticated;
grant usage on all sequences in schema public to authenticated;
grant execute on all functions in schema public to authenticated;
-- made-up test users
insert into auth.users values ('00000000-0000-0000-0000-00000000000a'),('00000000-0000-0000-0000-00000000000b'),('00000000-0000-0000-0000-00000000000c'),('00000000-0000-0000-0000-00000000000d');
insert into profiles values ('00000000-0000-0000-0000-00000000000a','Owner A'),('00000000-0000-0000-0000-00000000000b','Editor B'),('00000000-0000-0000-0000-00000000000c','Viewer C'),('00000000-0000-0000-0000-00000000000d','Outsider D');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
insert into libraries (id, name, owner_id) values ('11111111-1111-1111-1111-111111111111','Test library','00000000-0000-0000-0000-00000000000a');
insert into invites (code, library_id, role, created_by) values ('edit1','11111111-1111-1111-1111-111111111111','editor','00000000-0000-0000-0000-00000000000a'),('view1','11111111-1111-1111-1111-111111111111','viewer','00000000-0000-0000-0000-00000000000a');
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select accept_invite('edit1') is not null as b_joined;
select save_video('{"library_id":"11111111-1111-1111-1111-111111111111","platform":"tiktok","platform_id":"v1","format":"short","url":"https://example.com/v1","caption":"test","client_id":"22222222-2222-2222-2222-222222222222","stats":{"views":1000},"tags":[{"kind":"hook","name":"question"}]}') is not null as b_saved;
select save_video('{"library_id":"11111111-1111-1111-1111-111111111111","platform":"tiktok","platform_id":"v1","format":"short","url":"https://example.com/v1","client_id":"33333333-3333-3333-3333-333333333333","stats":{"views":1500}}') is not null as b_resave_same_video;
select count(*) as videos_after_resave from videos;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
select accept_invite('view1') is not null as c_joined;
select count(*) as c_can_read_videos from videos;
select save_video('{"library_id":"11111111-1111-1111-1111-111111111111","platform":"youtube","platform_id":"y1","format":"long","url":"https://example.com/y1","client_id":"44444444-4444-4444-4444-444444444444"}') as c_save_should_fail;
insert into comments (library_id, video_id, user_id, body) select library_id, id, '00000000-0000-0000-0000-00000000000c', 'nice hook' from videos limit 1;
select count(*) as c_comment_ok from comments;
update library_members set role='owner' where user_id = '00000000-0000-0000-0000-00000000000c';
select role as c_role_after_self_promote from library_members where user_id='00000000-0000-0000-0000-00000000000c';
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
delete from library_members where user_id = '00000000-0000-0000-0000-00000000000c';
select count(*) as members_after_editor_remove_try from library_members;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000d';
select count(*) as d_sees_videos from videos;
select count(*) as d_sees_libraries from libraries;
select accept_invite('edit1') as d_reuse_invite_should_fail;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
-- outlier test: 6 peer posts at 1000 views and one at 5000, linked to one account
insert into accounts (id, library_id, platform, handle, url) values ('55555555-5555-5555-5555-555555555555','11111111-1111-1111-1111-111111111111','tiktok','@test','https://example.com/@test');
do $$ declare i int; vid uuid; begin
  for i in 1..6 loop
    vid := save_video(jsonb_build_object('library_id','11111111-1111-1111-1111-111111111111','platform','tiktok','platform_id','p'||i,'format','short','url','https://example.com/p'||i,'client_id',gen_random_uuid(),'stats',jsonb_build_object('views',1000)));
    update videos set account_id='55555555-5555-5555-5555-555555555555', published_at=now()-(i||' days')::interval where id=vid;
  end loop;
  vid := save_video(jsonb_build_object('library_id','11111111-1111-1111-1111-111111111111','platform','tiktok','platform_id','big','format','short','url','https://example.com/big','client_id',gen_random_uuid(),'stats',jsonb_build_object('views',5000)));
  update videos set account_id='55555555-5555-5555-5555-555555555555', published_at=now() where id=vid;
end $$;
select round(outlier_ratio(id),2) as big_ratio from videos where platform_id='big';
