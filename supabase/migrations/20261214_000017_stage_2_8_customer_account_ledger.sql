-- Stage 2.8.1: Customer account ledger
-- Derive customer charges and repayments from the canonical sales/payment records.
-- No duplicate financial transactions are stored.

create or replace view public.customer_account_ledger
with (security_invoker = true)
as
with ledger_events as (
  select
    s.business_id,
    s.customer_contact_id,
    s.id as event_id,
    s.id as sale_id,
    'sale'::text as event_type,
    s.sale_date as event_date,
    s.sale_number,
    s.receipt_number,
    ('Sale ' || s.sale_number)::text as description,
    s.total_minor::bigint as debit_minor,
    0::bigint as credit_minor,
    0 as event_priority
  from public.sales as s
  where s.status = 'completed'
    and s.customer_contact_id is not null

  union all

  select
    p.business_id,
    s.customer_contact_id,
    p.id as event_id,
    p.sale_id,
    'payment'::text as event_type,
    p.received_at as event_date,
    s.sale_number,
    s.receipt_number,
    ('Payment received for sale ' || s.sale_number)::text as description,
    0::bigint as debit_minor,
    p.amount_minor::bigint as credit_minor,
    1 as event_priority
  from public.sale_payments as p
  join public.sales as s
    on s.business_id = p.business_id
   and s.id = p.sale_id
  where s.status = 'completed'
    and s.customer_contact_id is not null
)
select
  e.business_id,
  e.customer_contact_id,
  c.name as customer_name,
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
    order by e.event_date, e.event_priority, e.event_id
    rows between unbounded preceding and current row
  )::bigint as balance_minor
from ledger_events as e
join public.business_contacts as c
  on c.business_id = e.business_id
 and c.id = e.customer_contact_id;

comment on view public.customer_account_ledger is
  'Customer statement ledger derived from completed sales and append-only sale payments. Debit increases customer debt; credit reduces it.';

revoke all on public.customer_account_ledger from public, anon;
grant select on public.customer_account_ledger to authenticated;
