-- Live updates for the web app's other pages (row-level security still applies to every change event)
alter publication supabase_realtime add table video_stats, folders, products, accounts, account_snapshots, library_members;
