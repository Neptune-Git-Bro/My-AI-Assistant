-- Neptune AI cloud chat storage. This is separate from Neptune Wallet.
create table if not exists public.neptune_chats (
  user_id uuid not null references auth.users(id) on delete cascade,
  chat_id text not null check (length(chat_id) between 1 and 100),
  title text not null default 'New chat' check (length(title) <= 200),
  workspace_id text,
  messages jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  primary key (user_id, chat_id),
  constraint neptune_chats_messages_array check (jsonb_typeof(messages) = 'array'),
  constraint neptune_chats_messages_size check (pg_column_size(messages) <= 524288)
);
create index if not exists neptune_chats_user_updated_idx
  on public.neptune_chats (user_id, updated_at desc);
alter table public.neptune_chats enable row level security;
revoke all on table public.neptune_chats from anon, authenticated;
grant select, insert, update, delete on public.neptune_chats to service_role;
