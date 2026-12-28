-- Removes only the made-up TEST items and test channels added during the 0.9.x live check, in library "yt viral".
-- Keeps every video he saved himself (source = 'saved'), except the three test saves listed by platform id.
begin;
create temp table t_lib on commit drop as select id from libraries where name = 'yt viral';
create temp table t_acc on commit drop as
  select a.id from accounts a where a.library_id in (select id from t_lib)
    and (a.handle ilike '%mrbeast%' or coalesce(a.display_name, '') ilike '%mrbeast%' or a.handle ilike '%tiktokshop_us%');
-- tracked (not saved) videos of the test channels; their alerts, stats and links go with them
delete from videos where account_id in (select id from t_acc) and source = 'tracked';
-- the three test saves made during the check
delete from videos where library_id in (select id from t_lib) and platform_id in ('4ZDw4SczsWo', 'DhbkAWBhE8C', '7714957585455140110');
-- the test channels themselves (any video he saved keeps its row; its channel link becomes empty)
delete from accounts where id in (select id from t_acc);
delete from pipeline_items where library_id in (select id from t_lib) and title ilike 'TEST %';
delete from products where library_id in (select id from t_lib) and name ilike 'TEST %';
delete from tags where library_id in (select id from t_lib) and name ilike 'test %';
commit;
