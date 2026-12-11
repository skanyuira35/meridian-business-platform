
-- MERIDIAN
-- Stage 1.1: Database permission hardening

begin;

-- Keep internal security helpers outside the exposed public API schema.
create schema if not exists private;

revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-- Internal membership check used by RLS policies.
create or replace function private.has_business_role(
  p_business_id uuid,
  p_roles text[]
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.business_memberships as bm
    where bm.business_id = p_business_id
      and bm.user_id = (select auth.uid())
      and bm.role = any(p_roles)
  );
$$;

revoke all on function private.has_business_role(uuid, text[])
  from public, anon, authenticated;

grant execute on function private.has_business_role(uuid, text[])
  to authenticated;

-- Update policies to use the private helper.
drop policy if exists "Business members can read their businesses"
  on public.businesses;

create policy "Business members can read their businesses"
on public.businesses
for select
to authenticated
using (
  private.has_business_role(
    id,
    array['owner', 'admin', 'manager', 'accountant', 'staff']::text[]
  )
);

drop policy if exists "Owners and admins can update business details"
  on public.businesses;

create policy "Owners and admins can update business details"
on public.businesses
for update
to authenticated
using (
  private.has_business_role(
    id,
    array['owner', 'admin']::text[]
  )
)
with check (
  private.has_business_role(
    id,
    array['owner', 'admin']::text[]
  )
);

drop policy if exists "Business members can read their memberships"
  on public.business_memberships;

create policy "Business members can read their memberships"
on public.business_memberships
for select
to authenticated
using (
  private.has_business_role(
    business_id,
    array['owner', 'admin', 'manager', 'accountant', 'staff']::text[]
  )
);

drop policy if exists "Owners and admins can read ownership history"
  on public.business_ownership_history;

create policy "Owners and admins can read ownership history"
on public.business_ownership_history
for select
to authenticated
using (
  private.has_business_role(
    business_id,
    array['owner', 'admin']::text[]
  )
);

-- Remove the old helper from the public API schema.
revoke all on function public.has_business_role(uuid, text[])
  from public, anon, authenticated;

drop function public.has_business_role(uuid, text[]);

-- Supabase's automatic RLS event-trigger function is not a client RPC.
-- Removing client execution permission does not remove its event trigger.
revoke all on function public.rls_auto_enable()
  from public, anon, authenticated;

-- Add indexes for foreign-key lookup performance.
create index if not exists business_memberships_invited_by_idx
  on public.business_memberships (invited_by)
  where invited_by is not null;

create index if not exists businesses_created_by_idx
  on public.businesses (created_by);

commit;
