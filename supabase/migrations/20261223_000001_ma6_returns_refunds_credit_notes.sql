-- MA6: transactional sales returns, refunds and customer credit notes.
alter table public.sale_items add constraint sale_items_business_id_id_unique unique(business_id,id);
alter table public.sale_payments add constraint sale_payments_business_id_id_unique unique(business_id,id);

create table public.sales_returns (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.businesses(id) on delete restrict,
 sale_id uuid not null, location_id uuid not null, return_number text not null,
 customer_contact_id uuid, currency_code text not null check(currency_code ~ '^[A-Z]{3}$'),
 settlement_type text not null check(settlement_type in ('refund','credit_note')),
 status text not null default 'completed' check(status='completed'),
 reason text, subtotal_minor bigint not null check(subtotal_minor>=0),
 discount_minor bigint not null check(discount_minor>=0), tax_minor bigint not null check(tax_minor>=0),
 total_minor bigint not null check(total_minor>0), refunded_minor bigint not null default 0 check(refunded_minor>=0),
 credit_note_id uuid, refund_cash_account_id uuid, refund_payment_method text,
 refund_reference text, processed_by uuid not null default auth.uid() references auth.users(id),
 processed_at timestamptz not null default now(), created_at timestamptz not null default now(),
 constraint sales_returns_business_id_id_unique unique(business_id,id),
 constraint sales_returns_number_unique unique(business_id,return_number),
 constraint sales_returns_sale_fk foreign key(business_id,sale_id) references public.sales(business_id,id) on delete restrict,
 constraint sales_returns_location_fk foreign key(business_id,location_id) references public.business_locations(business_id,id) on delete restrict,
 constraint sales_returns_customer_fk foreign key(business_id,customer_contact_id) references public.business_contacts(business_id,id) on delete restrict,
 constraint sales_returns_cash_fk foreign key(business_id,refund_cash_account_id) references public.cash_accounts(business_id,id) on delete restrict,
 constraint sales_returns_refund_fields check (
   (refunded_minor=0 and refund_cash_account_id is null and refund_payment_method is null)
   or (refunded_minor>0 and refund_cash_account_id is not null and refund_payment_method in ('cash','mobile_money','card','bank_transfer','other'))
 )
);

create table public.sales_return_items (
 id uuid primary key default gen_random_uuid(), business_id uuid not null, return_id uuid not null,
 sale_item_id uuid not null, catalog_item_id uuid not null, item_name_snapshot text not null,
 sku_snapshot text, item_type_snapshot text not null check(item_type_snapshot in ('product','service')),
 unit_label_snapshot text not null, quantity numeric(20,4) not null check(quantity>0 and quantity=round(quantity,4)),
 disposition text not null check(disposition in ('restock','damaged','quarantine','write_off','not_applicable')),
 subtotal_minor bigint not null check(subtotal_minor>=0), discount_minor bigint not null check(discount_minor>=0),
 tax_minor bigint not null check(tax_minor>=0), total_minor bigint not null check(total_minor>=0),
 created_at timestamptz not null default now(),
 constraint sales_return_items_return_fk foreign key(business_id,return_id) references public.sales_returns(business_id,id) on delete restrict,
 constraint sales_return_items_sale_item_fk foreign key(business_id,sale_item_id) references public.sale_items(business_id,id) on delete restrict,
 constraint sales_return_items_catalog_fk foreign key(business_id,catalog_item_id) references public.catalog_items(business_id,id) on delete restrict
);

create table public.customer_credit_notes (
 id uuid primary key default gen_random_uuid(), business_id uuid not null references public.businesses(id) on delete restrict,
 customer_contact_id uuid not null, source_return_id uuid not null, credit_note_number text not null,
 currency_code text not null check(currency_code ~ '^[A-Z]{3}$'),
 issued_minor bigint not null check(issued_minor>0), remaining_minor bigint not null check(remaining_minor>=0 and remaining_minor<=issued_minor),
 status text not null default 'open' check(status in ('open','partially_redeemed','redeemed')),
 issued_by uuid not null default auth.uid() references auth.users(id), issued_at timestamptz not null default now(),
 created_at timestamptz not null default now(),
 constraint customer_credit_notes_business_id_id_unique unique(business_id,id),
 constraint customer_credit_notes_number_unique unique(business_id,credit_note_number),
 constraint customer_credit_notes_return_unique unique(business_id,source_return_id),
 constraint customer_credit_notes_customer_fk foreign key(business_id,customer_contact_id) references public.business_contacts(business_id,id) on delete restrict,
 constraint customer_credit_notes_return_fk foreign key(business_id,source_return_id) references public.sales_returns(business_id,id) on delete restrict
);
alter table public.sales_returns add constraint sales_returns_credit_note_fk
 foreign key(business_id,credit_note_id) references public.customer_credit_notes(business_id,id) on delete restrict;

create table public.customer_credit_note_redemptions (
 id uuid primary key default gen_random_uuid(), business_id uuid not null, credit_note_id uuid not null,
 sale_id uuid not null, sale_payment_id uuid not null, amount_minor bigint not null check(amount_minor>0),
 redeemed_by uuid not null default auth.uid() references auth.users(id), redeemed_at timestamptz not null default now(),
 constraint credit_redemptions_note_fk foreign key(business_id,credit_note_id) references public.customer_credit_notes(business_id,id) on delete restrict,
 constraint credit_redemptions_sale_fk foreign key(business_id,sale_id) references public.sales(business_id,id) on delete restrict,
 constraint credit_redemptions_payment_fk foreign key(business_id,sale_payment_id) references public.sale_payments(business_id,id) on delete restrict,
 constraint credit_redemptions_payment_unique unique(business_id,sale_payment_id)
);

create index sales_returns_business_date_idx on public.sales_returns(business_id,processed_at desc);
create index sales_returns_sale_idx on public.sales_returns(business_id,sale_id,processed_at desc);
create index sales_return_items_return_idx on public.sales_return_items(business_id,return_id);
create index customer_credit_notes_customer_idx on public.customer_credit_notes(business_id,customer_contact_id,issued_at desc);
create index customer_credit_redemptions_note_idx on public.customer_credit_note_redemptions(business_id,credit_note_id,redeemed_at desc);

alter table public.sales_returns enable row level security;
alter table public.sales_return_items enable row level security;
alter table public.customer_credit_notes enable row level security;
alter table public.customer_credit_note_redemptions enable row level security;
create policy sales_returns_read on public.sales_returns for select to authenticated using(private.has_business_role(business_id,array['owner','admin','manager','accountant','staff']::text[]));
create policy sales_return_items_read on public.sales_return_items for select to authenticated using(private.has_business_role(business_id,array['owner','admin','manager','accountant','staff']::text[]));
create policy customer_credit_notes_read on public.customer_credit_notes for select to authenticated using(private.has_business_role(business_id,array['owner','admin','manager','accountant','staff']::text[]));
create policy customer_credit_redemptions_read on public.customer_credit_note_redemptions for select to authenticated using(private.has_business_role(business_id,array['owner','admin','manager','accountant','staff']::text[]));
revoke all on public.sales_returns,public.sales_return_items,public.customer_credit_notes,public.customer_credit_note_redemptions from public,anon,authenticated;
grant select on public.sales_returns,public.sales_return_items,public.customer_credit_notes,public.customer_credit_note_redemptions to authenticated;

alter table public.cash_transactions drop constraint cash_transactions_source_check;
alter table public.cash_transactions add constraint cash_transactions_source_check check (
 (source_type is null and source_id is null) or
 (source_type in ('sale_payment','supplier_payment','expense','sale_refund') and source_id is not null)
);
create unique index cash_transactions_sale_refund_unique on public.cash_transactions(business_id,source_type,source_id) where source_type='sale_refund';

create or replace function private.process_sale_return(
 p_business_id uuid,p_sale_id uuid,p_lines jsonb,p_settlement_type text,
 p_cash_account_id uuid default null,p_payment_method text default null,p_reference text default null,p_reason text default null
) returns uuid language plpgsql security definer set search_path=''
as $fn$
declare
 u uuid:=(select auth.uid()); s public.sales%rowtype; it public.sale_items%rowtype;
 ln jsonb; q numeric(20,4); prev_q numeric(20,4); disp text;
 sub bigint; disc bigint; tax bigint; val bigint; ts bigint:=0; td bigint:=0; tt bigint:=0; tv bigint:=0;
 paid_left bigint; debt_left bigint; settlement_excess bigint; refund bigint:=0; rid uuid; cnid uuid; rno text; cnno text;
 st public.location_inventory_stock%rowtype; after_qty numeric(20,4); uid uuid;
begin
 if u is null then raise exception 'Authentication is required.'; end if;
 if not private.has_business_role(p_business_id,array['owner','admin','manager','accountant']::text[]) then raise exception 'Only owners, admins, managers and accountants can process returns.'; end if;
 if p_settlement_type not in ('refund','credit_note') then raise exception 'Choose refund or credit note.'; end if;
 if jsonb_typeof(p_lines)<>'array' or jsonb_array_length(p_lines)=0 then raise exception 'Add at least one item to return.'; end if;
 if p_reason is not null and char_length(p_reason)>1000 then raise exception 'Reason cannot exceed 1000 characters.'; end if;
 if p_reference is not null and char_length(p_reference)>160 then raise exception 'Reference cannot exceed 160 characters.'; end if;
 if p_settlement_type='credit_note' and (p_cash_account_id is not null or p_payment_method is not null) then raise exception 'Credit notes do not use refund payment details.'; end if;
 if p_settlement_type='refund' and (p_payment_method is null or p_payment_method not in ('cash','mobile_money','card','bank_transfer','other')) then raise exception 'Choose a valid refund payment method.'; end if;
 select * into s from public.sales where business_id=p_business_id and id=p_sale_id for update;
 if not found or s.status<>'completed' then raise exception 'Only completed sales can be returned.'; end if;

 -- Validate every line and calculate incremental value from cumulative quantity, avoiding rounding gains across partial returns.
 for ln in select value from jsonb_array_elements(p_lines) loop
  begin q:=(ln->>'quantity')::numeric; uid:=(ln->>'sale_item_id')::uuid; exception when others then raise exception 'Invalid sale item or quantity in return.'; end;
  if q is null or q<=0 or q<>round(q,4) then raise exception 'Return quantity must be positive with up to four decimal places.'; end if;
  select * into it from public.sale_items where business_id=p_business_id and sale_id=p_sale_id and id=uid;
  if not found then raise exception 'A selected line does not belong to this sale.'; end if;
  disp:=coalesce(ln->>'disposition','');
  if it.item_type_snapshot='service' and disp<>'not_applicable' then raise exception 'Services use not_applicable disposition.'; end if;
  if it.item_type_snapshot='product' and disp not in ('restock','damaged','quarantine','write_off') then raise exception 'Choose a disposition for each returned product.'; end if;
  if exists(select 1 from jsonb_array_elements(p_lines) x where x.value->>'sale_item_id'=uid::text group by x.value->>'sale_item_id' having count(*)>1) then raise exception 'Each sale line can appear only once in a return.'; end if;
  select coalesce(sum(ri.quantity),0) into prev_q from public.sales_return_items ri join public.sales_returns sr on sr.business_id=ri.business_id and sr.id=ri.return_id
   where ri.business_id=p_business_id and ri.sale_item_id=uid and sr.status='completed';
  if prev_q+q>it.quantity then raise exception 'Return quantity exceeds remaining sold quantity for %.',it.item_name_snapshot; end if;
  sub:=round(it.line_subtotal_minor::numeric*(prev_q+q)/it.quantity)-round(it.line_subtotal_minor::numeric*prev_q/it.quantity);
  disc:=round(it.line_discount_minor::numeric*(prev_q+q)/it.quantity)-round(it.line_discount_minor::numeric*prev_q/it.quantity);
  tax:=round(it.line_tax_minor::numeric*(prev_q+q)/it.quantity)-round(it.line_tax_minor::numeric*prev_q/it.quantity);
  val:=sub-disc+tax;
  ts:=ts+sub; td:=td+disc; tt:=tt+tax; tv:=tv+val;
 end loop;
 if tv<=0 then raise exception 'Return value must be greater than zero.'; end if;
 if p_settlement_type='credit_note' and s.customer_contact_id is null then raise exception 'A registered customer is required for a credit note.'; end if;

 select
  greatest(0,s.amount_paid_minor-coalesce(sum(sr.refunded_minor),0)-coalesce(sum(cn.issued_minor),0)),
  greatest(0,s.total_minor-s.amount_paid_minor-coalesce(sum(sr.total_minor-sr.refunded_minor-coalesce(cn.issued_minor,0)),0))
 into paid_left,debt_left
 from public.sales_returns sr left join public.customer_credit_notes cn on cn.business_id=sr.business_id and cn.source_return_id=sr.id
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
  perform 1 from public.cash_accounts where business_id=p_business_id and id=p_cash_account_id and is_active and currency_code=s.currency_code for update;
  if not found then raise exception 'Select an active cash account in the sale currency.'; end if;
  if refund>coalesce((select balance_minor from public.cash_account_balances where business_id=p_business_id and cash_account_id=p_cash_account_id),0) then raise exception 'Insufficient balance in the selected cash account.'; end if;
 end if;

 rno:='RET-'||to_char(clock_timestamp(),'YYYYMMDD')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));
 insert into public.sales_returns(business_id,sale_id,location_id,return_number,customer_contact_id,currency_code,settlement_type,reason,
  subtotal_minor,discount_minor,tax_minor,total_minor,refunded_minor,refund_cash_account_id,refund_payment_method,refund_reference,processed_by)
 values(p_business_id,p_sale_id,s.location_id,rno,s.customer_contact_id,s.currency_code,p_settlement_type,nullif(btrim(p_reason),''),
  ts,td,tt,tv,refund,case when refund>0 then p_cash_account_id end,case when refund>0 then p_payment_method end,nullif(btrim(p_reference),''),u)
 returning id into rid;

 for ln in select value from jsonb_array_elements(p_lines) loop
  uid:=(ln->>'sale_item_id')::uuid; q:=(ln->>'quantity')::numeric; disp:=ln->>'disposition';
  select * into it from public.sale_items where business_id=p_business_id and id=uid;
  select coalesce(sum(ri.quantity),0) into prev_q from public.sales_return_items ri join public.sales_returns sr on sr.business_id=ri.business_id and sr.id=ri.return_id
   where ri.business_id=p_business_id and ri.sale_item_id=uid and sr.id<>rid and sr.status='completed';
  sub:=round(it.line_subtotal_minor::numeric*(prev_q+q)/it.quantity)-round(it.line_subtotal_minor::numeric*prev_q/it.quantity);
  disc:=round(it.line_discount_minor::numeric*(prev_q+q)/it.quantity)-round(it.line_discount_minor::numeric*prev_q/it.quantity);
  tax:=round(it.line_tax_minor::numeric*(prev_q+q)/it.quantity)-round(it.line_tax_minor::numeric*prev_q/it.quantity);
  val:=sub-disc+tax;
  insert into public.sales_return_items(business_id,return_id,sale_item_id,catalog_item_id,item_name_snapshot,sku_snapshot,item_type_snapshot,unit_label_snapshot,quantity,disposition,subtotal_minor,discount_minor,tax_minor,total_minor)
  values(p_business_id,rid,uid,it.catalog_item_id,it.item_name_snapshot,it.sku_snapshot,it.item_type_snapshot,it.unit_label_snapshot,q,disp,sub,disc,tax,val);
  if it.item_type_snapshot='product' and disp='restock' then
   insert into public.location_inventory_stock(business_id,location_id,catalog_item_id,created_by)
   values(p_business_id,s.location_id,it.catalog_item_id,u) on conflict(business_id,location_id,catalog_item_id) do nothing;
   select * into st from public.location_inventory_stock where business_id=p_business_id and location_id=s.location_id and catalog_item_id=it.catalog_item_id for update;
   after_qty:=st.quantity_on_hand+q;
   update public.location_inventory_stock set quantity_on_hand=after_qty,updated_at=now()
    where business_id=p_business_id and location_id=s.location_id and catalog_item_id=it.catalog_item_id;
   insert into public.location_inventory_movements(business_id,location_id,catalog_item_id,movement_type,quantity,quantity_before,quantity_after,unit_cost_minor,notes,created_by)
   values(p_business_id,s.location_id,it.catalog_item_id,'received',q,st.quantity_on_hand,after_qty,st.average_unit_cost_minor,'Customer return '||rno||' — restocked',u);
  end if;
 end loop;

 if p_settlement_type='credit_note' and settlement_excess>0 then
  cnno:='CN-'||to_char(clock_timestamp(),'YYYYMMDD')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,8));
  insert into public.customer_credit_notes(business_id,customer_contact_id,source_return_id,credit_note_number,currency_code,issued_minor,remaining_minor,issued_by)
  values(p_business_id,s.customer_contact_id,rid,cnno,s.currency_code,least(settlement_excess,paid_left),least(settlement_excess,paid_left),u) returning id into cnid;
  update public.sales_returns set credit_note_id=cnid where business_id=p_business_id and id=rid;
 elsif refund>0 then
  insert into public.cash_transactions(business_id,cash_account_id,transaction_type,amount_minor,description,reference,transaction_date,notes,created_by,source_type,source_id)
  values(p_business_id,p_cash_account_id,'expense',refund,'Sales return refund — '||rno,nullif(btrim(p_reference),''),current_date,nullif(btrim(p_reason),''),u,'sale_refund',rid);
 end if;
 return rid;
end;
$fn$;

create or replace function public.process_sale_return(p_business_id uuid,p_sale_id uuid,p_lines jsonb,p_settlement_type text,
 p_cash_account_id uuid default null,p_payment_method text default null,p_reference text default null,p_reason text default null)
returns uuid language sql set search_path='' as $fn$
 select private.process_sale_return(p_business_id,p_sale_id,p_lines,p_settlement_type,p_cash_account_id,p_payment_method,p_reference,p_reason);
$fn$;

create or replace function private.redeem_customer_credit_note(p_business_id uuid,p_credit_note_id uuid,p_sale_id uuid,p_amount_minor bigint)
returns uuid language plpgsql security definer set search_path=''
as $fn$
declare u uuid:=(select auth.uid()); n public.customer_credit_notes%rowtype; s public.sales%rowtype; pid uuid;
begin
 if u is null then raise exception 'Authentication is required.'; end if;
 if not private.has_business_role(p_business_id,array['owner','admin','manager','accountant']::text[]) then raise exception 'You do not have permission to redeem credit notes.'; end if;
 if p_amount_minor is null or p_amount_minor<=0 then raise exception 'Enter a positive redemption amount.'; end if;
 select * into n from public.customer_credit_notes where business_id=p_business_id and id=p_credit_note_id for update;
 if not found or n.remaining_minor<p_amount_minor then raise exception 'Credit note not found or insufficient remaining value.'; end if;
 select * into s from public.sales where business_id=p_business_id and id=p_sale_id for update;
 if not found or s.status<>'completed' then raise exception 'Select a completed sale.'; end if;
 if s.customer_contact_id is distinct from n.customer_contact_id then raise exception 'Credit note and sale must belong to the same customer.'; end if;
 if s.currency_code<>n.currency_code then raise exception 'Credit note and sale currencies must match.'; end if;
 if p_amount_minor>s.total_minor-s.amount_paid_minor then raise exception 'Redemption exceeds sale outstanding balance.'; end if;
 insert into public.sale_payments(business_id,sale_id,amount_minor,payment_method,reference,notes,received_by)
 values(p_business_id,p_sale_id,p_amount_minor,'other','Credit note '||n.credit_note_number,'Redeemed customer credit note',u) returning id into pid;
 update public.sales set amount_paid_minor=amount_paid_minor+p_amount_minor,updated_at=now() where business_id=p_business_id and id=p_sale_id;
 update public.customer_credit_notes set remaining_minor=remaining_minor-p_amount_minor,
 status=case when remaining_minor-p_amount_minor=0 then 'redeemed' else 'partially_redeemed' end where business_id=p_business_id and id=p_credit_note_id;
 insert into public.customer_credit_note_redemptions(business_id,credit_note_id,sale_id,sale_payment_id,amount_minor,redeemed_by)
 values(p_business_id,p_credit_note_id,p_sale_id,pid,p_amount_minor,u);
 return pid;
end;
$fn$;
create or replace function public.redeem_customer_credit_note(p_business_id uuid,p_credit_note_id uuid,p_sale_id uuid,p_amount_minor bigint)
returns uuid language sql set search_path='' as $fn$
 select private.redeem_customer_credit_note(p_business_id,p_credit_note_id,p_sale_id,p_amount_minor);
$fn$;

revoke all on function private.process_sale_return(uuid,uuid,jsonb,text,uuid,text,text,text) from public,anon,authenticated;
revoke all on function public.process_sale_return(uuid,uuid,jsonb,text,uuid,text,text,text) from public,anon;
grant execute on function private.process_sale_return(uuid,uuid,jsonb,text,uuid,text,text,text) to authenticated;
grant execute on function public.process_sale_return(uuid,uuid,jsonb,text,uuid,text,text,text) to authenticated;
revoke all on function private.redeem_customer_credit_note(uuid,uuid,uuid,bigint) from public,anon,authenticated;
revoke all on function public.redeem_customer_credit_note(uuid,uuid,uuid,bigint) from public,anon;
grant execute on function private.redeem_customer_credit_note(uuid,uuid,uuid,bigint) to authenticated;
grant execute on function public.redeem_customer_credit_note(uuid,uuid,uuid,bigint) to authenticated;

create or replace view public.customer_account_ledger with(security_invoker=true) as
with events as (
 select s.business_id,s.customer_contact_id,s.id event_id,s.id sale_id,'sale'::text event_type,s.sale_date event_date,s.sale_number,s.receipt_number,
 ('Sale '||s.sale_number)::text description,s.total_minor::bigint debit_minor,0::bigint credit_minor,0 priority
 from public.sales s where s.status='completed' and s.customer_contact_id is not null
 union all
 select p.business_id,s.customer_contact_id,p.id,s.id,'payment'::text,p.received_at,s.sale_number,s.receipt_number,
 ('Payment received for sale '||s.sale_number)::text,0::bigint,p.amount_minor::bigint,1
 from public.sale_payments p join public.sales s on s.business_id=p.business_id and s.id=p.sale_id
 where s.status='completed' and s.customer_contact_id is not null
 union all
 select r.business_id,r.customer_contact_id,r.id,r.sale_id,'return'::text,r.processed_at,s.sale_number,s.receipt_number,
 ('Return '||r.return_number)::text,0::bigint,(case when r.settlement_type='refund' then r.total_minor-r.refunded_minor else r.total_minor end)::bigint,2
 from public.sales_returns r join public.sales s on s.business_id=r.business_id and s.id=r.sale_id
 where r.status='completed' and r.customer_contact_id is not null
)
select e.business_id,e.customer_contact_id,c.name customer_name,e.event_id,e.sale_id,e.event_type,e.event_date,e.sale_number,e.receipt_number,e.description,
 e.debit_minor,e.credit_minor,sum(e.debit_minor-e.credit_minor) over(partition by e.business_id,e.customer_contact_id order by e.event_date,e.priority,e.event_id rows unbounded preceding)::bigint balance_minor
from events e join public.business_contacts c on c.business_id=e.business_id and c.id=e.customer_contact_id;
revoke all on public.customer_account_ledger from public,anon;
grant select on public.customer_account_ledger to authenticated;

-- Extend MA5 append-only activity history to every new MA6 table.
do $audit$ declare t text; begin
 foreach t in array array['sales_returns','sales_return_items','customer_credit_notes','customer_credit_note_redemptions'] loop
  execute format('drop trigger if exists %I on public.%I','ma5_audit_'||t,t);
  execute format('create trigger %I after insert or update or delete on public.%I for each row execute function private.capture_business_activity()','ma5_audit_'||t,t);
 end loop;
end $audit$;
