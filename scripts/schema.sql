-- The tables lib/db.ts creates on first use (DATABASE_URL). Kept here for reference.
create table if not exists diffin_sessions (
  id uuid primary key,
  owner text not null,
  title text not null,
  concept text,
  query jsonb,
  card jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists diffin_sessions_owner on diffin_sessions (owner, updated_at desc);
create table if not exists diffin_messages (
  id bigserial primary key,
  session_id uuid not null references diffin_sessions (id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  created_at timestamptz not null default now()
);
create index if not exists diffin_messages_session on diffin_messages (session_id, id);
create table if not exists diffin_research_cache (
  cache_key text primary key,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);
