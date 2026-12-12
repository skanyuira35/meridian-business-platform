
-- SENA KREST MAVEN (SKM)
-- Stage 2.1: Products and Services Catalogue
-- PostgreSQL 17 / Supabase
--
-- Creates business-scoped catalogue categories and items.
-- No existing Stage 1 tables or records are modified.

begin;

-- =========================================================
-- 1. CATALOGUE CATEGORIES
-- =========================================================

create table public.catalog_categories (
  id uuid primary key default gen_random_uuid(),

  business_id uuid not null
    references public.businesses(id) on delete restrict,

  item_type text not null
    check (item_type in ('product', 'service')),

  name text not null
    check (char_length(btrim(name)) between 1 and 100),

  description text
    check (description is null or char_length(description) <= 1000),

  is_active boolean not null default true,

  created_by uuid not null
    default auth.uid()
    references auth.users(id) on delete restrict,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  -- Supports a composite foreign key from catalogue items.
  unique (business_id, id, item_type)
);

create unique index catalog_categories_name_unique_idx
  on public.catalog_categories (
    business_id,
    item_type,
    lower(btrim(name))
  );

create index catalog_categories_business_active_idx
  on public.catalog_categories (business_id, is_active);


-- =========================================================
-- 2. PRODUCTS AND SERVICES
-- =========================================================

create table public.catalog_items (
  id uuid primary key default gen_random_uuid(),

  business_id uuid not null
    references public.businesses(id) on delete restrict,

  item_type text not null
    check (item_type in ('product', 'service')),

  category_id uuid,

  name text not null
    check (char_length(btrim(name)) between 1 and 160),

  description text
    check (description is null or char_length(description) <= 3000),

  sku text
    check (
      sku is null
      or char_length(btrim(sku)) between 1 and 80
    ),

  barcode text
    check (
      barcode is null
      or char_length(btrim(barcode)) between 1 and 120
    ),

  unit_label text not null default 'unit'
    check (char_length(btrim(unit_label)) between 1 and 40),

  -- Integer minor units in the business currency.
  -- Cost is optional when it is unknown or not applicable.
  purchase_price_minor bigint
    check (purchase_price_minor is null or purchase_price_minor >= 0),

  selling_price_minor bigint not null
    check (selling_price_minor >= 0),

  is_active boolean not null default true,

  created_by uuid not null
    default auth.uid()
    references auth.users(id) on delete restrict,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  -- A category must belong to the same business and item type.
  constraint catalog_items_category_same_business_type_fk
    foreign key (business_id, category_id, item_type)
    references public.catalog_categories (business_id, id, item_type)
    on delete restrict,

  -- Supports safe same-business references from future modules.
  unique (business_id, id)
);

-- SKU values are unique within each business, ignoring case.
create unique index catalog_items_sku_unique_idx
  on public.catalog_items (business_id, lower(btrim(sku)))
  where sku is not null;

-- Barcodes are unique within each business.
create unique index catalog_items_barcode_unique_idx
  on public.catalog_items (business_id, lower(btrim(barcode)))
  where barcode is not null;

create index catalog_items_business_active_idx
  on public.catalog_items (business_id, is_active);

create index catalog_items_category_idx
  on public.catalog_items (business_id, category_id)
  where category_id is not null;


-- =========================================================
-- 3. UPDATED_AT TRIGGERS
-- =========================================================

create trigger catalog_categories_set_updated_at
before update on public.catalog_categories
for each row
execute function public.set_updated_at();

create trigger catalog_items_set_updated_at
before update on public.catalog_items
for each row
execute function public.set_updated_at();


-- =========================================================
-- 4. ROW LEVEL SECURITY
-- =========================================================

alter table public.catalog_categories enable row level security;
alter table public.catalog_items enable row level security;


-- Categories: all business members can read.
create policy "catalog_categories_select_for_members"
on public.catalog_categories
for select
to authenticated
using (
  private.has_business_role(
    business_id,
    array['owner', 'admin', 'manager', 'accountant', 'staff']::text[]
  )
);

-- Categories: owners, admins and managers can create.
create policy "catalog_categories_insert_for_managers"
on public.catalog_categories
for insert
to authenticated
with check (
  created_by = (select auth.uid())
  and private.has_business_role(
    business_id,
    array['owner', 'admin', 'manager']::text[]
  )
);

-- Categories: owners, admins and managers can update.
create policy "catalog_categories_update_for_managers"
on public.catalog_categories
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


-- Catalogue items: all business members can read.
create policy "catalog_items_select_for_members"
on public.catalog_items
for select
to authenticated
using (
  private.has_business_role(
    business_id,
    array['owner', 'admin', 'manager', 'accountant', 'staff']::text[]
  )
);

-- Catalogue items: owners, admins and managers can create.
create policy "catalog_items_insert_for_managers"
on public.catalog_items
for insert
to authenticated
with check (
  created_by = (select auth.uid())
  and private.has_business_role(
    business_id,
    array['owner', 'admin', 'manager']::text[]
  )
);

-- Catalogue items: owners, admins and managers can update.
create policy "catalog_items_update_for_managers"
on public.catalog_items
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


-- =========================================================
-- 5. EXPLICIT TABLE PRIVILEGES
-- =========================================================

revoke all on table
  public.catalog_categories,
  public.catalog_items
from public, anon, authenticated;

-- All authenticated business members can read.
grant select on table
  public.catalog_categories,
  public.catalog_items
to authenticated;

-- Only authorized members can create records through RLS.
grant insert (
  business_id,
  item_type,
  name,
  description
)
on public.catalog_categories
to authenticated;

grant insert (
  business_id,
  item_type,
  category_id,
  name,
  description,
  sku,
  barcode,
  unit_label,
  purchase_price_minor,
  selling_price_minor
)
on public.catalog_items
to authenticated;

-- Restrict updates to editable fields.
-- IDs, business ownership, item type and creator remain protected.
grant update (
  name,
  description,
  is_active
)
on public.catalog_categories
to authenticated;

grant update (
  name,
  description,
  category_id,
  sku,
  barcode,
  unit_label,
  purchase_price_minor,
  selling_price_minor,
  is_active
)
on public.catalog_items
to authenticated;


-- =========================================================
-- 6. DOCUMENTATION
-- =========================================================

comment on table public.catalog_categories is
  'Business-scoped categories for products and services.';

comment on table public.catalog_items is
  'Business-scoped products and services catalogue. Monetary values are integer minor units in the owning business currency.';

comment on column public.catalog_items.purchase_price_minor is
  'Optional purchase cost in integer minor units. Null means unknown or not applicable.';

comment on column public.catalog_items.selling_price_minor is
  'Selling price in integer minor units using the owning business currency.';

comment on column public.catalog_items.is_active is
  'Inactive catalogue entries are archived from normal selection without deleting historical references.';

commit;
  
