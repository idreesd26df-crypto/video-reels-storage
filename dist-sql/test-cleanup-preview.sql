-- Read-only: lists the made-up TEST items and test channels from the 0.9.x live check (library "yt viral")
with lib as (select id from libraries where name = 'yt viral')
select 'channel' as kind, a.platform::text as platform, a.handle as name,
       (select count(*) from videos v where v.account_id = a.id and v.source = 'tracked') as tracked_videos,
       (select count(*) from videos v where v.account_id = a.id and v.source = 'saved') as saved_videos,
       (select count(*) from alerts al join videos v on v.id = al.video_id where v.account_id = a.id) as alerts
from accounts a where a.library_id in (select id from lib) and (a.handle ilike '%mrbeast%' or coalesce(a.display_name, '') ilike '%mrbeast%' or a.handle ilike '%tiktokshop_us%')
union all
select 'test save', v.platform::text, v.platform_id || ' ' || left(coalesce(v.title, ''), 40), null, null, null
from videos v where v.library_id in (select id from lib) and v.platform_id in ('4ZDw4SczsWo', 'DhbkAWBhE8C', '7714957585455140110')
union all
select 'pipeline', '', left(title, 60), null, null, null from pipeline_items where library_id in (select id from lib) and title ilike 'TEST %'
union all
select 'product', '', left(name, 60), null, null, null from products where library_id in (select id from lib) and name ilike 'TEST %'
union all
select 'tag', '', name, null, null, null from tags where library_id in (select id from lib) and name ilike 'test %';
