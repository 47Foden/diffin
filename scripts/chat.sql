-- Chat sessions and messages for "이 카드에 대해 질문하기". Run once in the Supabase SQL editor.
-- Only the server (service role) reads and writes; a browser is identified by a random owner ID.
create table if not exists public.diffin_chat_sessions (
  id uuid primary key default gen_random_uuid(),
  owner text not null,
  title text not null,
  concept text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists diffin_chat_sessions_owner on public.diffin_chat_sessions (owner, updated_at desc);
create table if not exists public.diffin_chat_messages (
  id bigint generated always as identity primary key,
  session_id uuid not null references public.diffin_chat_sessions (id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  created_at timestamptz not null default now()
);
create index if not exists diffin_chat_messages_session on public.diffin_chat_messages (session_id, id);
alter table public.diffin_chat_sessions enable row level security;
alter table public.diffin_chat_messages enable row level security;
revoke all on public.diffin_chat_sessions from anon, authenticated;
revoke all on public.diffin_chat_messages from anon, authenticated;
grant select, insert, update, delete on public.diffin_chat_sessions to service_role;
grant select, insert, update, delete on public.diffin_chat_messages to service_role;
