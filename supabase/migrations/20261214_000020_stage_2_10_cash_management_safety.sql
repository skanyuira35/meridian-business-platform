-- Stage 2.10.1: serialize account outflows and retain transfer notes.
alter table public.cash_transactions
  add column notes text,
  add constraint cash_transactions_notes_check
    check (notes is null or char_length(notes) <= 1000);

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

  perform a.id from public.cash_accounts a
  where a.business_id = p_business_id and a.id = p_cash_account_id and a.is_active
  for update;
  if not found then raise exception 'Select an active account in this business.'; end if;

  select v.balance_minor into v_balance
  from public.cash_account_balances v
  where v.business_id = p_business_id and v.cash_account_id = p_cash_account_id;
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
  if p_from_account_id is null or p_to_account_id is null or p_from_account_id = p_to_account_id then
    raise exception 'Choose two different accounts.';
  end if;
  if p_amount_minor is null or p_amount_minor <= 0 then raise exception 'Transfer amount must be greater than zero.'; end if;
  if p_reference is not null and char_length(p_reference) > 160 then raise exception 'Reference cannot exceed 160 characters.'; end if;
  if p_notes is not null and char_length(p_notes) > 1000 then raise exception 'Notes cannot exceed 1000 characters.'; end if;

  perform a.id from public.cash_accounts a
  where a.business_id = p_business_id and a.id in (p_from_account_id, p_to_account_id)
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
    description, transaction_date, reference, transfer_group_id, notes, created_by
  ) values
    (p_business_id, p_from_account_id, 'transfer_out', p_amount_minor,
     'Transfer to another account', coalesce(p_transaction_date, current_date),
     nullif(btrim(p_reference), ''), v_transfer_id, nullif(btrim(p_notes), ''), v_user_id),
    (p_business_id, p_to_account_id, 'transfer_in', p_amount_minor,
     'Transfer from another account', coalesce(p_transaction_date, current_date),
     nullif(btrim(p_reference), ''), v_transfer_id, nullif(btrim(p_notes), ''), v_user_id);
  return v_transfer_id;
end;
$function$;

revoke all on function private.record_cash_transaction(uuid,uuid,text,bigint,text,date,text) from public, anon, authenticated;
revoke all on function private.transfer_between_cash_accounts(uuid,uuid,uuid,bigint,date,text,text) from public, anon, authenticated;
grant execute on function private.record_cash_transaction(uuid,uuid,text,bigint,text,date,text) to authenticated;
grant execute on function private.transfer_between_cash_accounts(uuid,uuid,uuid,bigint,date,text,text) to authenticated;
