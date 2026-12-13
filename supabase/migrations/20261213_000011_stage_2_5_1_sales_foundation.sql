
-- Stage 2.5.1: Sales and receipts database foundation
-- Business-scoped sales, immutable item snapshots, and append-only payment records.
-- Controlled write operations will be added in the next sales operations migration.

create table public.sales (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete restrict,
  customer_contact_id uuid,
  sale_number text not null,
  receipt_number text,
  status text not null default 'draft'
    check (status in ('draft', 'completed', 'voided')),
  sale_date timestamptz not null default now(),
  currency_code text not null
    check (currency_code ~ '^[A-Z]{3}$'),
  subtotal_minor bigint not null default 0 check (subtotal_minor >= 0),
  discount_minor bigint not null default 0 check (discount_minor >= 0),
  tax_minor bigint not null default 0 check (tax_minor >= 0),
  total_minor bigint not null default 0 check (total_minor >= 0),
  amount_paid_minor bigint not null default 0 check (amount_paid_minor >= 0),
  notes text check (notes is null or char_length(notes) <= 2000),
  created_by uuid not null default auth.uid() references auth.users(id),
  completed_by uuid references auth.users(id),
  completed_at timestamptz,
  voided_by uuid references auth.users(id),
  voided_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint sales_business_id_id_unique unique (business_id, id),
  constraint sales_business_sale_number_unique unique (business_id, sale_number),
  constraint sales_business_receipt_number_unique unique (business_id, receipt_number),
  constraint sales_customer_same_business_fk
    foreign key (business_id, customer_contact_id)
    references public.business_contacts (business_id, id)
    on delete restrict,
  constraint sales_total_calculation_check
    check (total_minor = subtotal_minor - discount_minor + tax_minor),
  constraint sales_discount_within_subtotal_check
    check (discount_minor <= subtotal_minor),
  constraint sales_paid_not_over_total_check
    check (amount_paid_minor <= total_minor),
  constraint sales_completion_fields_check
    check (
      (status = 'draft' and completed_at is null and completed_by is null
        and receipt_number is null)
      or
      (status in ('completed', 'voided') and completed_at is not null
        and completed_by is not null and receipt_number is not null)
    ),
  constraint sales_void_fields_check
    check (
      (status <> 'voided' and voided_at is null and voided_by is null)
      or
      (status = 'voided' and voided_at is not null and voided_by is not null)
    )
);

comment on table public.sales is
  'Business-scoped sales header. Drafts do not affect inventory; completion and receipt issuance are controlled by database functions.';
comment on column public.sales.amount_paid_minor is
  'Cached total of append-only sale_payments in integer minor currency units.';
comment on column public.sales.receipt_number is
  'Unique per-business receipt number, assigned only when a sale is completed.';

create table public.sale_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  sale_id uuid not null,
  catalog_item_id uuid not null,
  item_type_snapshot text not null
    check (item_type_snapshot in ('product', 'service')),
  item_name_snapshot text not null
    check (char_length(btrim(item_name_snapshot)) between 1 and 160),
  sku_snapshot text,
  unit_label_snapshot text not null
    check (char_length(btrim(unit_label_snapshot)) between 1 and 40),
  quantity numeric(20,4) not null check (quantity > 0),
  unit_price_minor bigint not null check (unit_price_minor >= 0),
  line_subtotal_minor bigint not null check (line_subtotal_minor >= 0),
  line_discount_minor bigint not null default 0 check (line_discount_minor >= 0),
  line_tax_minor bigint not null default 0 check (line_tax_minor >= 0),
  line_total_minor bigint not null check (line_total_minor >= 0),
  created_at timestamptz not null default now(),

  constraint sale_items_sale_same_business_fk
    foreign key (business_id, sale_id)
    references public.sales (business_id, id)
    on delete restrict,
  constraint sale_items_catalog_same_business_fk
    foreign key (business_id, catalog_item_id)
    references public.catalog_items (business_id, id)
    on delete restrict,
  constraint sale_items_discount_within_subtotal_check
    check (line_discount_minor <= line_subtotal_minor),
  constraint sale_items_total_calculation_check
    check (line_total_minor = line_subtotal_minor - line_discount_minor + line_tax_minor),
  constraint sale_items_quantity_precision_check
    check (quantity = round(quantity, 4))
);

comment on table public.sale_items is
  'Sale line items preserve product/service names, SKU, unit and prices as sold, even if the catalogue later changes.';

create table public.sale_payments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  sale_id uuid not null,
  amount_minor bigint not null check (amount_minor > 0),
  payment_method text not null
    check (payment_method in ('cash', 'mobile_money', 'card', 'bank_transfer', 'other')),
  reference text check (reference is null or char_length(reference) <= 160),
  notes text check (notes is null or char_length(notes) <= 1000),
  received_by uuid not null default auth.uid() references auth.users(id),
  received_at timestamptz not null default now(),
  created_at timestamptz not null default now(),

  constraint sale_payments_sale_same_business_fk
    foreign key (business_id, sale_id)
    references public.sales (business_id, id)
    on delete restrict
);

comment on table public.sale_payments is
  'Append-only payment records for completed sales. Records payment method and amount but does not process external payments.';

create index sales_business_status_date_idx
  on public.sales (business_id, status, sale_date desc);
create index sales_business_customer_date_idx
  on public.sales (business_id, customer_contact_id, sale_date desc);
create index sales_business_created_idx
  on public.sales (business_id, created_at desc);
create index sale_items_business_sale_idx
  on public.sale_items (business_id, sale_id);
create index sale_items_business_catalog_idx
  on public.sale_items (business_id, catalog_item_id);
create index sale_payments_business_sale_idx
  on public.sale_payments (business_id, sale_id, received_at desc);

alter table public.sales enable row level security;
alter table public.sale_items enable row level security;
alter table public.sale_payments enable row level security;

create policy "Business members can view sales"
  on public.sales for select to authenticated
  using (
    (select private.has_business_role(
      business_id,
      array['owner', 'admin', 'manager', 'accountant', 'staff']::text[]
    ))
  );

create policy "Business members can view sale items"
  on public.sale_items for select to authenticated
  using (
    (select private.has_business_role(
      business_id,
      array['owner', 'admin', 'manager', 'accountant', 'staff']::text[]
    ))
  );

create policy "Business members can view sale payments"
  on public.sale_payments for select to authenticated
  using (
    (select private.has_business_role(
      business_id,
      array['owner', 'admin', 'manager', 'accountant', 'staff']::text[]
    ))
  );

revoke all on public.sales from anon, authenticated;
revoke all on public.sale_items from anon, authenticated;
revoke all on public.sale_payments from anon, authenticated;

grant select on public.sales to authenticated;
grant select on public.sale_items to authenticated;
grant select on public.sale_payments to authenticated;
