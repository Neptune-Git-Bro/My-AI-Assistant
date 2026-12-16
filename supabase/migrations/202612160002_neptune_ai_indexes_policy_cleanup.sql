-- Neptune AI-only query indexes and duplicate policy cleanup.
-- No Neptune Wallet tables, functions, policies, or data are modified.

create index if not exists neptune_messages_session_id_idx
  on public.neptune_messages (session_id);
create index if not exists neptune_messages_user_id_idx
  on public.neptune_messages (user_id);
create index if not exists neptune_personas_user_id_idx
  on public.neptune_personas (user_id);
create index if not exists neptune_prompts_user_id_idx
  on public.neptune_prompts (user_id);
create index if not exists neptune_sessions_persona_id_idx
  on public.neptune_sessions (persona_id);
create index if not exists neptune_sessions_user_id_idx
  on public.neptune_sessions (user_id);
create index if not exists neptune_sessions_workspace_id_idx
  on public.neptune_sessions (workspace_id);
create index if not exists neptune_workspaces_user_id_idx
  on public.neptune_workspaces (user_id);

drop policy if exists "neptune own read" on public.neptune_profiles;
