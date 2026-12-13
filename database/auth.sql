-- Run in the Supabase SQL editor. Only the server's service role needs access.
begin;
create table if not exists public.queueless_users (
  id text primary key,
  phone text unique not null,
  profile jsonb not null
);
create table if not exists public.queueless_sessions (
  sid text primary key,
  user_id text not null references public.queueless_users(id) on delete cascade,
  expires_at bigint not null
);
create index if not exists queueless_sessions_expiry on public.queueless_sessions(expires_at);
alter table public.queueless_users enable row level security;
alter table public.queueless_sessions enable row level security;
revoke all on public.queueless_users, public.queueless_sessions from public, anon, authenticated;
grant select, insert, update, delete on public.queueless_users, public.queueless_sessions to service_role;
commit;
