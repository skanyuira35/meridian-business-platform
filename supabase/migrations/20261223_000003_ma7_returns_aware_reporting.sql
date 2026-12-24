-- MA7: make customer balances and payment limits aware of completed returns.
-- A return reduces the receivable by the portion not paid out as a cash refund
-- or issued as a customer credit note.

do $ma7_payment_guard$
declare
  v_definition text;
  v_old_declare text := 'v_notes text := nullif(btrim(p_notes), '''');';
  v_new_declare text := v_old_declare || E'\n  v_return_receivable_reduction bigint := 0;\n  v_available_outstanding bigint := 0;';
  v_old_check text := $old$
  if p_amount_minor > (v_total_minor - v_amount_paid_minor) then
    raise exception 'Payment exceeds the outstanding balance of % minor currency units.',
      (v_total_minor - v_amount_paid_minor);
  end if;
$old$;
  v_new_check text := $new$
  select coalesce(sum(greatest(
    0,
    r.total_minor - r.refunded_minor - coalesce(cn.issued_minor, 0)
  )), 0)
  into v_return_receivable_reduction
  from public.sales_returns r
  left join public.customer_credit_notes cn
    on cn.business_id = r.business_id and cn.source_return_id = r.id
  where r.business_id = p_business_id
    and r.sale_id = p_sale_id
    and r.status = 'completed';

  v_available_outstanding := greatest(
    0,
    v_total_minor - v_amount_paid_minor - v_return_receivable_reduction
  );

  if p_amount_minor > v_available_outstanding then
    raise exception 'Payment exceeds the adjusted outstanding balance of % minor currency units.',
      v_available_outstanding;
  end if;
$new$;
begin
  select pg_get_functiondef(
    'private.record_sale_payment_to_account(uuid,uuid,uuid,bigint,text,text,text)'::regprocedure
  ) into v_definition;

  if position('v_return_receivable_reduction bigint' in v_definition) > 0 then
    return;
  end if;
  if position(v_old_declare in v_definition) = 0 then
    raise exception 'MA7 could not locate the sale-payment declaration anchor.';
  end if;
  if position(v_old_check in v_definition) = 0 then
    raise exception 'MA7 could not locate the sale-payment outstanding check.';
  end if;

  v_definition := replace(v_definition, v_old_declare, v_new_declare);
  v_definition := replace(v_definition, v_old_check, v_new_check);
  execute v_definition;
end
$ma7_payment_guard$;

do $ma7_credit_guard$
declare
  v_definition text;
  v_old_declare text := 'pid uuid;';
  v_new_declare text := v_old_declare || ' v_return_receivable_reduction bigint := 0; v_available_outstanding bigint := 0;';
  v_old_check text := $old$
 if p_amount_minor>s.total_minor-s.amount_paid_minor then raise exception 'Redemption exceeds sale outstanding balance.'; end if;
$old$;
  v_new_check text := $new$
 select coalesce(sum(greatest(
   0,
   r.total_minor-r.refunded_minor-coalesce(cn.issued_minor,0)
 )),0)
 into v_return_receivable_reduction
 from public.sales_returns r
 left join public.customer_credit_notes cn
   on cn.business_id=r.business_id and cn.source_return_id=r.id
 where r.business_id=p_business_id and r.sale_id=p_sale_id and r.status='completed';
 v_available_outstanding:=greatest(0,s.total_minor-s.amount_paid_minor-v_return_receivable_reduction);
 if p_amount_minor>v_available_outstanding then
  raise exception 'Redemption exceeds adjusted sale outstanding balance.';
 end if;
$new$;
begin
  select pg_get_functiondef(
    'private.redeem_customer_credit_note(uuid,uuid,uuid,bigint)'::regprocedure
  ) into v_definition;

  if position('v_return_receivable_reduction bigint' in v_definition) > 0 then
    return;
  end if;
  if position(v_old_declare in v_definition) = 0 then
    raise exception 'MA7 could not locate the credit-note declaration anchor.';
  end if;
  if position(v_old_check in v_definition) = 0 then
    raise exception 'MA7 could not locate the credit-note outstanding check.';
  end if;

  v_definition := replace(v_definition, v_old_declare, v_new_declare);
  v_definition := replace(v_definition, v_old_check, v_new_check);
  execute v_definition;
end
$ma7_credit_guard$;

-- A credit note is a liability, not a receivable reduction. Only the portion
-- of the return not issued as a credit note reduces the customer's debt.
create or replace view public.customer_account_ledger
with (security_invoker = true)
as
with events as (
  select
    s.business_id,
    s.customer_contact_id,
    s.id event_id,
    s.id sale_id,
    'sale'::text event_type,
    s.sale_date event_date,
    s.sale_number,
    s.receipt_number,
    ('Sale ' || s.sale_number)::text description,
    s.total_minor::bigint debit_minor,
    0::bigint credit_minor,
    0 priority
  from public.sales s
  where s.status = 'completed'
    and s.customer_contact_id is not null

  union all

  select
    p.business_id,
    s.customer_contact_id,
    p.id,
    s.id,
    'payment'::text,
    p.received_at,
    s.sale_number,
    s.receipt_number,
    ('Payment received for sale ' || s.sale_number)::text,
    0::bigint,
    p.amount_minor::bigint,
    1
  from public.sale_payments p
  join public.sales s
    on s.business_id = p.business_id and s.id = p.sale_id
  where s.status = 'completed'
    and s.customer_contact_id is not null

  union all

  select
    r.business_id,
    r.customer_contact_id,
    r.id,
    r.sale_id,
    'return'::text,
    r.processed_at,
    s.sale_number,
    s.receipt_number,
    ('Return ' || r.return_number)::text,
    0::bigint,
    case
      when r.settlement_type = 'refund' then r.total_minor - r.refunded_minor
      else r.total_minor - coalesce(cn.issued_minor, 0)
    end::bigint,
    2
  from public.sales_returns r
  join public.sales s
    on s.business_id = r.business_id and s.id = r.sale_id
  left join public.customer_credit_notes cn
    on cn.business_id = r.business_id and cn.source_return_id = r.id
  where r.status = 'completed'
    and r.customer_contact_id is not null
)
select
  e.business_id,
  e.customer_contact_id,
  c.name customer_name,
  e.event_id,
  e.sale_id,
  e.event_type,
  e.event_date,
  e.sale_number,
  e.receipt_number,
  e.description,
  e.debit_minor,
  e.credit_minor,
  sum(e.debit_minor - e.credit_minor) over (
    partition by e.business_id, e.customer_contact_id
    order by e.event_date, e.priority, e.event_id
    rows unbounded preceding
  )::bigint balance_minor
from events e
join public.business_contacts c
  on c.business_id = e.business_id and c.id = e.customer_contact_id;

revoke all on public.customer_account_ledger from public, anon;
grant select on public.customer_account_ledger to authenticated;
