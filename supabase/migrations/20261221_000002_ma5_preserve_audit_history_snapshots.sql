-- Keep audit snapshots immutable even when a location or auth user is later removed.
-- Snapshot labels and actor identifiers are historical facts, not live foreign-key relationships.
alter table public.business_activity_logs
  drop constraint if exists business_activity_logs_location_id_fkey;
alter table public.business_activity_logs
  drop constraint if exists business_activity_logs_actor_user_id_fkey;
