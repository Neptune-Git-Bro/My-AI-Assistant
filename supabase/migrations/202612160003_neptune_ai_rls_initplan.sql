-- Optimize Neptune AI RLS policies only.
-- Use a statement-stable auth.uid() lookup and scope policies to signed-in users.
-- This does not change Neptune Wallet policies or grants.

drop policy if exists "Users manage own messages" on public.neptune_messages;
create policy "Users manage own messages"
  on public.neptune_messages for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users manage own personas" on public.neptune_personas;
create policy "Users manage own personas"
  on public.neptune_personas for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can insert own neptune profile" on public.neptune_profiles;
create policy "Users can insert own neptune profile"
  on public.neptune_profiles for insert to authenticated
  with check ((select auth.uid()) = id);

drop policy if exists "Users can update own neptune profile" on public.neptune_profiles;
create policy "Users can update own neptune profile"
  on public.neptune_profiles for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

drop policy if exists "Users can view own neptune profile" on public.neptune_profiles;
create policy "Users can view own neptune profile"
  on public.neptune_profiles for select to authenticated
  using ((select auth.uid()) = id);

drop policy if exists "Users manage own prompts" on public.neptune_prompts;
create policy "Users manage own prompts"
  on public.neptune_prompts for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users manage own sessions" on public.neptune_sessions;
create policy "Users manage own sessions"
  on public.neptune_sessions for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "neptune voice own read" on public.neptune_voice_usage;
create policy "neptune voice own read"
  on public.neptune_voice_usage for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users manage own workspaces" on public.neptune_workspaces;
create policy "Users manage own workspaces"
  on public.neptune_workspaces for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
