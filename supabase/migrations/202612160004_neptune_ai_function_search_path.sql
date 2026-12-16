-- Harden Neptune AI privileged routines against search_path hijacking.
-- Every relation in these functions is already schema-qualified.
-- Keep execution restricted to service_role and postgres.
-- No Neptune Wallet functions or tables are modified.

alter function public.neptune_refresh_weekly_credits(uuid) set search_path = '';
alter function public.neptune_refund_credits(uuid, integer) set search_path = '';
alter function public.neptune_spend_credits(uuid, integer) set search_path = '';
alter function public.neptune_use_voice(uuid, integer) set search_path = '';
