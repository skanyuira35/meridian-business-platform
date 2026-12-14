-- Stage 2.9: Supplier invoices, payables and supplier account ledger.
-- Supplier liabilities are recorded from supplier invoices, not purchase orders.
-- Payments are append-only and balances are derived from invoice/payment records.

create table public.supplier_invoices (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete restrict,
  supplier_contact_id uuid not null,
  purchase_order_id uuid,
  invoice_number text not null,
  invoice_date date not null,
  due_date date,
  currency_code text not null,
  subtotal_minor bigint not null,
  tax_minor bigint not null default 0,
  total_minor bigint not null,
  amount_paid_minor bigint not null default 0,
  status text not null default 'open',
  notes text,
  created_by uuid not null default auth.uid() references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint supplier_invoices_business_id_id_key unique (business_id, id),
  constraint supplier_invoices_supplier_fk foreign key (business_id, supplier_contact_id)
    references public.business_contacts(business_id, id) on delete restrict,
  constraint supplier_invoices_purchase_order_fk foreign key (business_id, purchase_order_id)
    references public.purchase_orders(business_id, id) on delete restrict,
  constraint supplier_invoices_number_key unique (business_id, supplier_contact_id, invoice_number),
  constraint supplier_invoices_number_check check (char_length(btrim(invoice_number)) between 1 and 80),
  constraint supplier_invoices_currency_check check (currency_code ~ '^[A-Z]{3}$'),
  constraint supplier_invoices_amounts_check check (
    subtotal_minor >= 0 and tax_minor >= 0 and total_minor > 0
    and total_minor = subtotal_minor + tax_minor
    and amount_paid_minor >= 0 and amount_paid_minor <= total_minor
  ),
  constraint supplier_invoices_status_check check (status in ('open','partially_paid','paid')),
  constraint supplier_invoices_paid_status_check check (
    (amount_paid_minor = 0 and status = 'open')
    or (amount_paid_minor > 0 and amount_paid_minor < total_minor and status = 'partially_paid')
    or (amount_paid_minor = total_minor and status = 'paid')
  ),
  constraint supplier_invoices_dates_check check (due_date is null or due_date >= invoice_date),
  constraint supplier_invoices_notes_check check (notes is null or char_length(notes) <= 3000)
);

create table public.supplier_invoice_payments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  supplier_invoice_id uuid not null,
  amount_minor bigint not null,
  payment_method text not null,
  reference text,
  notes text,
  paid_at timestamptz not null default now(),
  paid_by uuid not null default auth.uid() references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint supplier_invoice_payments_invoice_fk foreign key (business_id, supplier_invoice_id)
    references public.supplier_invoices(business_id, id) on delete restrict,
  constraint supplier_invoice_payments_amount_check check (amount_minor > 0),
  constraint supplier_invoice_payments_method_check check (
    payment_method in ('cash','mobile_money','card','bank_transfer','other')
  ),
  constraint supplier_invoice_payments_reference_check check (reference is null or char_length(reference) <= 160),
  constraint supplier_invoice_payments_notes_check check (notes is null or char_length(notes) <= 1000)
);

create index supplier_invoices_business_status_due_idx
  on public.supplier_invoices (business_id, status, due_date);
create index supplier_invoices_supplier_date_idx
  on public.supplier_invoices (business_id, supplier_contact_id, invoice_date desc);
create index supplier_invoice_payments_invoice_date_idx
  on public.supplier_invoice_payments (business_id, supplier_invoice_id, paid_at desc);

create or replace function private.touch_supplier_invoice_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$function$;

create trigger supplier_invoices_set_updated_at
before update on public.supplier_invoices
for each row execute function private.touch_supplier_invoice_updated_at();

alter table public.supplier_invoices enable row level security;
alter table public.supplier_invoice_payments enable row level security;

create policy supplier_invoices_select_for_members
on public.supplier_invoices for select to authenticated
using (private.has_business_role(business_id, array['owner','admin','manager','accountant','staff']::text[]));

create policy supplier_invoice_payments_select_for_members
on public.supplier_invoice_payments for select to authenticated
using (private.has_business_role(business_id, array['owner','admin','manager','accountant','staff']::text[]));

revoke all on table public.supplier_invoices, public.supplier_invoice_payments
from public, anon, authenticated;
grant select on table public.supplier_invoices, public.supplier_invoice_payments
to authenticated;

create or replace function private.create_supplier_invoice(
  p_business_id uuid,
  p_supplier_contact_id uuid,
  p_invoice_number text,
  p_invoice_date date,
  p_due_date date,
  p_subtotal_minor bigint,
  p_tax_minor bigint,
  p_purchase_order_id uuid default null,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := (select auth.uid());
  v_role text;
  v_currency text;
  v_invoice_id uuid;
  v_total numeric;
begin
  if v_user_id is null then
    raise exception 'Authentication is required.';
  end if;

  select bm.role into v_role
  from public.business_memberships as bm
  where bm.business_id = p_business_id and bm.user_id = v_user_id;

  if v_role is null or v_role not in ('owner','admin','manager','accountant') then
    raise exception 'You do not have permission to create supplier invoices for this business.';
  end if;

  if p_invoice_number is null or char_length(btrim(p_invoice_number)) not between 1 and 80 then
    raise exception 'Invoice number must contain between 1 and 80 characters.';
  end if;

  if p_invoice_date is null then
    raise exception 'Invoice date is required.';
  end if;

  if p_due_date is not null and p_due_date < p_invoice_date then
    raise exception 'Due date cannot be earlier than invoice date.';
  end if;

  if p_subtotal_minor is null or p_subtotal_minor < 0
    or p_tax_minor is null or p_tax_minor < 0 then
    raise exception 'Invoice subtotal and tax cannot be negative.';
  end if;

  v_total := p_subtotal_minor::numeric + p_tax_minor::numeric;
  if v_total <= 0 or v_total > 9223372036854775807::numeric then
    raise exception 'Invoice total must be greater than zero and within the supported amount.';
  end if;

  if p_notes is not null and char_length(p_notes) > 3000 then
    raise exception 'Invoice notes cannot exceed 3000 characters.';
  end if;

  select b.currency_code into v_currency
  from public.businesses as b
  where b.id = p_business_id and b.archived_at is null;

  if not found then
    raise exception 'Business not found or archived.';
  end if;

  if not exists (
    select 1 from public.business_contacts as c
    where c.id = p_supplier_contact_id
      and c.business_id = p_business_id
      and c.is_supplier = true
      and c.is_active = true
  ) then
    raise exception 'Select an active supplier registered in this business.';
  end if;

  if p_purchase_order_id is not null and not exists (
    select 1 from public.purchase_orders as po
    where po.id = p_purchase_order_id
      and po.business_id = p_business_id
      and po.supplier_contact_id = p_supplier_contact_id
      and po.status in ('partially_received','received')
  ) then
    raise exception 'The linked purchase order must belong to this supplier and contain received goods.';
  end if;

  insert into public.supplier_invoices (
    business_id, supplier_contact_id, purchase_order_id,
    invoice_number, invoice_date, due_date, currency_code,
    subtotal_minor, tax_minor, total_minor, amount_paid_minor,
    status, notes, created_by
  )
  values (
    p_business_id, p_supplier_contact_id, p_purchase_order_id,
    btrim(p_invoice_number), p_invoice_date, p_due_date, v_currency,
    p_subtotal_minor, p_tax_minor, v_total::bigint, 0,
    'open', nullif(btrim(p_notes), ''), v_user_id
  )
  returning id into v_invoice_id;

  return v_invoice_id;
end;
$function$;

create or replace function public.create_supplier_invoice(
  p_business_id uuid,
  p_supplier_contact_id uuid,
  p_invoice_number text,
  p_invoice_date date,
  p_due_date date,
  p_subtotal_minor bigint,
  p_tax_minor bigint,
  p_purchase_order_id uuid default null,
  p_notes text default null
)
returns uuid
language sql
security invoker
set search_path = ''
as $function$
  select private.create_supplier_invoice(
    p_business_id, p_supplier_contact_id, p_invoice_number,
    p_invoice_date, p_due_date, p_subtotal_minor, p_tax_minor,
    p_purchase_order_id, p_notes
  );
$function$;

create or replace function private.record_supplier_invoice_payment(
  p_business_id uuid,
  p_invoice_id uuid,
  p_amount_minor bigint,
  p_payment_method text,
  p_reference text default null,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := (select auth.uid());
  v_role text;
  v_total bigint;
  v_paid bigint;
  v_payment_id uuid;
begin
  if v_user_id is null then
    raise exception 'Authentication is required.';
  end if;

  select bm.role into v_role
  from public.business_memberships as bm
  where bm.business_id = p_business_id and bm.user_id = v_user_id;

  if v_role is null or v_role not in ('owner','admin','manager','accountant') then
    raise exception 'You do not have permission to record supplier payments for this business.';
  end if;

  if p_amount_minor is null or p_amount_minor <= 0 then
    raise exception 'Payment amount must be greater than zero.';
  end if;

  if p_payment_method is null or p_payment_method not in ('cash','mobile_money','card','bank_transfer','other') then
    raise exception 'Select a valid payment method.';
  end if;

  if p_reference is not null and char_length(p_reference) > 160 then
    raise exception 'Payment reference cannot exceed 160 characters.';
  end if;

  if p_notes is not null and char_length(p_notes) > 1000 then
    raise exception 'Payment notes cannot exceed 1000 characters.';
  end if;

  select si.total_minor, si.amount_paid_minor
  into v_total, v_paid
  from public.supplier_invoices as si
  where si.id = p_invoice_id and si.business_id = p_business_id
  for update;

  if not found then
    raise exception 'The selected supplier invoice was not found in this business.';
  end if;

  if p_amount_minor > (v_total - v_paid) then
    raise exception 'Payment exceeds the outstanding supplier invoice balance.';
  end if;

  insert into public.supplier_invoice_payments (
    business_id, supplier_invoice_id, amount_minor,
    payment_method, reference, notes, paid_by
  )
  values (
    p_business_id, p_invoice_id, p_amount_minor,
    p_payment_method, nullif(btrim(p_reference), ''),
    nullif(btrim(p_notes), ''), v_user_id
  )
  returning id into v_payment_id;

  update public.supplier_invoices
  set amount_paid_minor = amount_paid_minor + p_amount_minor,
      status = case
        when amount_paid_minor + p_amount_minor = total_minor then 'paid'
        else 'partially_paid'
      end
  where id = p_invoice_id and business_id = p_business_id;

  return v_payment_id;
end;
$function$;

create or replace function public.record_supplier_invoice_payment(
  p_business_id uuid,
  p_invoice_id uuid,
  p_amount_minor bigint,
  p_payment_method text,
  p_reference text default null,
  p_notes text default null
)
returns uuid
language sql
security invoker
set search_path = ''
as $function$
  select private.record_supplier_invoice_payment(
    p_business_id, p_invoice_id, p_amount_minor,
    p_payment_method, p_reference, p_notes
  );
$function$;

revoke all on function private.touch_supplier_invoice_updated_at() from public, anon, authenticated;
revoke all on function private.create_supplier_invoice(uuid,uuid,text,date,date,bigint,bigint,uuid,text) from public, anon, authenticated;
revoke all on function private.record_supplier_invoice_payment(uuid,uuid,bigint,text,text,text) from public, anon, authenticated;
revoke all on function public.create_supplier_invoice(uuid,uuid,text,date,date,bigint,bigint,uuid,text) from public, anon;
revoke all on function public.record_supplier_invoice_payment(uuid,uuid,bigint,text,text,text) from public, anon;

grant execute on function private.create_supplier_invoice(uuid,uuid,text,date,date,bigint,bigint,uuid,text) to authenticated;
grant execute on function private.record_supplier_invoice_payment(uuid,uuid,bigint,text,text,text) to authenticated;
grant execute on function public.create_supplier_invoice(uuid,uuid,text,date,date,bigint,bigint,uuid,text) to authenticated;
grant execute on function public.record_supplier_invoice_payment(uuid,uuid,bigint,text,text,text) to authenticated;

create or replace view public.supplier_account_ledger
with (security_invoker = true)
as
with ledger_events as (
  select
    si.business_id,
    si.supplier_contact_id,
    si.id as event_id,
    si.id as supplier_invoice_id,
    'invoice'::text as event_type,
    si.invoice_date::timestamptz as event_date,
    si.invoice_number,
    ('Supplier invoice ' || si.invoice_number)::text as description,
    si.total_minor::bigint as debit_minor,
    0::bigint as credit_minor,
    0 as event_priority
  from public.supplier_invoices as si

  union all

  select
    p.business_id,
    si.supplier_contact_id,
    p.id as event_id,
    p.supplier_invoice_id,
    'payment'::text as event_type,
    p.paid_at as event_date,
    si.invoice_number,
    ('Payment for supplier invoice ' || si.invoice_number)::text as description,
    0::bigint as debit_minor,
    p.amount_minor::bigint as credit_minor,
    1 as event_priority
  from public.supplier_invoice_payments as p
  join public.supplier_invoices as si
    on si.business_id = p.business_id
   and si.id = p.supplier_invoice_id
)
select
  e.business_id,
  e.supplier_contact_id,
  c.name as supplier_name,
  e.event_id,
  e.supplier_invoice_id,
  e.event_type,
  e.event_date,
  e.invoice_number,
  e.description,
  e.debit_minor,
  e.credit_minor,
  sum(e.debit_minor - e.credit_minor) over (
    partition by e.business_id, e.supplier_contact_id
    order by e.event_date, e.event_priority, e.event_id
    rows between unbounded preceding and current row
  )::bigint as balance_minor
from ledger_events as e
join public.business_contacts as c
  on c.business_id = e.business_id
 and c.id = e.supplier_contact_id;

comment on view public.supplier_account_ledger is
  'Supplier account statement derived from supplier invoices and append-only invoice payments. Debit increases the business payable; credit reduces it.';

revoke all on public.supplier_account_ledger from public, anon;
grant select on public.supplier_account_ledger to authenticated;
