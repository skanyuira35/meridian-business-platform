-- Stage 2.11B: Link operating expenses to the selected cash account.
-- Expense edits/deletions remain supported by synchronizing the linked cash movement atomically.

alter table public.business_expenses
  add column cash_account_id uuid;

alter table public.business_expenses
  add constraint business_expenses_cash_account_fk
  foreign key (business_id, cash_account_id)
  references public.cash_accounts (business_id, id)
  on delete restrict;

alter table public.cash_transactions
  drop constraint cash_transactions_source_check;

alter table public.cash_transactions
  add constraint cash_transactions_source_check check (
    (source_type is null and source_id is null)
    or
    (source_type in ('sale_payment', 'supplier_payment', 'expense') and source_id is not null)
  );

create index business_expenses_cash_account_idx
  on public.business_expenses (business_id, cash_account_id)
  where cash_account_id is not null;

create or replace function private.sync_expense_cash_transaction()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_currency text;
  v_balance bigint;
  v_existing_id uuid;
begin
  if tg_op = 'DELETE' then
    delete from public.cash_transactions
    where business_id = old.business_id
      and source_type = 'expense'
      and source_id = old.id;
    return old;
  end if;

  if new.cash_account_id is null then
    if tg_op = 'UPDATE' then
      delete from public.cash_transactions
      where business_id = old.business_id
        and source_type = 'expense'
        and source_id = old.id;
    end if;
    return new;
  end if;

  select b.currency_code into v_currency
  from public.businesses b
  where b.id = new.business_id and b.archived_at is null;

  if not found then
    raise exception 'Business not found or archived.';
  end if;

  perform 1
  from public.cash_accounts a
  where a.id = new.cash_account_id
    and a.business_id = new.business_id
    and a.is_active
    and a.currency_code = v_currency
  for update;

  if not found then
    raise exception 'Choose an active cash account in this business and currency.';
  end if;

  if tg_op = 'UPDATE' then
    select ct.id into v_existing_id
    from public.cash_transactions ct
    where ct.business_id = old.business_id
      and ct.source_type = 'expense'
      and ct.source_id = old.id
    for update;

    if found and old.cash_account_id = new.cash_account_id then
      select cab.balance_minor into v_balance
      from public.cash_account_balances cab
      where cab.business_id = new.business_id
        and cab.cash_account_id = new.cash_account_id;

      if new.amount_minor > coalesce(v_balance, 0) + old.amount_minor then
        raise exception 'This expense would make the selected account balance negative.';
      end if;

      update public.cash_transactions
      set amount_minor = new.amount_minor,
          description = 'Expense — ' || new.description,
          reference = new.reference,
          transaction_date = new.expense_date,
          notes = new.notes
      where id = v_existing_id;

      return new;
    end if;

    delete from public.cash_transactions
    where business_id = old.business_id
      and source_type = 'expense'
      and source_id = old.id;
  end if;

  select cab.balance_minor into v_balance
  from public.cash_account_balances cab
  where cab.business_id = new.business_id
    and cab.cash_account_id = new.cash_account_id;

  if new.amount_minor > coalesce(v_balance, 0) then
    raise exception 'Insufficient funds in the selected cash account.';
  end if;

  insert into public.cash_transactions (
    business_id, cash_account_id, transaction_type, amount_minor,
    description, reference, transaction_date, notes, created_by,
    source_type, source_id
  ) values (
    new.business_id, new.cash_account_id, 'expense', new.amount_minor,
    'Expense — ' || new.description, new.reference, new.expense_date,
    new.notes, coalesce(auth.uid(), new.created_by), 'expense', new.id
  );

  return new;
end;
$function$;

revoke all on function private.sync_expense_cash_transaction() from public, anon, authenticated;

create trigger business_expenses_cash_transaction_sync
after insert or update or delete on public.business_expenses
for each row execute function private.sync_expense_cash_transaction();
