-- Run once in Supabase (SQL Editor -> New query -> paste -> Run) so Calendar events and
-- spaced repetition topics can sync. Safe to run again.
alter table public.records drop constraint if exists records_kind_check;
alter table public.records add constraint records_kind_check check (kind in ('subjects', 'subcategories', 'questions', 'attempts', 'settings', 'events', 'reviews'));
