-- Stage 2.10: Bank and cash account foundations.
-- Manual cash movements and inter-account transfers are append-only.
-- Existing sales, expenses and supplier payments remain separate until their payment
-- workflows are explicitly connected to an account in a later integration step.

create table public.cash_accounts (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete restrict,
  name text not null,
  account_type text not null,
  institution_name text,
  account_reference text,
  opening_balance_minor bigint not null default 0,
  currency_code text not null,
  is_active boolean not null default true,
  notes text,
  created_by uuid not null default auth.uid() references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint cash_accounts_business_id_id_key unique (business_id, id),
  constraint cash_accounts_name_key unique (business_id, name),
  constraint cash_accounts_name_check check (char_length(btrim(name)) between 1 and 100),
  constraint cash_accounts_type_check check (account_type in ('cash','bank','mobile_money','card')),
  constraint cash_accounts_opening_balance_check check (opening_balance_minor >= 0),
  constraint cash_accounts_currency_check check (currency_code ~ '^[A-Z]{3}$'),
  constraint cash_accounts_institution_check check (institution_name is null or char_length(institution_name) <= 120),
  constraint cash_accounts_reference_check check (account_reference is null or char_length(account_reference) <= 80),
  constraint cash_accounts_notes_check check (notes is null or char_length(notes) <= 2000)
);

create table public.cash_transactions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  cash_account_id uuid not null,
  transaction_type text not null,
  amount_minor bigint not null,
  description text not null,
  reference text,
  transaction_date date not null default current_date,
  transfer_group_id uuid,
  created_by uuid not null default auth.uid() references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint cash_transactions_account_fk foreign key (business_id, cash_account_id)
    references public.cash_accounts(business_id, id) on delete restrict,
  constraint cash_transactions_amount_check check (amount_minor > 0),
  constraint cash_transactions_type_check check (
    transaction_type in ('income','expense','transfer_in','transfer_out')
  ),
  constraint cash_transactions_description_check check (char_length(btrim(description)) between 1 and 200),
  constraint cash_transactions_reference_check check (reference is null or char_length(reference) <= 160),
  constraint cash_transactions_transfer_check check (
    (transaction_type in ('transfer_in','transfer_out') and transfer_group_id is not null)
    or (transaction_type in ('income','expense') and transfer_group_id is null)
  )
);

create index cash_accounts_business_active_idx
  on public.cash_accounts (business_id, is_active, name);
create index cash_transactions_account_date_idx
  on public.cash_transactions (business_id, cash_account_id, transaction_date desc, created_at desc);
create index cash_transactions_transfer_idx
  on public.cash_transactions (transfer_group_id)
  where transfer_group_id is not null;

alter table public.cash_accounts enable row level security;
alter table public.cash_transactions enable row level security;

create policy cash_accounts_select_for_members
on public.cash_accounts for select to authenticated
using (private.has_business_role(business_id, array['owner','admin','manager','accountant','staff']::text[]));

create policy cash_transactions_select_for_members
on public.cash_transactions for select to authenticated
using (private.has_business_role(business_id, array['owner','admin','manager','accountant','staff']::text[]));

revoke all on table public.cash_accounts, public.cash_transactions from public, anon, authenticated;
grant select on table public.cash_accounts, public.cash_transactions to authenticated;

create or replace view public.cash_account_balances
with (security_invoker = true)
as
select
  a.id as cash_account_id,
  a.business_id,
  a.name,
  a.account_type,
  a.institution_name,
  a.account_reference,
  a.currency_code,
  a.opening_balance_minor,
  a.is_active,
  a.notes,
  a.created_at,
  a.updated_at,
  (a.opening_balance_minor
    + coalesce(sum(
      case
        when t.transaction_type in ('income','transfer_in') then t.amount_minor
        when t.transaction_type in ('expense','transfer_out') then -t.amount_minor
        else 0
      end
    ), 0)
  )::bigint as balance_minor
from public.cash_accounts as a
left join public.cash_transactions as t
  on t.business_id = a.business_id
 and t.cash_account_id = a.id
group by a.id;

revoke all on public.cash_account_balances from public, anon;
grant select on public.cash_account_balances to authenticated;

create or replace function private.create_cash_account(
  p_business_id uuid,
  p_name text,
  p_account_type text,
  p_opening_balance_minor bigint default 0,
  p_institution_name text default null,
  p_account_reference text default null,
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
  v_account_id uuid;
begin
  if v_user_id is null then raise exception 'Authentication is required.'; end if;
  select bm.role into v_role from public.business_memberships bm
  where bm.business_id = p_business_id and bm.user_id = v_user_id;
  if v_role is null or v_role not in ('owner','admin','manager','accountant') then
    raise exception 'You do not have permission to create accounts for this business.';
  end if;
  if p_name is null or char_length(btrim(p_name)) not between 1 and 100 then
    raise exception 'Account name must contain between 1 and 100 characters.';
  end if;
  if p_account_type is null or p_account_type not in ('cash','bank','mobile_money','card') then
    raise exception 'Choose a valid account type.';
  end if;
  if p_opening_balance_minor is null or p_opening_balance_minor < 0 then
    raise exception 'Opening balance cannot be negative.';
  end if;
  if p_institution_name is not null and char_length(p_institution_name) > 120 then
    raise exception 'Institution name is too long.';
  end if;
  if p_account_reference is not null and char_length(p_account_reference) > 80 then
    raise exception 'Account reference is too long.';
  end if;
  if p_notes is not null and char_length(p_notes) > 2000 then
    raise exception 'Notes cannot exceed 2000 characters.';
  end if;
  select b.currency_code into v_currency from public.businesses b
  where b.id = p_business_id and b.archived_at is null;
  if not found then raise exception 'Business not found or archived.'; end if;

  insert into public.cash_accounts (
    business_id, name, account_type, institution_name, account_reference,
    opening_balance_minor, currency_code, notes, created_by
  ) values (
    p_business_id, btrim(p_name), p_account_type,
    nullif(btrim(p_institution_name), ''), nullif(btrim(p_account_reference), ''),
    p_opening_balance_minor, v_currency, nullif(btrim(p_notes), ''), v_user_id
  ) returning id into v_account_id;
  return v_account_id;
end;
$function$;

create or replace function public.create_cash_account(
  p_business_id uuid,
  p_name text,
  p_account_type text,
  p_opening_balance_minor bigint default 0,
  p_institution_name text default null,
  p_account_reference text default null,
  p_notes text default null
)
returns uuid
language sql
security invoker
set search_path = ''
as $function$
  select private.create_cash_account(
    p_business_id, p_name, p_account_type, p_opening_balance_minor,
    p_institution_name, p_account_reference, p_notes
  );
$function$;

create or replace function private.record_cash_transaction(
  p_business_id uuid,
  p_cash_account_id uuid,
  p_transaction_type text,
  p_amount_minor bigint,
  p_description text,
  p_transaction_date date default current_date,
  p_reference text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := (select auth.uid());
  v_role text;
  v_balance bigint;
  v_transaction_id uuid;
begin
  if v_user_id is null then raise exception 'Authentication is required.'; end if;
  select bm.role into v_role from public.business_memberships bm
  where bm.business_id = p_business_id and bm.user_id = v_user_id;
  if v_role is null or v_role not in ('owner','admin','manager','accountant') then
    raise exception 'You do not have permission to record account transactions.';
  end if;
  if p_transaction_type not in ('income','expense') then
    raise exception 'Choose income or expense. Use transfers to move money between accounts.';
  end if;
  if p_amount_minor is null or p_amount_minor <= 0 then
    raise exception 'Amount must be greater than zero.';
  end if;
  if p_description is null or char_length(btrim(p_description)) not between 1 and 200 then
    raise exception 'Description must contain between 1 and 200 characters.';
  end if;
  if p_reference is not null and char_length(p_reference) > 160 then
    raise exception 'Reference cannot exceed 160 characters.';
  end if;
  select v.balance_minor into v_balance
  from public.cash_account_balances v
  where v.business_id = p_business_id and v.cash_account_id = p_cash_account_id
    and v.is_active = true;
  if not found then raise exception 'Select an active account in this business.'; end if;
  if p_transaction_type = 'expense' and p_amount_minor > v_balance then
    raise exception 'This transaction would make the account balance negative.';
  end if;

  insert into public.cash_transactions (
    business_id, cash_account_id, transaction_type, amount_minor,
    description, transaction_date, reference, created_by
  ) values (
    p_business_id, p_cash_account_id, p_transaction_type, p_amount_minor,
    btrim(p_description), coalesce(p_transaction_date, current_date),
    nullif(btrim(p_reference), ''), v_user_id
  ) returning id into v_transaction_id;
  return v_transaction_id;
end;
$function$;

create or replace function public.record_cash_transaction(
  p_business_id uuid,
  p_cash_account_id uuid,
  p_transaction_type text,
  p_amount_minor bigint,
  p_description text,
  p_transaction_date date default current_date,
  p_reference text default null
)
returns uuid
language sql
security invoker
set search_path = ''
as $function$
  select private.record_cash_transaction(
    p_business_id, p_cash_account_id, p_transaction_type,
    p_amount_minor, p_description, p_transaction_date, p_reference
  );
$function$;

create or replace function private.transfer_between_cash_accounts(
  p_business_id uuid,
  p_from_account_id uuid,
  p_to_account_id uuid,
  p_amount_minor bigint,
  p_transaction_date date default current_date,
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
  v_from_balance bigint;
  v_transfer_id uuid := gen_random_uuid();
  v_from_currency text;
  v_to_currency text;
begin
  if v_user_id is null then raise exception 'Authentication is required.'; end if;
  select bm.role into v_role from public.business_memberships bm
  where bm.business_id = p_business_id and bm.user_id = v_user_id;
  if v_role is null or v_role not in ('owner','admin','manager','accountant') then
    raise exception 'You do not have permission to transfer business funds.';
  end if;
  if p_from_account_id is null or p_to_account_id is null
     or p_from_account_id = p_to_account_id then
    raise exception 'Choose two different accounts.';
  end if;
  if p_amount_minor is null or p_amount_minor <= 0 then
    raise exception 'Transfer amount must be greater than zero.';
  end if;
  if p_reference is not null and char_length(p_reference) > 160 then
    raise exception 'Reference cannot exceed 160 characters.';
  end if;
  if p_notes is not null and char_length(p_notes) > 1000 then
    raise exception 'Notes cannot exceed 1000 characters.';
  end if;

  perform a.id from public.cash_accounts a
  where a.business_id = p_business_id
    and a.id in (p_from_account_id, p_to_account_id)
  order by a.id for update;

  select v.balance_minor, v.currency_code into v_from_balance, v_from_currency
  from public.cash_account_balances v
  where v.business_id = p_business_id and v.cash_account_id = p_from_account_id and v.is_active;
  if not found then raise exception 'The source account is unavailable.'; end if;

  select v.currency_code into v_to_currency
  from public.cash_account_balances v
  where v.business_id = p_business_id and v.cash_account_id = p_to_account_id and v.is_active;
  if not found then raise exception 'The destination account is unavailable.'; end if;
  if v_from_currency <> v_to_currency then raise exception 'Transfers between different currencies are not supported.'; end if;
  if p_amount_minor > v_from_balance then raise exception 'Insufficient funds in the source account.'; end if;

  insert into public.cash_transactions (
    business_id, cash_account_id, transaction_type, amount_minor,
    description, transaction_date, reference, transfer_group_id, created_by
  ) values
    (p_business_id, p_from_account_id, 'transfer_out', p_amount_minor,
     'Transfer to another account', coalesce(p_transaction_date, current_date),
     nullif(btrim(p_reference), ''), v_transfer_id, v_user_id),
    (p_business_id, p_to_account_id, 'transfer_in', p_amount_minor,
     'Transfer from another account', coalesce(p_transaction_date, current_date),
     nullif(btrim(p_reference), ''), v_transfer_id, v_user_id);
  return v_transfer_id;
end;
$function$;

create or replace function public.transfer_between_cash_accounts(
  p_business_id uuid,
  p_from_account_id uuid,
  p_to_account_id uuid,
  p_amount_minor bigint,
  p_transaction_date date default current_date,
  p_reference text default null,
  p_notes text default null
)
returns uuid
language sql
security invoker
set search_path = ''
as $function$
  select private.transfer_between_cash_accounts(
    p_business_id, p_from_account_id, p_to_account_id,
    p_amount_minor, p_transaction_date, p_reference, p_notes
  );
$function$;

revoke all on function private.create_cash_account(uuid,text,text,bigint,text,text,text) from public, anon, authenticated;
revoke all on function private.record_cash_transaction(uuid,uuid,text,bigint,text,date,text) from public, anon, authenticated;
revoke all on function private.transfer_between_cash_accounts(uuid,uuid,uuid,bigint,date,text,text) from public, anon, authenticated;
revoke all on function public.create_cash_account(uuid,text,text,bigint,text,text,text) from public, anon;
revoke all on function public.record_cash_transaction(uuid,uuid,text,bigint,text,date,text) from public, anon;
revoke all on function public.transfer_between_cash_accounts(uuid,uuid,uuid,bigint,date,text,text) from public, anon;

grant execute on function private.create_cash_account(uuid,text,text,bigint,text,text,text) to authenticated;
grant execute on function private.record_cash_transaction(uuid,uuid,text,bigint,text,date,text) to authenticated;
grant execute on function private.transfer_between_cash_accounts(uuid,uuid,uuid,bigint,date,text,text) to authenticated;
grant execute on function public.create_cash_account(uuid,text,text,bigint,text,text,text) to authenticated;
grant execute on function public.record_cash_transaction(uuid,uuid,text,bigint,text,date,text) to authenticated;
grant execute on function public.transfer_between_cash_accounts(uuid,uuid,uuid,bigint,date,text,text) to authenticated;
