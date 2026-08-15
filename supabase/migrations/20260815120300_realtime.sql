-- Enable Realtime for activity feed (no leakage: RLS still applies to subscriptions)
alter publication supabase_realtime add table public.activities;
alter publication supabase_realtime add table public.inbox_items;
