-- Optional shared cache for public research data only.
create table if not exists public.diffin_research_cache (
  cache_key text primary key,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.diffin_research_cache enable row level security;
revoke all on public.diffin_research_cache from anon, authenticated;
grant select, insert, update, delete on public.diffin_research_cache to service_role;
