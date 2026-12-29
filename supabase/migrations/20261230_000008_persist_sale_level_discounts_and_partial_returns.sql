-- Persist sale-level discounts, allocate them to sale lines, and preserve
-- exact proportional discount values through partial returns.

alter table public.sales
  add column if not exists sale_level_discount_minor bigint not null default 0;

alter table public.sale_items
  add column if not exists sale_level_discount_allocation_minor bigint not null default 0;

alter table public.sales_return_items
  add column if not exists sale_level_discount_minor bigint not null default 0;

alter table public.sales
  drop constraint if exists sales_sale_level_discount_nonnegative,
  add constraint sales_sale_level_discount_nonnegative
    check (sale_level_discount_minor >= 0);

alter table public.sale_items
  drop constraint if exists sale_items_sale_level_discount_nonnegative,
  add constraint sale_items_sale_level_discount_nonnegative
    check (sale_level_discount_allocation_minor >= 0),
  drop constraint if exists sale_items_discount_allocation_limit,
  add constraint sale_items_discount_allocation_limit
    check (sale_level_discount_allocation_minor <= greatest(line_subtotal_minor - line_discount_minor, 0)),
  drop constraint if exists sale_items_total_matches_discounts,
  add constraint sale_items_total_matches_discounts
    check (line_total_minor = line_subtotal_minor - line_discount_minor - sale_level_discount_allocation_minor + line_tax_minor);

alter table public.sales_return_items
  drop constraint if exists sales_return_items_sale_level_discount_nonnegative,
  add constraint sales_return_items_sale_level_discount_nonnegative
    check (sale_level_discount_minor >= 0),
  drop constraint if exists sales_return_items_sale_level_discount_limit,
  add constraint sales_return_items_sale_level_discount_limit
    check (sale_level_discount_minor <= discount_minor);

-- New entry point: preserve the existing save_sale contract and add the
-- overall sale discount as an explicit, separate input.
create or replace function private.save_sale_with_discount(
  p_business_id uuid,
  p_sale_id uuid,
  p_sale_number text,
  p_sale_date timestamptz,
  p_customer_contact_id uuid,
  p_notes text,
  p_items jsonb,
  p_sale_level_discount_minor bigint
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_sale_id uuid;
  v_discountable_minor numeric := 0;
  v_line_discount_minor numeric := 0;
  v_total_discount_minor numeric := 0;
  v_subtotal_minor numeric := 0;
  v_tax_minor numeric := 0;
  v_total_minor numeric := 0;
begin
  if p_sale_level_discount_minor is null or p_sale_level_discount_minor < 0 then
    raise exception 'Overall sale discount must be zero or greater.';
  end if;

  -- The established function owns authentication, role checks, draft locking,
  -- item validation, catalogue snapshots and base line calculations.
  v_sale_id := private.save_sale(
    p_business_id,
    p_sale_id,
    p_sale_number,
    p_sale_date,
    p_customer_contact_id,
    p_notes,
    p_items
  );

  select coalesce(sum(greatest(si.line_subtotal_minor - si.line_discount_minor,0)),0)
    into v_discountable_minor
  from public.sale_items si
  where si.business_id=p_business_id and si.sale_id=v_sale_id;

  if p_sale_level_discount_minor::numeric > v_discountable_minor then
    raise exception 'Overall sale discount cannot exceed the remaining item subtotal after line discounts.';
  end if;

  update public.sale_items
  set sale_level_discount_allocation_minor=0
  where business_id=p_business_id and sale_id=v_sale_id;

  if p_sale_level_discount_minor > 0 then
    if v_discountable_minor <= 0 then
      raise exception 'An overall sale discount requires a positive discountable item subtotal.';
    end if;

    -- Proportional allocation using largest remainders. The allocations are
    -- integer minor units, deterministic, and sum exactly to the entered value.
    with eligible as (
      select si.id,
        greatest(si.line_subtotal_minor-si.line_discount_minor,0)::numeric as base_minor
      from public.sale_items si
      where si.business_id=p_business_id and si.sale_id=v_sale_id
    ),
    raw_allocations as (
      select e.id,
        floor(p_sale_level_discount_minor::numeric*e.base_minor/v_discountable_minor)::bigint as floor_minor,
        mod(p_sale_level_discount_minor::numeric*e.base_minor,v_discountable_minor) as remainder_minor
      from eligible e
      where e.base_minor>0
    ),
    ranked as (
      select r.id,r.floor_minor,
        row_number() over(order by r.remainder_minor desc,r.id) as allocation_rank,
        p_sale_level_discount_minor::numeric-sum(r.floor_minor) over() as remaining_minor
      from raw_allocations r
    )
    update public.sale_items si
    set sale_level_discount_allocation_minor =
      r.floor_minor + case when r.allocation_rank<=r.remaining_minor then 1 else 0 end
    from ranked r
    where si.id=r.id;
  end if;

  update public.sale_items
  set line_total_minor =
    line_subtotal_minor-line_discount_minor-sale_level_discount_allocation_minor+line_tax_minor
  where business_id=p_business_id and sale_id=v_sale_id;

  select
    coalesce(sum(si.line_subtotal_minor),0),
    coalesce(sum(si.line_discount_minor+si.sale_level_discount_allocation_minor),0),
    coalesce(sum(si.line_tax_minor),0),
    coalesce(sum(si.line_total_minor),0)
  into v_subtotal_minor,v_total_discount_minor,v_tax_minor,v_total_minor
  from public.sale_items si
  where si.business_id=p_business_id and si.sale_id=v_sale_id;

  if v_subtotal_minor>9223372036854775807
    or v_total_discount_minor>9223372036854775807
    or v_tax_minor>9223372036854775807
    or v_total_minor>9223372036854775807 then
    raise exception 'The sale total exceeds the supported amount.';
  end if;

  update public.sales
  set sale_level_discount_minor=p_sale_level_discount_minor,
      subtotal_minor=v_subtotal_minor::bigint,
      discount_minor=v_total_discount_minor::bigint,
      tax_minor=v_tax_minor::bigint,
      total_minor=v_total_minor::bigint,
      updated_at=pg_catalog.now()
  where id=v_sale_id and business_id=p_business_id;

  return v_sale_id;
end;
$function$;

revoke all on function private.save_sale_with_discount(
  uuid,uuid,text,timestamptz,uuid,text,jsonb,bigint
) from public,anon;
grant execute on function private.save_sale_with_discount(
  uuid,uuid,text,timestamptz,uuid,text,jsonb,bigint
) to authenticated;

create or replace function public.save_sale(
  p_business_id uuid,
  p_sale_id uuid,
  p_sale_number text,
  p_sale_date timestamptz,
  p_customer_contact_id uuid,
  p_notes text,
  p_items jsonb,
  p_sale_level_discount_minor bigint
)
returns uuid
language sql
security invoker
set search_path to ''
as $function$
  select private.save_sale_with_discount(
    p_business_id,p_sale_id,p_sale_number,p_sale_date,
    p_customer_contact_id,p_notes,p_items,p_sale_level_discount_minor
  );
$function$;

revoke all on function public.save_sale(
  uuid,uuid,text,timestamptz,uuid,text,jsonb,bigint
) from public,anon;
grant execute on function public.save_sale(
  uuid,uuid,text,timestamptz,uuid,text,jsonb,bigint
) to authenticated;

-- Return calculations now prorate both the explicit line discount and the
-- allocated sale-level discount, with cumulative rounding so split returns
-- reconcile exactly to the original sale line.
create or replace function private.process_sale_return(
 p_business_id uuid,
 p_sale_id uuid,
 p_lines jsonb,
 p_settlement_type text,
 p_cash_account_id uuid default null,
 p_payment_method text default null,
 p_reference text default null,
 p_reason text default null
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
 u uuid:=(select auth.uid());
 s public.sales%rowtype;
 it public.sale_items%rowtype;
 ln jsonb;
 q numeric(20,4);
 prev_q numeric(20,4);
 disp text;
 sub bigint;
 disc bigint;
 sale_disc bigint;
 tax bigint;
 val bigint;
 ts bigint:=0;
 td bigint:=0;
 tsd bigint:=0;
 tt bigint:=0;
 tv bigint:=0;
 paid_left bigint;
 debt_left bigint;
 settlement_excess bigint;
 refund bigint:=0;
 rid uuid;
 cnid uuid;
 rno text;
 cnno text;
 st public.location_inventory_stock%rowtype;
 after_qty numeric(20,4);
 uid uuid;
 v_unit_cost numeric(20,4);
 v_new_average numeric(20,4);
begin
 if u is null then raise exception 'Authentication is required.'; end if;
 if not private.has_business_role(p_business_id,array['owner','admin','manager','accountant']::text[]) then
   raise exception 'Only owners, admins, managers and accountants can process returns.';
 end if;
 if p_settlement_type not in ('refund','credit_note') then raise exception 'Choose refund or credit note.'; end if;
 if jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines)=0 then raise exception 'Add at least one item to return.'; end if;
 if p_reason is not null and char_length(p_reason)>1000 then raise exception 'Reason cannot exceed 1000 characters.'; end if;
 if p_reference is not null and char_length(p_reference)>160 then raise exception 'Reference cannot exceed 160 characters.'; end if;
 if p_settlement_type='credit_note' and (p_cash_account_id is not null or p_payment_method is not null) then raise exception 'Credit notes do not use refund payment details.'; end if;
 if p_settlement_type='refund' and (p_payment_method is null or p_payment_method not in ('cash','mobile_money','card','bank_transfer','other')) then raise exception 'Choose a valid refund payment method.'; end if;

 select * into s from public.sales where business_id=p_business_id and id=p_sale_id for update;
 if not found or s.status<>'completed' then raise exception 'Only completed sales can be returned.'; end if;

 for ln in select value from jsonb_array_elements(p_lines) loop
  begin
   q:=(ln->>'quantity')::numeric;
   uid:=(ln->>'sale_item_id')::uuid;
  exception when others then
   raise exception 'Invalid sale item or quantity in return.';
  end;
  if q is null or q<=0 or q<>round(q,4) then raise exception 'Return quantity must be positive with up to four decimal places.'; end if;
  select * into it from public.sale_items where business_id=p_business_id and sale_id=p_sale_id and id=uid;
  if not found then raise exception 'A selected line does not belong to this sale.'; end if;
  disp:=coalesce(ln->>'disposition','');
  if it.item_type_snapshot='service' and disp<>'not_applicable' then raise exception 'Services use not_applicable disposition.'; end if;
  if it.item_type_snapshot='product' and disp not in ('restock','damaged','quarantine','write_off') then raise exception 'Choose a disposition for each returned product.'; end if;
  if exists(
    select 1 from jsonb_array_elements(p_lines) x
    where x.value->>'sale_item_id'=uid::text
    group by x.value->>'sale_item_id' having count(*)>1
  ) then raise exception 'Each sale line can appear only once in a return.'; end if;

  select coalesce(sum(ri.quantity),0) into prev_q
  from public.sales_return_items ri
  join public.sales_returns sr on sr.business_id=ri.business_id and sr.id=ri.return_id
  where ri.business_id=p_business_id and ri.sale_item_id=uid and sr.status='completed';

  if prev_q+q>it.quantity then raise exception 'Return quantity exceeds remaining sold quantity for %.',it.item_name_snapshot; end if;

  sub:=round(it.line_subtotal_minor::numeric*(prev_q+q)/it.quantity)-round(it.line_subtotal_minor::numeric*prev_q/it.quantity);
  disc:=round(it.line_discount_minor::numeric*(prev_q+q)/it.quantity)-round(it.line_discount_minor::numeric*prev_q/it.quantity);
  sale_disc:=round(it.sale_level_discount_allocation_minor::numeric*(prev_q+q)/it.quantity)-round(it.sale_level_discount_allocation_minor::numeric*prev_q/it.quantity);
  tax:=round(it.line_tax_minor::numeric*(prev_q+q)/it.quantity)-round(it.line_tax_minor::numeric*prev_q/it.quantity);
  val:=sub-disc-sale_disc+tax;
  ts:=ts+sub;
  td:=td+disc+sale_disc;
  tsd:=tsd+sale_disc;
  tt:=tt+tax;
  tv:=tv+val;
 end loop;

 if tv<=0 then raise exception 'Return value must be greater than zero.'; end if;
 if p_settlement_type='credit_note' and s.customer_contact_id is null then raise exception 'A registered customer is required for a credit note.'; end if;

 select
  greatest(0,s.amount_paid_minor-coalesce(sum(sr.refunded_minor),0)-coalesce(sum(cn.issued_minor),0)),
  greatest(0,s.total_minor-s.amount_paid_minor-coalesce(sum(sr.total_minor-sr.refunded_minor-coalesce(cn.issued_minor,0)),0))
 into paid_left,debt_left
 from public.sales_returns sr
 left join public.customer_credit_notes cn on cn.business_id=sr.business_id and cn.source_return_id=sr.id
 where sr.business_id=p_business_id and sr.sale_id=p_sale_id and sr.status='completed';

 settlement_excess:=greatest(0,tv-least(tv,debt_left));
 if s.customer_contact_id is null and least(tv,debt_left)>0 then
  raise exception 'Attach a customer before returning an unpaid portion of this sale so the customer balance can be adjusted.';
 end if;
 if p_settlement_type='refund' then
  refund:=least(settlement_excess,paid_left);
  if refund>0 and p_cash_account_id is null then raise exception 'Select a cash account for the refund.'; end if;
  if s.customer_contact_id is null and refund<>tv then raise exception 'Attach a customer before returning an unpaid portion of this sale.'; end if;
 end if;
 if refund>0 then
  perform 1 from public.cash_accounts
  where business_id=p_business_id and id=p_cash_account_id and is_active and currency_code=s.currency_code
  for update;
  if not found then raise exception 'Select an active cash account in the sale currency.'; end if;
  if refund>coalesce((select balance_minor from public.cash_account_balances where business_id=p_business_id and cash_account_id=p_cash_account_id),0) then
   raise exception 'Insufficient balance in the selected cash account.';
  end if;
 end if;

 rno:='RET-'||to_char(clock_timestamp(),'YYYYMMDD')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));
 insert into public.sales_returns(
  business_id,sale_id,location_id,return_number,customer_contact_id,currency_code,
  settlement_type,reason,subtotal_minor,discount_minor,tax_minor,total_minor,
  refunded_minor,refund_cash_account_id,refund_payment_method,refund_reference,processed_by
 )
 values(
  p_business_id,p_sale_id,s.location_id,rno,s.customer_contact_id,s.currency_code,
  p_settlement_type,nullif(btrim(p_reason),''),ts,td,tt,tv,refund,
  case when refund>0 then p_cash_account_id end,
  case when refund>0 then p_payment_method end,
  nullif(btrim(p_reference),''),u
 )
 returning id into rid;

 for ln in select value from jsonb_array_elements(p_lines) loop
  uid:=(ln->>'sale_item_id')::uuid;
  q:=(ln->>'quantity')::numeric;
  disp:=ln->>'disposition';
  select * into it from public.sale_items where business_id=p_business_id and id=uid;

  select coalesce(sum(ri.quantity),0) into prev_q
  from public.sales_return_items ri
  join public.sales_returns sr on sr.business_id=ri.business_id and sr.id=ri.return_id
  where ri.business_id=p_business_id and ri.sale_item_id=uid and sr.id<>rid and sr.status='completed';

  sub:=round(it.line_subtotal_minor::numeric*(prev_q+q)/it.quantity)-round(it.line_subtotal_minor::numeric*prev_q/it.quantity);
  disc:=round(it.line_discount_minor::numeric*(prev_q+q)/it.quantity)-round(it.line_discount_minor::numeric*prev_q/it.quantity);
  sale_disc:=round(it.sale_level_discount_allocation_minor::numeric*(prev_q+q)/it.quantity)-round(it.sale_level_discount_allocation_minor::numeric*prev_q/it.quantity);
  tax:=round(it.line_tax_minor::numeric*(prev_q+q)/it.quantity)-round(it.line_tax_minor::numeric*prev_q/it.quantity);
  val:=sub-disc-sale_disc+tax;

  insert into public.sales_return_items(
   business_id,return_id,sale_item_id,catalog_item_id,item_name_snapshot,sku_snapshot,
   item_type_snapshot,unit_label_snapshot,quantity,disposition,subtotal_minor,
   discount_minor,sale_level_discount_minor,tax_minor,total_minor
  )
  values(
   p_business_id,rid,uid,it.catalog_item_id,it.item_name_snapshot,it.sku_snapshot,
   it.item_type_snapshot,it.unit_label_snapshot,q,disp,sub,disc+sale_disc,
   sale_disc,tax,val
  );

  if it.item_type_snapshot='product' and disp='restock' then
   insert into public.location_inventory_stock(business_id,location_id,catalog_item_id,created_by)
   values(p_business_id,s.location_id,it.catalog_item_id,u)
   on conflict(business_id,location_id,catalog_item_id) do nothing;
   select * into st from public.location_inventory_stock
   where business_id=p_business_id and location_id=s.location_id and catalog_item_id=it.catalog_item_id
   for update;
   after_qty:=st.quantity_on_hand+q;
   select m.unit_cost_minor into v_unit_cost
   from public.location_inventory_movements m
   where m.business_id=p_business_id and m.location_id=s.location_id
     and m.catalog_item_id=it.catalog_item_id and m.movement_type='issued'
     and m.notes='Sale '||s.sale_number||' completed.'
   order by m.created_at asc limit 1;
   v_unit_cost:=coalesce(v_unit_cost,st.average_unit_cost_minor);
   if v_unit_cost is null then v_new_average:=st.average_unit_cost_minor;
   elsif st.quantity_on_hand=0 or st.average_unit_cost_minor is null then v_new_average:=v_unit_cost;
   else v_new_average:=round(((st.quantity_on_hand*st.average_unit_cost_minor)+(q*v_unit_cost))/after_qty,4);
   end if;
   update public.location_inventory_stock
   set quantity_on_hand=after_qty,average_unit_cost_minor=v_new_average,updated_at=now()
   where business_id=p_business_id and location_id=s.location_id and catalog_item_id=it.catalog_item_id;
   insert into public.location_inventory_movements(
    business_id,location_id,catalog_item_id,movement_type,quantity,quantity_before,
    quantity_after,unit_cost_minor,notes,created_by
   )
   values(
    p_business_id,s.location_id,it.catalog_item_id,'received',q,st.quantity_on_hand,
    after_qty,v_unit_cost,'Customer return '||rno||' — restocked',u
   );
  end if;
 end loop;

 if p_settlement_type='credit_note' and settlement_excess>0 then
  cnno:='CN-'||to_char(clock_timestamp(),'YYYYMMDD')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));
  insert into public.customer_credit_notes(
   business_id,customer_contact_id,source_return_id,credit_note_number,currency_code,
   issued_minor,remaining_minor,issued_by
  )
  values(
   p_business_id,s.customer_contact_id,rid,cnno,s.currency_code,
   least(settlement_excess,paid_left),least(settlement_excess,paid_left),u
  )
  returning id into cnid;
  update public.sales_returns set credit_note_id=cnid where business_id=p_business_id and id=rid;
 elsif refund>0 then
  insert into public.cash_transactions(
   business_id,cash_account_id,transaction_type,amount_minor,description,reference,
   transaction_date,notes,created_by,source_type,source_id
  )
  values(
   p_business_id,p_cash_account_id,'expense',refund,'Sales return refund — '||rno,
   nullif(btrim(p_reference),''),current_date,nullif(btrim(p_reason),''),u,'sale_refund',rid
  );
 end if;

 return rid;
end;
$function$;

notify pgrst,'reload schema';
