-- Neptune AI only. These tables are deliberately separate from Neptune Wallet.
-- Apply this migration to the existing Supabase project before enabling chat sync
-- or guest usage enforcement in the Worker.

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

create table if not exists public.neptune_guest_usage (
  guest_key text primary key check (length(guest_key) between 32 and 128),
  window_started_at timestamptz not null default now(),
  request_count integer not null default 0 check (request_count >= 0),
  updated_at timestamptz not null default now()
);

create index if not exists neptune_guest_usage_updated_idx
  on public.neptune_guest_usage (updated_at);

alter table public.neptune_guest_usage enable row level security;
revoke all on table public.neptune_guest_usage from anon, authenticated;
grant select, insert, update, delete on public.neptune_guest_usage to service_role;

-- Atomic server-side guest quota consumption (15 requests per rolling 7-day window).
create or replace function public.neptune_consume_guest_request(
  p_guest_key text,
  p_limit integer default 15
)
returns table(allowed boolean, remaining integer, reset_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_started timestamptz;
  v_count integer;
begin
  if p_guest_key is null or length(p_guest_key) < 32 or length(p_guest_key) > 128
     or p_limit < 1 or p_limit > 100 then
    raise exception 'Invalid guest usage parameters';
  end if;

  insert into public.neptune_guest_usage
    (guest_key, window_started_at, request_count, updated_at)
  values (p_guest_key, now(), 1, now())
  on conflict (guest_key) do update
    set window_started_at = case
          when public.neptune_guest_usage.window_started_at <= now() - interval '7 days' then now()
          else public.neptune_guest_usage.window_started_at end,
        request_count = case
          when public.neptune_guest_usage.window_started_at <= now() - interval '7 days' then 1
          else public.neptune_guest_usage.request_count + 1 end,
        updated_at = now()
  returning neptune_guest_usage.window_started_at,
            neptune_guest_usage.request_count
  into v_started, v_count;

  return query
    select (v_count <= p_limit),
           greatest(0, p_limit - v_count),
           v_started + interval '7 days';
end;
$$;

revoke all on function public.neptune_consume_guest_request(text, integer)
  from public, anon, authenticated;
grant execute on function public.neptune_consume_guest_request(text, integer)
  to service_role;
