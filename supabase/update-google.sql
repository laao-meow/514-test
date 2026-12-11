-- Run once in Supabase (SQL Editor -> New query -> paste -> Run) so Google stays connected
-- (used by the google-token Edge Function). Safe to run again; changes nothing else.
create table if not exists public.google_tokens (
  user_id uuid primary key references auth.users (id) on delete cascade,
  client_id text not null,
  refresh_token text not null,
  updated_at timestamptz not null default now()
);
-- Private: row level security on with no policies, so only the Edge Function (service key) can read it.
alter table public.google_tokens enable row level security;
revoke all on public.google_tokens from anon, authenticated;
-- Newer Supabase projects don't give the Edge Function's role access to new tables automatically.
grant select, insert, update, delete on public.google_tokens to service_role;
