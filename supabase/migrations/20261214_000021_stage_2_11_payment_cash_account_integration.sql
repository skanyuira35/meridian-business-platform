-- Stage 2.11A: Link sales receipts and supplier payments to cash accounts.
-- Each payment and its cash movement are written atomically by one database function.
-- Existing historical payments remain unlinked; no balances are backfilled.

alter table public.sale_payments
  add column cash_account_id uuid;

alter table public.sale_payments
  add constraint sale_payments_cash_account_fk
  foreign key (business_id, cash_account_id)
  references public.cash_accounts (business_id, id)
  on delete restrict;

alter table public.supplier_invoice_payments
  add column cash_account_id uuid;

alter table public.supplier_invoice_payments
  add constraint supplier_invoice_payments_cash_account_fk
  foreign key (business_id, cash_account_id)
  references public.cash_accounts (business_id, id)
  on delete restrict;

alter table public.cash_transactions
  add column source_type text,
  add column source_id uuid;

alter table public.cash_transactions
  add constraint cash_transactions_source_check check (
    (source_type is null and source_id is null)
    or
    (source_type in ('sale_payment', 'supplier_payment') and source_id is not null)
  );

create unique index cash_transactions_source_unique_idx
  on public.cash_transactions (business_id, source_type, source_id)
  where source_type is not null;

create index sale_payments_cash_account_idx
  on public.sale_payments (business_id, cash_account_id)
  where cash_account_id is not null;

create index supplier_invoice_payments_cash_account_idx
  on public.supplier_invoice_payments (business_id, cash_account_id)
  where cash_account_id is not null;

create or replace function private.record_sale_payment_to_account(
  p_business_id uuid,
  p_sale_id uuid,
  p_cash_account_id uuid,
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
  v_sale_status text;
  v_created_by uuid;
  v_sale_number text;
  v_total_minor bigint;
  v_amount_paid_minor bigint;
  v_currency text;
  v_payment_id uuid;
  v_reference text := nullif(btrim(p_reference), '');
  v_notes text := nullif(btrim(p_notes), '');
begin
  if v_user_id is null then
    raise exception 'Authentication is required.';
  end if;

  select bm.role into v_role
  from public.business_memberships bm
  where bm.business_id = p_business_id and bm.user_id = v_user_id;

  if v_role is null or v_role not in ('owner','admin','manager','accountant','staff') then
    raise exception 'You do not have permission to record payments for this business.';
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

  select s.status, s.created_by, s.sale_number, s.total_minor,
         s.amount_paid_minor, b.currency_code
  into v_sale_status, v_created_by, v_sale_number, v_total_minor,
       v_amount_paid_minor, v_currency
  from public.sales s
  join public.businesses b on b.id = s.business_id
  where s.id = p_sale_id and s.business_id = p_business_id
  for update of s;

  if not found then
    raise exception 'The selected sale was not found in this business.';
  end if;
  if v_sale_status <> 'completed' then
    raise exception 'Payments can only be recorded for completed sales.';
  end if;
  if v_role = 'staff' and v_created_by <> v_user_id then
    raise exception 'Staff can only record payments for sales they created.';
  end if;
  if p_amount_minor > (v_total_minor - v_amount_paid_minor) then
    raise exception 'Payment exceeds the outstanding balance of % minor currency units.',
      (v_total_minor - v_amount_paid_minor);
  end if;

  perform 1
  from public.cash_accounts a
  where a.id = p_cash_account_id
    and a.business_id = p_business_id
    and a.is_active
    and a.currency_code = v_currency
  for update;
  if not found then
    raise exception 'Choose an active cash account in this business and currency.';
  end if;

  insert into public.sale_payments (
    business_id, sale_id, amount_minor, payment_method,
    reference, notes, received_by, cash_account_id
  ) values (
    p_business_id, p_sale_id, p_amount_minor, p_payment_method,
    v_reference, v_notes, v_user_id, p_cash_account_id
  ) returning id into v_payment_id;

  update public.sales
  set amount_paid_minor = amount_paid_minor + p_amount_minor,
      updated_at = pg_catalog.now()
  where id = p_sale_id and business_id = p_business_id;

  insert into public.cash_transactions (
    business_id, cash_account_id, transaction_type, amount_minor,
    description, reference, transaction_date, notes, created_by,
    source_type, source_id
  ) values (
    p_business_id, p_cash_account_id, 'income', p_amount_minor,
    'Sale payment — ' || v_sale_number, v_reference, current_date,
    v_notes, v_user_id, 'sale_payment', v_payment_id
  );

  return v_payment_id;
end;
$function$;

create or replace function public.record_sale_payment_to_account(
  p_business_id uuid,
  p_sale_id uuid,
  p_cash_account_id uuid,
  p_amount_minor bigint,
  p_payment_method text,
  p_reference text default null,
  p_notes text default null
)
returns uuid
language plpgsql
set search_path = ''
as $function$
begin
  if p_business_id is null or p_sale_id is null or p_cash_account_id is null then
    raise exception 'Business, sale and cash account are required.';
  end if;
  return private.record_sale_payment_to_account(
    p_business_id, p_sale_id, p_cash_account_id, p_amount_minor,
    p_payment_method, p_reference, p_notes
  );
end;
$function$;

create or replace function private.record_supplier_invoice_payment_to_account(
  p_business_id uuid,
  p_invoice_id uuid,
  p_cash_account_id uuid,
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
  v_invoice_number text;
  v_currency text;
  v_balance bigint;
  v_payment_id uuid;
  v_reference text := nullif(btrim(p_reference), '');
  v_notes text := nullif(btrim(p_notes), '');
begin
  if v_user_id is null then
    raise exception 'Authentication is required.';
  end if;

  select bm.role into v_role
  from public.business_memberships bm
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

  select si.total_minor, si.amount_paid_minor, si.invoice_number, si.currency_code
  into v_total, v_paid, v_invoice_number, v_currency
  from public.supplier_invoices si
  where si.id = p_invoice_id and si.business_id = p_business_id
  for update;
  if not found then
    raise exception 'The selected supplier invoice was not found in this business.';
  end if;
  if p_amount_minor > (v_total - v_paid) then
    raise exception 'Payment exceeds the outstanding supplier invoice balance.';
  end if;

  perform 1
  from public.cash_accounts a
  where a.id = p_cash_account_id
    and a.business_id = p_business_id
    and a.is_active
    and a.currency_code = v_currency
  for update;
  if not found then
    raise exception 'Choose an active cash account in this business and currency.';
  end if;

  select v.balance_minor into v_balance
  from public.cash_account_balances v
  where v.business_id = p_business_id
    and v.cash_account_id = p_cash_account_id;
  if p_amount_minor > coalesce(v_balance, 0) then
    raise exception 'Insufficient funds in the selected cash account.';
  end if;

  insert into public.supplier_invoice_payments (
    business_id, supplier_invoice_id, amount_minor, payment_method,
    reference, notes, paid_by, cash_account_id
  ) values (
    p_business_id, p_invoice_id, p_amount_minor, p_payment_method,
    v_reference, v_notes, v_user_id, p_cash_account_id
  ) returning id into v_payment_id;

  update public.supplier_invoices
  set amount_paid_minor = amount_paid_minor + p_amount_minor,
      status = case
        when amount_paid_minor + p_amount_minor = total_minor then 'paid'
        else 'partially_paid'
      end
  where id = p_invoice_id and business_id = p_business_id;

  insert into public.cash_transactions (
    business_id, cash_account_id, transaction_type, amount_minor,
    description, reference, transaction_date, notes, created_by,
    source_type, source_id
  ) values (
    p_business_id, p_cash_account_id, 'expense', p_amount_minor,
    'Supplier payment — ' || v_invoice_number, v_reference, current_date,
    v_notes, v_user_id, 'supplier_payment', v_payment_id
  );

  return v_payment_id;
end;
$function$;

create or replace function public.record_supplier_invoice_payment_to_account(
  p_business_id uuid,
  p_invoice_id uuid,
  p_cash_account_id uuid,
  p_amount_minor bigint,
  p_payment_method text,
  p_reference text default null,
  p_notes text default null
)
returns uuid
language plpgsql
set search_path = ''
as $function$
begin
  if p_business_id is null or p_invoice_id is null or p_cash_account_id is null then
    raise exception 'Business, invoice and cash account are required.';
  end if;
  return private.record_supplier_invoice_payment_to_account(
    p_business_id, p_invoice_id, p_cash_account_id, p_amount_minor,
    p_payment_method, p_reference, p_notes
  );
end;
$function$;

revoke all on function private.record_sale_payment_to_account(uuid,uuid,uuid,bigint,text,text,text) from public, anon, authenticated;
revoke all on function private.record_supplier_invoice_payment_to_account(uuid,uuid,uuid,bigint,text,text,text) from public, anon, authenticated;
grant execute on function private.record_sale_payment_to_account(uuid,uuid,uuid,bigint,text,text,text) to authenticated;
grant execute on function private.record_supplier_invoice_payment_to_account(uuid,uuid,uuid,bigint,text,text,text) to authenticated;

revoke all on function public.record_sale_payment_to_account(uuid,uuid,uuid,bigint,text,text,text) from public, anon;
revoke all on function public.record_supplier_invoice_payment_to_account(uuid,uuid,uuid,bigint,text,text,text) from public, anon;
grant execute on function public.record_sale_payment_to_account(uuid,uuid,uuid,bigint,text,text,text) to authenticated;
grant execute on function public.record_supplier_invoice_payment_to_account(uuid,uuid,uuid,bigint,text,text,text) to authenticated;

-- Retire the unlinked public payment RPCs so new app writes cannot bypass cash tracking.
revoke all on function public.record_sale_payment(uuid,uuid,bigint,text,text,text) from public, anon, authenticated;
revoke all on function public.record_supplier_invoice_payment(uuid,uuid,bigint,text,text,text) from public, anon, authenticated;
