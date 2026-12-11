-- Question Bank: sync storage. Paste this whole file into Supabase → SQL Editor → Run.
-- Safe to run again.

-- Every synced record (subjects, subcategories, questions, attempts, settings) is one row.
create sequence if not exists public.records_seq;

create table if not exists public.records (
  user_id    uuid    not null default auth.uid() references auth.users (id) on delete cascade,
  kind       text    not null check (kind in ('subjects', 'subcategories', 'questions', 'attempts', 'settings', 'events', 'reviews', 'cards', 'cardReviews')),
  id         text    not null,
  data       jsonb   not null,
  -- When the record was last changed on a device (ms since 1970). The newest change wins.
  updated_at bigint  not null,
  deleted    boolean not null default false,
  -- Increases on every write, so devices can ask "what changed since I last looked?"
  seq        bigint  not null default nextval('public.records_seq'),
  primary key (user_id, kind, id)
);
-- Databases made before Calendar / Spaced repetition: allow the newer kinds too.
alter table public.records drop constraint if exists records_kind_check;
alter table public.records add constraint records_kind_check check (kind in ('subjects', 'subcategories', 'questions', 'attempts', 'settings', 'events', 'reviews', 'cards', 'cardReviews'));
create index if not exists records_user_seq on public.records (user_id, seq);

grant select, insert, update, delete on public.records to authenticated;
grant usage on sequence public.records_seq to authenticated;

-- Only you can see or change your rows.
alter table public.records enable row level security;
drop policy if exists "own records" on public.records;
create policy "own records" on public.records for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Keep the newest change: ignore an update that is older than what's stored.
drop trigger if exists records_before_write on public.records;
drop function if exists public.records_before_write();
create function public.records_before_write() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.updated_at < old.updated_at then
    return null;
  end if;
  new.seq := nextval('public.records_seq');
  return new;
end
$$;
create trigger records_before_write before insert or update on public.records
  for each row execute function public.records_before_write();

-- Cropped question and mark scheme images, stored privately under your user id.
insert into storage.buckets (id, name, public) values ('images', 'images', false)
  on conflict (id) do nothing;

drop policy if exists "own images: read" on storage.objects;
drop policy if exists "own images: add" on storage.objects;
drop policy if exists "own images: change" on storage.objects;
drop policy if exists "own images: delete" on storage.objects;
create policy "own images: read" on storage.objects for select to authenticated
  using (bucket_id = 'images' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own images: add" on storage.objects for insert to authenticated
  with check (bucket_id = 'images' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own images: change" on storage.objects for update to authenticated
  using (bucket_id = 'images' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own images: delete" on storage.objects for delete to authenticated
  using (bucket_id = 'images' and (storage.foldername(name))[1] = (select auth.uid())::text);
