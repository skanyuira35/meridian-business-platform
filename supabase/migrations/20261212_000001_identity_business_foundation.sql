
-- MERIDIAN
-- Stage 1: Identity and Business Foundation
-- PostgreSQL 17 / Supabase

begin;

-- =========================================================
-- 1. TABLES
-- =========================================================

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  avatar_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.businesses (
  id uuid primary key default gen_random_uuid(),
  name text not null
    check (length(btrim(name)) between 1 and 160),
  business_type text not null
    check (business_type in (
      'retail',
      'salon',
      'restaurant',
      'services',
      'wholesale',
      'other'
    )),
  country_code text not null
    check (country_code ~ '^[A-Z]{2}$'),
  currency_code text not null
    check (currency_code ~ '^[A-Z]{3}$'),
  timezone text not null
    check (length(btrim(timezone)) > 0),
  created_by uuid not null
    references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);

create table public.business_memberships (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null
    references public.businesses(id) on delete restrict,
  user_id uuid not null
    references public.profiles(id) on delete restrict,
  role text not null
    check (role in (
      'owner',
      'admin',
      'manager',
      'accountant',
      'staff'
    )),
  invited_by uuid
    references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  unique (business_id, user_id)
);

-- A business can have no more than one owner.
-- Business creation and ownership transfer functions maintain
-- the requirement that each business has one current owner.
create unique index business_memberships_one_owner_per_business
  on public.business_memberships (business_id)
  where role = 'owner';

create index business_memberships_user_id_idx
  on public.business_memberships (user_id);

create table public.business_ownership_history (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null
    references public.businesses(id) on delete restrict,

  -- These UUIDs are historical identity snapshots.
  -- They intentionally have no profile foreign keys so that
  -- historical records survive account deletion in a future
  -- controlled account-deletion workflow.
  previous_owner_id uuid not null,
  new_owner_id uuid not null,
  transferred_by uuid not null,
  transferred_at timestamptz not null default now(),

  check (previous_owner_id <> new_owner_id)
);

create index business_ownership_history_business_id_idx
  on public.business_ownership_history (business_id);

-- =========================================================
-- 2. UPDATED_AT TRIGGER
-- =========================================================

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger profiles_set_updated_at
before update on public.profiles
for each row
execute function public.set_updated_at();

create trigger businesses_set_updated_at
before update on public.businesses
for each row
execute function public.set_updated_at();

create trigger memberships_set_updated_at
before update on public.business_memberships
for each row
execute function public.set_updated_at();

-- Protect important business identity and provenance fields.
create or replace function public.protect_business_identity()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.id is distinct from old.id
     or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at
     or new.archived_at is distinct from old.archived_at then
    raise exception 'Protected business fields cannot be changed directly.';
  end if;

  return new;
end;
$$;

create trigger businesses_protect_identity
before update on public.businesses
for each row
execute function public.protect_business_identity();

-- =========================================================
-- 3. AUTOMATIC PROFILE CREATION ON SIGNUP
-- =========================================================

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    nullif(
      btrim(
        coalesce(
          new.raw_user_meta_data ->> 'display_name',
          new.raw_user_meta_data ->> 'full_name'
        )
      ),
      ''
    )
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

create trigger on_auth_user_created
after insert on auth.users
for each row
execute function public.handle_new_user();

-- =========================================================
-- 4. MEMBERSHIP SECURITY HELPER
-- =========================================================

create or replace function public.has_business_role(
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

-- =========================================================
-- 5. CREATE BUSINESS RPC
-- =========================================================

create or replace function public.create_business(
  p_name text,
  p_business_type text,
  p_country_code text,
  p_currency_code text,
  p_timezone text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_business_id uuid;
  v_name text;
  v_business_type text;
  v_country_code text;
  v_currency_code text;
  v_timezone text;
begin
  v_user_id := auth.uid();

  if v_user_id is null then
    raise exception 'Authentication is required.';
  end if;

  v_name := btrim(coalesce(p_name, ''));
  v_business_type := lower(btrim(coalesce(p_business_type, '')));
  v_country_code := upper(btrim(coalesce(p_country_code, '')));
  v_currency_code := upper(btrim(coalesce(p_currency_code, '')));
  v_timezone := btrim(coalesce(p_timezone, ''));

  if length(v_name) < 1 or length(v_name) > 160 then
    raise exception 'Business name must contain between 1 and 160 characters.';
  end if;

  if v_business_type not in (
    'retail',
    'salon',
    'restaurant',
    'services',
    'wholesale',
    'other'
  ) then
    raise exception 'Unsupported business type.';
  end if;

  if v_country_code !~ '^[A-Z]{2}$' then
    raise exception 'Country code must be a two-letter ISO code.';
  end if;

  if v_currency_code !~ '^[A-Z]{3}$' then
    raise exception 'Currency code must be a three-letter ISO code.';
  end if;

  if not exists (
    select 1
    from pg_catalog.pg_timezone_names
    where name = v_timezone
  ) then
    raise exception 'Invalid or unsupported IANA timezone.';
  end if;

  -- Normally created by the auth signup trigger.
  -- This also safely handles a missing profile.
  insert into public.profiles (id)
  values (v_user_id)
  on conflict (id) do nothing;

  insert into public.businesses (
    name,
    business_type,
    country_code,
    currency_code,
    timezone,
    created_by
  )
  values (
    v_name,
    v_business_type,
    v_country_code,
    v_currency_code,
    v_timezone,
    v_user_id
  )
  returning id into v_business_id;

  -- The creator becomes the first and only owner.
  insert into public.business_memberships (
    business_id,
    user_id,
    role
  )
  values (
    v_business_id,
    v_user_id,
    'owner'
  );

  return v_business_id;
end;
$$;

-- =========================================================
-- 6. TRANSFER BUSINESS OWNERSHIP RPC
-- =========================================================

create or replace function public.transfer_business_ownership(
  p_business_id uuid,
  p_new_owner_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_current_owner_id uuid;
  v_business_archived_at timestamptz;
begin
  v_current_owner_id := auth.uid();

  if v_current_owner_id is null then
    raise exception 'Authentication is required.';
  end if;

  if p_new_owner_id is null
     or p_new_owner_id = v_current_owner_id then
    raise exception 'Choose another existing business member as the new owner.';
  end if;

  -- Serialize transfers for this business.
  select b.archived_at
  into v_business_archived_at
  from public.businesses as b
  where b.id = p_business_id
  for update;

  if not found then
    raise exception 'Business not found.';
  end if;

  if v_business_archived_at is not null then
    raise exception 'Ownership of an archived business cannot be transferred.';
  end if;

  -- Only the current owner may transfer ownership.
  if not exists (
    select 1
    from public.business_memberships as bm
    where bm.business_id = p_business_id
      and bm.user_id = v_current_owner_id
      and bm.role = 'owner'
  ) then
    raise exception 'Only the current owner can transfer ownership.';
  end if;

  -- The new owner must already be a member.
  if not exists (
    select 1
    from public.business_memberships as bm
    where bm.business_id = p_business_id
      and bm.user_id = p_new_owner_id
  ) then
    raise exception 'The new owner must already be a member of this business.';
  end if;

  -- Demote the current owner first to satisfy the unique owner index.
  update public.business_memberships
  set role = 'admin'
  where business_id = p_business_id
    and user_id = v_current_owner_id
    and role = 'owner';

  update public.business_memberships
  set role = 'owner'
  where business_id = p_business_id
    and user_id = p_new_owner_id;

  insert into public.business_ownership_history (
    business_id,
    previous_owner_id,
    new_owner_id,
    transferred_by
  )
  values (
    p_business_id,
    v_current_owner_id,
    p_new_owner_id,
    v_current_owner_id
  );
end;
$$;

-- =========================================================
-- 7. ENABLE ROW LEVEL SECURITY
-- =========================================================

alter table public.profiles enable row level security;
alter table public.businesses enable row level security;
alter table public.business_memberships enable row level security;
alter table public.business_ownership_history enable row level security;

-- =========================================================
-- 8. RLS POLICIES
-- =========================================================

create policy "Users can read their own profile"
on public.profiles
for select
to authenticated
using (id = (select auth.uid()));

create policy "Users can update their own profile"
on public.profiles
for update
to authenticated
using (id = (select auth.uid()))
with check (id = (select auth.uid()));

create policy "Business members can read their businesses"
on public.businesses
for select
to authenticated
using (
  public.has_business_role(
    id,
    array['owner', 'admin', 'manager', 'accountant', 'staff']::text[]
  )
);

create policy "Owners and admins can update business details"
on public.businesses
for update
to authenticated
using (
  public.has_business_role(
    id,
    array['owner', 'admin']::text[]
  )
)
with check (
  public.has_business_role(
    id,
    array['owner', 'admin']::text[]
  )
);

create policy "Business members can read their memberships"
on public.business_memberships
for select
to authenticated
using (
  public.has_business_role(
    business_id,
    array['owner', 'admin', 'manager', 'accountant', 'staff']::text[]
  )
);

create policy "Owners and admins can read ownership history"
on public.business_ownership_history
for select
to authenticated
using (
  public.has_business_role(
    business_id,
    array['owner', 'admin']::text[]
  )
);

-- There are deliberately no direct client INSERT, DELETE, or
-- role UPDATE policies for memberships or ownership history.
-- Controlled functions handle business creation and ownership transfer.

-- =========================================================
-- 9. EXPLICIT DATABASE PRIVILEGES
-- =========================================================

grant usage on schema public to authenticated;

revoke all on table
  public.profiles,
  public.businesses,
  public.business_memberships,
  public.business_ownership_history
from anon, authenticated;

grant select on public.profiles to authenticated;
grant update (display_name, avatar_path)
  on public.profiles to authenticated;

grant select on public.businesses to authenticated;
grant update (
  name,
  business_type,
  country_code,
  currency_code,
  timezone
)
  on public.businesses to authenticated;

grant select on public.business_memberships to authenticated;
grant select on public.business_ownership_history to authenticated;

-- No direct client access to internal trigger/helper functions.
revoke all on function public.set_updated_at()
  from public, anon, authenticated;

revoke all on function public.protect_business_identity()
  from public, anon, authenticated;

revoke all on function public.handle_new_user()
  from public, anon, authenticated;

revoke all on function public.has_business_role(uuid, text[])
  from public, anon, authenticated;

-- Only authenticated users may call these controlled RPCs.
revoke all on function public.create_business(text, text, text, text, text)
  from public, anon, authenticated;

grant execute on function public.create_business(text, text, text, text, text)
  to authenticated;

revoke all on function public.transfer_business_ownership(uuid, uuid)
  from public, anon, authenticated;

grant execute on function public.transfer_business_ownership(uuid, uuid)
  to authenticated;

grant execute on function public.has_business_role(uuid, text[])
  to authenticated;

-- =========================================================
-- 10. DOCUMENTATION
-- =========================================================

comment on table public.profiles is
  'Application profile linked one-to-one with a Supabase Auth user.';

comment on table public.businesses is
  'Tenant root. Every business-owned record in future stages must reference business_id.';

comment on table public.business_memberships is
  'Links users to businesses and assigns one of five membership roles.';

comment on table public.business_ownership_history is
  'Historical record of completed business ownership transfers.';

comment on column public.businesses.created_by is
  'Original creator of the business; does not change when ownership transfers.';

comment on column public.businesses.archived_at is
  'Reserved for controlled business archiving; not directly editable by clients.';

commit;
  
