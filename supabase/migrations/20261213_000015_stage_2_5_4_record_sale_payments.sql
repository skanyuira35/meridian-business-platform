
create or replace function private.record_sale_payment(
  p_business_id uuid,
  p_sale_id uuid,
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
  v_total_minor bigint;
  v_amount_paid_minor bigint;
  v_payment_id uuid;
  v_reference text := nullif(btrim(p_reference), '');
  v_notes text := nullif(btrim(p_notes), '');
begin
  if v_user_id is null then
    raise exception 'Authentication is required.';
  end if;

  select bm.role
    into v_role
  from public.business_memberships as bm
  where bm.business_id = p_business_id
    and bm.user_id = v_user_id;

  if v_role is null or v_role not in (
    'owner', 'admin', 'manager', 'accountant', 'staff'
  ) then
    raise exception 'You do not have permission to record payments for this business.';
  end if;

  if p_amount_minor is null or p_amount_minor <= 0 then
    raise exception 'Payment amount must be greater than zero.';
  end if;

  if p_payment_method is null or p_payment_method not in (
    'cash', 'mobile_money', 'card', 'bank_transfer', 'other'
  ) then
    raise exception 'Select a valid payment method.';
  end if;

  if p_reference is not null and char_length(p_reference) > 160 then
    raise exception 'Payment reference cannot exceed 160 characters.';
  end if;

  if p_notes is not null and char_length(p_notes) > 1000 then
    raise exception 'Payment notes cannot exceed 1000 characters.';
  end if;

  select
    s.status,
    s.created_by,
    s.total_minor,
    s.amount_paid_minor
  into
    v_sale_status,
    v_created_by,
    v_total_minor,
    v_amount_paid_minor
  from public.sales as s
  where s.id = p_sale_id
    and s.business_id = p_business_id
  for update;

  if not found then
    raise exception 'The selected sale was not found in this business.';
  end if;

  if v_sale_status <> 'completed' then
    raise exception 'Payments can only be recorded for completed sales.';
  end if;

  if v_role = 'staff' and v_created_by <> v_user_id then
    raise exception 'Staff can only record payments for sales they created.';
  end if;

  if v_amount_paid_minor > v_total_minor then
    raise exception 'The recorded paid amount is greater than the sale total. Contact an administrator.';
  end if;

  if p_amount_minor > (v_total_minor - v_amount_paid_minor) then
    raise exception 'Payment exceeds the outstanding balance of % minor currency units.',
      (v_total_minor - v_amount_paid_minor);
  end if;

  insert into public.sale_payments (
    business_id,
    sale_id,
    amount_minor,
    payment_method,
    reference,
    notes,
    received_by
  )
  values (
    p_business_id,
    p_sale_id,
    p_amount_minor,
    p_payment_method,
    v_reference,
    v_notes,
    v_user_id
  )
  returning id into v_payment_id;

  update public.sales
  set
    amount_paid_minor = amount_paid_minor + p_amount_minor,
    updated_at = pg_catalog.now()
  where id = p_sale_id
    and business_id = p_business_id;

  return v_payment_id;
end;
$function$;

create or replace function public.record_sale_payment(
  p_business_id uuid,
  p_sale_id uuid,
  p_amount_minor bigint,
  p_payment_method text,
  p_reference text default null,
  p_notes text default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  if p_business_id is null or p_sale_id is null then
    raise exception 'Business and sale are required.';
  end if;

  return private.record_sale_payment(
    p_business_id,
    p_sale_id,
    p_amount_minor,
    p_payment_method,
    p_reference,
    p_notes
  );
end;
$function$;

revoke all on function
  private.record_sale_payment(uuid, uuid, bigint, text, text, text)
  from public, anon;

grant execute on function
  private.record_sale_payment(uuid, uuid, bigint, text, text, text)
  to authenticated;

revoke all on function
  public.record_sale_payment(uuid, uuid, bigint, text, text, text)
  from public, anon;

grant execute on function
  public.record_sale_payment(uuid, uuid, bigint, text, text, text)
  to authenticated;
