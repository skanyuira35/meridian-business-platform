
-- Stage 2.7.1: Expenses foundation
-- Business-scoped expense records with role-based access.

create table public.business_expenses (
  id uuid primary key default gen_random_uuid(),

  business_id uuid not null
    references public.businesses(id) on delete cascade,

  supplier_contact_id uuid,

  description text not null
    check (
      char_length(btrim(description)) between 1 and 200
    ),

  category text not null
    check (
      char_length(btrim(category)) between 1 and 80
    ),

  amount_minor bigint not null
    check (amount_minor > 0),

  currency_code text not null
    check (currency_code ~ '^[A-Z]{3}$'),

  expense_date date not null default current_date,

  payment_method text not null
    check (
      payment_method in (
        'cash',
        'mobile_money',
        'card',
        'bank_transfer',
        'other'
      )
    ),

  reference text
    check (
      reference is null or char_length(reference) <= 160
    ),

  notes text
    check (
      notes is null or char_length(notes) <= 2000
    ),

  created_by uuid not null default auth.uid()
    references auth.users(id),

  created_at timestamptz not null default now(),

  constraint business_expenses_supplier_same_business_fk
    foreign key (business_id, supplier_contact_id)
    references public.business_contacts(business_id, id)
);

comment on table public.business_expenses is
  'Business-scoped operating expenses. Stock purchases are tracked separately.';

create index business_expenses_business_date_idx
  on public.business_expenses (business_id, expense_date desc);

create index business_expenses_business_category_idx
  on public.business_expenses (business_id, category);

-- Enable row-level security.
alter table public.business_expenses enable row level security;

-- Allow authenticated users to access the table through the Data API.
grant select, insert, update, delete
  on public.business_expenses to authenticated;

-- All business members can view expenses.
create policy "Business members can view expenses"
on public.business_expenses
for select
to authenticated
using (
  (select private.has_business_role(
    business_id,
    array['owner', 'admin', 'manager', 'accountant', 'staff']
  ))
);

-- Owners, admins, managers and accountants can record expenses.
create policy "Authorized members can create expenses"
on public.business_expenses
for insert
to authenticated
with check (
  (select private.has_business_role(
    business_id,
    array['owner', 'admin', 'manager', 'accountant']
  ))
  and created_by = (select auth.uid())
);

-- The same roles can update expenses.
create policy "Authorized members can update expenses"
on public.business_expenses
for update
to authenticated
using (
  (select private.has_business_role(
    business_id,
    array['owner', 'admin', 'manager', 'accountant']
  ))
)
with check (
  (select private.has_business_role(
    business_id,
    array['owner', 'admin', 'manager', 'accountant']
  ))
);

-- Only owners, admins and accountants can delete expenses.
create policy "Authorized members can delete expenses"
on public.business_expenses
for delete
to authenticated
using (
  (select private.has_business_role(
    business_id,
    array['owner', 'admin', 'accountant']
  ))
);
