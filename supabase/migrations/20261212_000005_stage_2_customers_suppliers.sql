
-- SENA KREST MAVEN (SKM)
-- Stage 2.2: Customers and Suppliers
-- PostgreSQL 17 / Supabase
--
-- One contact register supports customer-only, supplier-only,
-- and organisations/people that are both.
-- No existing tables or records are modified.

begin;

create table public.business_contacts (
  id uuid primary key default gen_random_uuid(),

  business_id uuid not null
    references public.businesses(id) on delete restrict,

  contact_type text not null default 'individual'
    check (contact_type in ('individual', 'company')),

  name text not null
    check (char_length(btrim(name)) between 1 and 180),

  contact_person text
    check (contact_person is null or char_length(contact_person) <= 160),

  is_customer boolean not null default false,
  is_supplier boolean not null default false,

  phone text
    check (phone is null or char_length(btrim(phone)) between 1 and 40),

  alternate_phone text
    check (alternate_phone is null or char_length(btrim(alternate_phone)) between 1 and 40),

  email text
    check (email is null or char_length(btrim(email)) <= 254),

  address_line1 text
    check (address_line1 is null or char_length(address_line1) <= 200),

  address_line2 text
    check (address_line2 is null or char_length(address_line2) <= 200),

  city text
    check (city is null or char_length(city) <= 100),

  region text
    check (region is null or char_length(region) <= 100),

  postal_code text
    check (postal_code is null or char_length(postal_code) <= 30),

  country_code text
    check (country_code is null or country_code ~ '^[A-Z]{2}$'),

  tax_identifier text
    check (tax_identifier is null or char_length(btrim(tax_identifier)) <= 100),

  notes text
    check (notes is null or char_length(notes) <= 3000),

  is_active boolean not null default true,

  created_by uuid not null
    default auth.uid()
    references auth.users(id) on delete restrict,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint business_contacts_has_role_check
    check (is_customer or is_supplier),

  unique (business_id, id)
);

create index business_contacts_business_active_idx
  on public.business_contacts (business_id, is_active);

create index business_contacts_business_name_idx
  on public.business_contacts (business_id, lower(btrim(name)));

create index business_contacts_business_phone_idx
  on public.business_contacts (business_id, phone)
  where phone is not null;

create trigger business_contacts_set_updated_at
before update on public.business_contacts
for each row
execute function public.set_updated_at();

alter table public.business_contacts enable row level security;

create policy "business_contacts_select_for_members"
on public.business_contacts
for select
to authenticated
using (
  private.has_business_role(
    business_id,
    array['owner', 'admin', 'manager', 'accountant', 'staff']::text[]
  )
);

create policy "business_contacts_insert_for_managers"
on public.business_contacts
for insert
to authenticated
with check (
  created_by = (select auth.uid())
  and private.has_business_role(
    business_id,
    array['owner', 'admin', 'manager']::text[]
  )
);

create policy "business_contacts_update_for_managers"
on public.business_contacts
for update
to authenticated
using (
  private.has_business_role(
    business_id,
    array['owner', 'admin', 'manager']::text[]
  )
)
with check (
  private.has_business_role(
    business_id,
    array['owner', 'admin', 'manager']::text[]
  )
);

revoke all on table public.business_contacts
from public, anon, authenticated;

grant select on table public.business_contacts
to authenticated;

grant insert (
  business_id,
  contact_type,
  name,
  contact_person,
  is_customer,
  is_supplier,
  phone,
  alternate_phone,
  email,
  address_line1,
  address_line2,
  city,
  region,
  postal_code,
  country_code,
  tax_identifier,
  notes
)
on public.business_contacts
to authenticated;

grant update (
  contact_type,
  name,
  contact_person,
  is_customer,
  is_supplier,
  phone,
  alternate_phone,
  email,
  address_line1,
  address_line2,
  city,
  region,
  postal_code,
  country_code,
  tax_identifier,
  notes,
  is_active
)
on public.business_contacts
to authenticated;

comment on table public.business_contacts is
  'Unified business-scoped register for customers, suppliers, and contacts that are both. Archived records are retained for future transaction history.';

comment on column public.business_contacts.is_customer is
  'True when this contact buys goods or services from the business.';

comment on column public.business_contacts.is_supplier is
  'True when this contact supplies goods or services to the business.';

comment on column public.business_contacts.tax_identifier is
  'Optional tax identifier, such as a national tax registration number.';

commit;
