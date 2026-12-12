
create table public.purchase_plans (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete restrict,
  plan_number text not null,
  status text not null default 'draft',
  planned_for_date date,
  currency_code text not null,
  notes text,
  created_by uuid not null default auth.uid() references auth.users(id) on delete restrict,
  approved_by uuid references auth.users(id) on delete restrict,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint purchase_plans_business_id_id_key unique (business_id, id),
  constraint purchase_plans_business_number_key unique (business_id, plan_number),
  constraint purchase_plans_number_check check (char_length(btrim(plan_number)) between 1 and 40),
  constraint purchase_plans_status_check check (status in ('draft','approved','rejected','cancelled')),
  constraint purchase_plans_currency_check check (currency_code ~ '^[A-Z]{3}$'),
  constraint purchase_plans_notes_check check (notes is null or char_length(notes) <= 3000),
  constraint purchase_plans_approval_check check (
    (status = 'approved' and approved_by is not null and approved_at is not null)
    or (status <> 'approved' and approved_by is null and approved_at is null)
  )
);

create table public.purchase_plan_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  purchase_plan_id uuid not null,
  catalog_item_id uuid not null,
  product_name_snapshot text not null,
  sku_snapshot text,
  unit_label_snapshot text not null,
  quantity_planned numeric(20,4) not null,
  estimated_unit_cost_minor bigint,
  notes text,
  created_at timestamptz not null default now(),
  constraint purchase_plan_items_business_id_id_key unique (business_id, id),
  constraint purchase_plan_items_plan_fk foreign key (business_id, purchase_plan_id)
    references public.purchase_plans(business_id, id) on delete restrict,
  constraint purchase_plan_items_catalog_fk foreign key (business_id, catalog_item_id)
    references public.catalog_items(business_id, id) on delete restrict,
  constraint purchase_plan_items_product_unique unique (business_id, purchase_plan_id, catalog_item_id),
  constraint purchase_plan_items_name_check check (char_length(btrim(product_name_snapshot)) between 1 and 160),
  constraint purchase_plan_items_sku_check check (sku_snapshot is null or char_length(sku_snapshot) <= 80),
  constraint purchase_plan_items_unit_check check (char_length(btrim(unit_label_snapshot)) between 1 and 40),
  constraint purchase_plan_items_quantity_check check (quantity_planned > 0),
  constraint purchase_plan_items_cost_check check (estimated_unit_cost_minor is null or estimated_unit_cost_minor >= 0),
  constraint purchase_plan_items_notes_check check (notes is null or char_length(notes) <= 1000)
);

create table public.purchase_orders (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete restrict,
  supplier_contact_id uuid not null,
  source_plan_id uuid,
  order_number text not null,
  status text not null default 'draft',
  order_date date not null default current_date,
  expected_delivery_date date,
  currency_code text not null,
  subtotal_minor bigint not null default 0,
  tax_minor bigint not null default 0,
  total_minor bigint not null default 0,
  notes text,
  created_by uuid not null default auth.uid() references auth.users(id) on delete restrict,
  approved_by uuid references auth.users(id) on delete restrict,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint purchase_orders_business_id_id_key unique (business_id, id),
  constraint purchase_orders_business_number_key unique (business_id, order_number),
  constraint purchase_orders_supplier_fk foreign key (business_id, supplier_contact_id)
    references public.business_contacts(business_id, id) on delete restrict,
  constraint purchase_orders_source_plan_fk foreign key (business_id, source_plan_id)
    references public.purchase_plans(business_id, id) on delete restrict,
  constraint purchase_orders_number_check check (char_length(btrim(order_number)) between 1 and 40),
  constraint purchase_orders_status_check check (status in ('draft','submitted','approved','partially_received','received','cancelled')),
  constraint purchase_orders_currency_check check (currency_code ~ '^[A-Z]{3}$'),
  constraint purchase_orders_amounts_check check (subtotal_minor >= 0 and tax_minor >= 0 and total_minor >= 0 and total_minor = subtotal_minor + tax_minor),
  constraint purchase_orders_notes_check check (notes is null or char_length(notes) <= 3000),
  constraint purchase_orders_dates_check check (expected_delivery_date is null or expected_delivery_date >= order_date),
  constraint purchase_orders_approval_check check (
    (status in ('approved','partially_received','received') and approved_by is not null and approved_at is not null)
    or (status in ('draft','submitted','cancelled') and approved_by is null and approved_at is null)
  )
);

create table public.purchase_order_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  purchase_order_id uuid not null,
  catalog_item_id uuid not null,
  product_name_snapshot text not null,
  sku_snapshot text,
  unit_label_snapshot text not null,
  quantity_ordered numeric(20,4) not null,
  quantity_received numeric(20,4) not null default 0,
  unit_cost_minor bigint not null,
  line_total_minor bigint not null,
  created_at timestamptz not null default now(),
  constraint purchase_order_items_business_id_id_key unique (business_id, id),
  constraint purchase_order_items_order_line_key unique (business_id, purchase_order_id, id),
  constraint purchase_order_items_product_unique unique (business_id, purchase_order_id, catalog_item_id),
  constraint purchase_order_items_order_fk foreign key (business_id, purchase_order_id)
    references public.purchase_orders(business_id, id) on delete restrict,
  constraint purchase_order_items_catalog_fk foreign key (business_id, catalog_item_id)
    references public.catalog_items(business_id, id) on delete restrict,
  constraint purchase_order_items_name_check check (char_length(btrim(product_name_snapshot)) between 1 and 160),
  constraint purchase_order_items_sku_check check (sku_snapshot is null or char_length(sku_snapshot) <= 80),
  constraint purchase_order_items_unit_check check (char_length(btrim(unit_label_snapshot)) between 1 and 40),
  constraint purchase_order_items_quantity_check check (quantity_ordered > 0 and quantity_received >= 0 and quantity_received <= quantity_ordered),
  constraint purchase_order_items_cost_check check (unit_cost_minor >= 0 and line_total_minor >= 0)
);

create table public.purchase_receipts (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  purchase_order_id uuid not null,
  receipt_number text not null,
  received_at timestamptz not null default now(),
  notes text,
  received_by uuid not null default auth.uid() references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint purchase_receipts_business_id_id_key unique (business_id, id),
  constraint purchase_receipts_business_number_key unique (business_id, receipt_number),
  constraint purchase_receipts_order_fk foreign key (business_id, purchase_order_id)
    references public.purchase_orders(business_id, id) on delete restrict,
  constraint purchase_receipts_number_check check (char_length(btrim(receipt_number)) between 1 and 40),
  constraint purchase_receipts_notes_check check (notes is null or char_length(notes) <= 3000)
);

create table public.purchase_receipt_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  purchase_receipt_id uuid not null,
  purchase_order_id uuid not null,
  purchase_order_item_id uuid not null,
  catalog_item_id uuid not null,
  quantity_received numeric(20,4) not null,
  unit_cost_minor bigint not null,
  inventory_movement_id uuid unique references public.inventory_movements(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint purchase_receipt_items_receipt_line_unique unique (business_id, purchase_receipt_id, purchase_order_item_id),
  constraint purchase_receipt_items_receipt_fk foreign key (business_id, purchase_receipt_id)
    references public.purchase_receipts(business_id, id) on delete restrict,
  constraint purchase_receipt_items_order_fk foreign key (business_id, purchase_order_id)
    references public.purchase_orders(business_id, id) on delete restrict,
  constraint purchase_receipt_items_order_item_fk foreign key (business_id, purchase_order_id, purchase_order_item_id)
    references public.purchase_order_items(business_id, purchase_order_id, id) on delete restrict,
  constraint purchase_receipt_items_catalog_fk foreign key (business_id, catalog_item_id)
    references public.catalog_items(business_id, id) on delete restrict,
  constraint purchase_receipt_items_quantity_check check (quantity_received > 0),
  constraint purchase_receipt_items_cost_check check (unit_cost_minor >= 0)
);

create index purchase_plans_business_status_date_idx
  on public.purchase_plans (business_id, status, planned_for_date desc);
create index purchase_plan_items_plan_idx
  on public.purchase_plan_items (business_id, purchase_plan_id);
create index purchase_orders_business_status_date_idx
  on public.purchase_orders (business_id, status, order_date desc);
create index purchase_orders_supplier_idx
  on public.purchase_orders (business_id, supplier_contact_id, order_date desc);
create index purchase_order_items_order_idx
  on public.purchase_order_items (business_id, purchase_order_id);
create index purchase_receipts_order_idx
  on public.purchase_receipts (business_id, purchase_order_id, received_at desc);
create index purchase_receipt_items_receipt_idx
  on public.purchase_receipt_items (business_id, purchase_receipt_id);

create or replace function private.touch_purchase_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  new.updated_at := now();
  return new;
end;
$function$;

create trigger purchase_plans_set_updated_at
before update on public.purchase_plans
for each row execute function private.touch_purchase_updated_at();

create trigger purchase_orders_set_updated_at
before update on public.purchase_orders
for each row execute function private.touch_purchase_updated_at();

alter table public.purchase_plans enable row level security;
alter table public.purchase_plan_items enable row level security;
alter table public.purchase_orders enable row level security;
alter table public.purchase_order_items enable row level security;
alter table public.purchase_receipts enable row level security;
alter table public.purchase_receipt_items enable row level security;

create policy purchase_plans_select_for_members
on public.purchase_plans for select to authenticated
using (private.has_business_role(business_id, array['owner','admin','manager','accountant','staff']::text[]));

create policy purchase_plan_items_select_for_members
on public.purchase_plan_items for select to authenticated
using (private.has_business_role(business_id, array['owner','admin','manager','accountant','staff']::text[]));

create policy purchase_orders_select_for_members
on public.purchase_orders for select to authenticated
using (private.has_business_role(business_id, array['owner','admin','manager','accountant','staff']::text[]));

create policy purchase_order_items_select_for_members
on public.purchase_order_items for select to authenticated
using (private.has_business_role(business_id, array['owner','admin','manager','accountant','staff']::text[]));

create policy purchase_receipts_select_for_members
on public.purchase_receipts for select to authenticated
using (private.has_business_role(business_id, array['owner','admin','manager','accountant','staff']::text[]));

create policy purchase_receipt_items_select_for_members
on public.purchase_receipt_items for select to authenticated
using (private.has_business_role(business_id, array['owner','admin','manager','accountant','staff']::text[]));

revoke all on table
  public.purchase_plans,
  public.purchase_plan_items,
  public.purchase_orders,
  public.purchase_order_items,
  public.purchase_receipts,
  public.purchase_receipt_items
from anon, authenticated;

grant select on table
  public.purchase_plans,
  public.purchase_plan_items,
  public.purchase_orders,
  public.purchase_order_items,
  public.purchase_receipts,
  public.purchase_receipt_items
to authenticated;

revoke all on function private.touch_purchase_updated_at() from public, anon, authenticated;
