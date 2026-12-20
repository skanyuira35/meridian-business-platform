-- MA3: route stock-changing operations through location inventory.
-- Existing business-wide inventory remains a compatibility mirror for the default location.

create or replace function private.record_location_inventory_movement(
  p_business_id uuid,
  p_location_id uuid,
  p_catalog_item_id uuid,
  p_movement_type text,
  p_quantity numeric,
  p_unit_cost_minor numeric,
  p_notes text
) returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := (select auth.uid());
  v_current numeric(20,4);
  v_after numeric(20,4);
  v_average numeric(20,4);
  v_recorded numeric(20,4);
  v_movement_id uuid;
  v_has_movements boolean;
  v_item_type text;
begin
  if v_user_id is null then raise exception 'Authentication is required.'; end if;
  if not private.has_business_role(p_business_id, array['owner','admin','manager']::text[]) then
    raise exception 'You do not have permission to manage inventory for this business.';
  end if;
  if p_movement_type not in ('opening','received','issued','adjustment_in','adjustment_out') then
    raise exception 'Invalid inventory movement type.';
  end if;
  if p_quantity is null or p_quantity <= 0 or p_quantity <> round(p_quantity,4) then
    raise exception 'Quantity must be positive with no more than four decimal places.';
  end if;
  if p_unit_cost_minor is not null and (p_unit_cost_minor < 0 or p_unit_cost_minor <> round(p_unit_cost_minor,4)) then
    raise exception 'Unit cost must be zero or greater with no more than four decimal places.';
  end if;
  if p_movement_type in ('issued','adjustment_out') and p_unit_cost_minor is not null then
    raise exception 'Unit cost is calculated from the current average cost for stock leaving inventory.';
  end if;
  if p_notes is not null and char_length(p_notes) > 1000 then raise exception 'Notes cannot exceed 1000 characters.'; end if;

  select ci.item_type into v_item_type
  from public.catalog_items ci
  where ci.id=p_catalog_item_id and ci.business_id=p_business_id
  for update;
  if not found then raise exception 'The selected catalogue item does not belong to this business.'; end if;
  if v_item_type <> 'product' then raise exception 'Inventory can only be tracked for physical products.'; end if;

  if not exists (
    select 1 from public.business_locations l
    where l.id=p_location_id and l.business_id=p_business_id and l.is_active
  ) then raise exception 'Select an active location in this business.'; end if;

  insert into public.location_inventory_stock(business_id,location_id,catalog_item_id,created_by)
  values(p_business_id,p_location_id,p_catalog_item_id,v_user_id)
  on conflict(business_id,location_id,catalog_item_id) do nothing;

  select s.quantity_on_hand,s.average_unit_cost_minor
  into v_current,v_average
  from public.location_inventory_stock s
  where s.business_id=p_business_id and s.location_id=p_location_id and s.catalog_item_id=p_catalog_item_id
  for update;

  if p_movement_type='opening' then
    select exists(select 1 from public.location_inventory_movements m
      where m.business_id=p_business_id and m.location_id=p_location_id and m.catalog_item_id=p_catalog_item_id)
    into v_has_movements;
    if v_current <> 0 or v_has_movements then raise exception 'Opening stock can only be recorded before other stock movements.'; end if;
  end if;
  if p_movement_type in ('issued','adjustment_out') and p_quantity>v_current then
    raise exception 'Insufficient stock at this location. Available quantity: %',v_current;
  end if;

  if p_movement_type in ('opening','received','adjustment_in') then v_after:=v_current+p_quantity;
  else v_after:=v_current-p_quantity; end if;

  v_recorded:=p_unit_cost_minor;
  if p_movement_type in ('opening','received','adjustment_in') and p_unit_cost_minor is not null then
    if v_current=0 or v_average is null then v_average:=p_unit_cost_minor;
    else v_average:=round(((v_current*v_average)+(p_quantity*p_unit_cost_minor))/v_after,4); end if;
  end if;
  if p_movement_type in ('issued','adjustment_out') then v_recorded:=v_average; end if;

  update public.location_inventory_stock
  set quantity_on_hand=v_after,average_unit_cost_minor=v_average,updated_at=pg_catalog.now()
  where business_id=p_business_id and location_id=p_location_id and catalog_item_id=p_catalog_item_id;

  insert into public.location_inventory_movements(
    business_id,location_id,catalog_item_id,movement_type,quantity,quantity_before,quantity_after,
    unit_cost_minor,notes,created_by
  ) values (
    p_business_id,p_location_id,p_catalog_item_id,p_movement_type,p_quantity,v_current,v_after,
    v_recorded,nullif(btrim(p_notes),''),v_user_id
  ) returning id into v_movement_id;
  return v_movement_id;
end;
$function$;

create or replace function public.record_location_inventory_movement(
  p_business_id uuid,p_location_id uuid,p_catalog_item_id uuid,p_movement_type text,
  p_quantity numeric,p_unit_cost_minor numeric default null,p_notes text default null
) returns uuid
language sql
set search_path=''
as $function$
  select private.record_location_inventory_movement(
    p_business_id,p_location_id,p_catalog_item_id,p_movement_type,p_quantity,p_unit_cost_minor,p_notes
  );
$function$;

create or replace function private.set_location_inventory_reorder_level(
  p_business_id uuid,p_location_id uuid,p_catalog_item_id uuid,p_reorder_level numeric
) returns uuid
language plpgsql
security definer
set search_path=''
as $function$
declare v_user_id uuid := (select auth.uid()); v_stock_id uuid; v_item_type text;
begin
  if v_user_id is null then raise exception 'Authentication is required.'; end if;
  if not private.has_business_role(p_business_id,array['owner','admin','manager']::text[]) then
    raise exception 'You do not have permission to manage inventory for this business.';
  end if;
  if p_reorder_level is not null and (p_reorder_level<0 or p_reorder_level<>round(p_reorder_level,4)) then
    raise exception 'Reorder level must be zero or greater with no more than four decimal places.';
  end if;
  select ci.item_type into v_item_type from public.catalog_items ci
  where ci.id=p_catalog_item_id and ci.business_id=p_business_id for update;
  if not found or v_item_type<>'product' then raise exception 'Select a physical product in this business.'; end if;
  if not exists(select 1 from public.business_locations l where l.id=p_location_id and l.business_id=p_business_id and l.is_active) then
    raise exception 'Select an active location in this business.';
  end if;
  insert into public.location_inventory_stock(business_id,location_id,catalog_item_id,reorder_level,created_by)
  values(p_business_id,p_location_id,p_catalog_item_id,p_reorder_level,v_user_id)
  on conflict(business_id,location_id,catalog_item_id) do update
    set reorder_level=excluded.reorder_level,updated_at=pg_catalog.now()
  returning id into v_stock_id;
  return v_stock_id;
end;
$function$;

create or replace function public.set_location_inventory_reorder_level(
  p_business_id uuid,p_location_id uuid,p_catalog_item_id uuid,p_reorder_level numeric
) returns uuid
language sql
set search_path=''
as $function$
  select private.set_location_inventory_reorder_level(p_business_id,p_location_id,p_catalog_item_id,p_reorder_level);
$function$;

create or replace function public.update_sale_location(
  p_business_id uuid,p_sale_id uuid,p_location_id uuid
) returns uuid
language plpgsql
security definer
set search_path=''
as $function$
declare v_user_id uuid := (select auth.uid()); v_status text;
begin
  if v_user_id is null then raise exception 'Authentication is required.'; end if;
  if not private.has_business_role(p_business_id,array['owner','admin','manager','accountant','staff']::text[]) then
    raise exception 'You do not have permission to update sales for this business.';
  end if;
  if not exists(select 1 from public.business_locations l where l.id=p_location_id and l.business_id=p_business_id and l.is_active) then
    raise exception 'Select an active location in this business.';
  end if;
  select s.status into v_status from public.sales s
  where s.id=p_sale_id and s.business_id=p_business_id and
    (s.created_by=v_user_id or private.has_business_role(p_business_id,array['owner','admin','manager','accountant']::text[]))
  for update;
  if not found then raise exception 'Sale not found or access denied.'; end if;
  if v_status<>'draft' then raise exception 'Only draft sales can change location.'; end if;
  update public.sales set location_id=p_location_id,updated_at=pg_catalog.now()
  where id=p_sale_id and business_id=p_business_id;
  return p_sale_id;
end;
$function$;

create or replace function private.complete_sale(p_business_id uuid,p_sale_id uuid)
returns text
language plpgsql
security definer
set search_path=''
as $function$
declare
  v_user_id uuid := (select auth.uid());
  v_role text;
  v_sale_status text;
  v_created_by uuid;
  v_sale_number text;
  v_location_id uuid;
  v_receipt_number text;
  v_product record;
  v_quantity_before numeric(20,4);
  v_quantity_to_issue numeric(20,4);
  v_average_cost numeric(20,4);
begin
  if v_user_id is null then raise exception 'Authentication is required.'; end if;
  select bm.role into v_role from public.business_memberships bm
  where bm.business_id=p_business_id and bm.user_id=v_user_id;
  if v_role is null or v_role not in ('owner','admin','manager','accountant','staff') then
    raise exception 'You do not have permission to complete sales for this business.';
  end if;

  select s.status,s.created_by,s.sale_number,s.location_id
  into v_sale_status,v_created_by,v_sale_number,v_location_id
  from public.sales s where s.id=p_sale_id and s.business_id=p_business_id for update;
  if not found then raise exception 'The selected sale was not found in this business.'; end if;
  if v_sale_status<>'draft' then raise exception 'Only draft sales can be completed.'; end if;
  if v_role='staff' and v_created_by<>v_user_id then raise exception 'Staff can only complete draft sales they created.'; end if;
  if not exists(select 1 from public.business_locations l where l.id=v_location_id and l.business_id=p_business_id and l.is_active) then
    raise exception 'The sale location is no longer active. Reassign the draft to an active location.';
  end if;
  if not exists(select 1 from public.sale_items si where si.business_id=p_business_id and si.sale_id=p_sale_id) then
    raise exception 'A sale must contain at least one item before it can be completed.';
  end if;
  if exists(
    select 1 from public.sale_items si join public.catalog_items ci on ci.id=si.catalog_item_id and ci.business_id=si.business_id
    where si.business_id=p_business_id and si.sale_id=p_sale_id
      and (ci.is_active is not true or ci.item_type<>si.item_type_snapshot)
  ) then raise exception 'A sale contains a catalogue item that is inactive or has changed type.'; end if;

  insert into public.location_inventory_stock(business_id,location_id,catalog_item_id,created_by)
  select distinct si.business_id,v_location_id,si.catalog_item_id,v_user_id
  from public.sale_items si
  where si.business_id=p_business_id and si.sale_id=p_sale_id and si.item_type_snapshot='product'
  order by si.catalog_item_id
  on conflict(business_id,location_id,catalog_item_id) do nothing;

  for v_product in
    select si.catalog_item_id,sum(si.quantity)::numeric(20,4) quantity_to_issue
    from public.sale_items si where si.business_id=p_business_id and si.sale_id=p_sale_id
      and si.item_type_snapshot='product'
    group by si.catalog_item_id order by si.catalog_item_id
  loop
    select st.quantity_on_hand into v_quantity_before
    from public.location_inventory_stock st
    where st.business_id=p_business_id and st.location_id=v_location_id and st.catalog_item_id=v_product.catalog_item_id
    for update;
    v_quantity_to_issue:=v_product.quantity_to_issue;
    if v_quantity_before<v_quantity_to_issue then
      raise exception 'Insufficient stock at the sale location. Available: %, required: %.',v_quantity_before,v_quantity_to_issue;
    end if;
  end loop;

  for v_product in
    select si.catalog_item_id,sum(si.quantity)::numeric(20,4) quantity_to_issue
    from public.sale_items si where si.business_id=p_business_id and si.sale_id=p_sale_id
      and si.item_type_snapshot='product'
    group by si.catalog_item_id order by si.catalog_item_id
  loop
    select st.average_unit_cost_minor into v_average_cost
    from public.location_inventory_stock st
    where st.business_id=p_business_id and st.location_id=v_location_id and st.catalog_item_id=v_product.catalog_item_id;
    perform private.record_location_inventory_movement(
      p_business_id,v_location_id,v_product.catalog_item_id,'issued',v_product.quantity_to_issue,null,
      pg_catalog.left('Sale '||v_sale_number||' completed.',1000)
    );
  end loop;

  v_receipt_number:='R-'||pg_catalog.to_char(pg_catalog.clock_timestamp(),'YYYYMMDD')||'-'||
    pg_catalog.upper(pg_catalog.substr(pg_catalog.replace(pg_catalog.gen_random_uuid()::text,'-',''),1,8));
  update public.sales set status='completed',receipt_number=v_receipt_number,completed_by=v_user_id,
    completed_at=pg_catalog.now(),updated_at=pg_catalog.now()
  where id=p_sale_id and business_id=p_business_id;
  return v_receipt_number;
end;
$function$;

create or replace function private.receive_purchase_order_at_location(
  p_business_id uuid,p_order_id uuid,p_location_id uuid,p_receipt_number text,p_notes text,p_items jsonb
) returns uuid
language plpgsql
security definer
set search_path=''
as $function$
declare
  v_user_id uuid := (select auth.uid());
  v_order_status text;
  v_receipt_id uuid;
  v_item jsonb;
  v_order_item_id uuid;
  v_quantity numeric(20,4);
  v_remaining numeric(20,4);
  v_unit_cost bigint;
  v_catalog_item_id uuid;
  v_movement_id uuid;
  v_count integer:=0;
  v_all_received boolean;
begin
  if v_user_id is null then raise exception 'Authentication is required.'; end if;
  if not private.has_business_role(p_business_id,array['owner','admin','manager']::text[]) then
    raise exception 'Only an owner, admin or manager can receive purchase orders.';
  end if;
  if p_receipt_number is null or char_length(btrim(p_receipt_number)) not between 1 and 40 then raise exception 'Receipt number must contain between 1 and 40 characters.'; end if;
  if p_notes is not null and char_length(p_notes)>3000 then raise exception 'Notes cannot exceed 3000 characters.'; end if;
  if p_items is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 or jsonb_array_length(p_items)>500 then
    raise exception 'Add between one and 500 received product lines.';
  end if;
  if not exists(select 1 from public.business_locations l where l.id=p_location_id and l.business_id=p_business_id and l.is_active) then
    raise exception 'Select an active receiving location in this business.';
  end if;
  select status into v_order_status from public.purchase_orders
  where id=p_order_id and business_id=p_business_id for update;
  if not found then raise exception 'Purchase order not found for this business.'; end if;
  if v_order_status not in ('approved','partially_received') then raise exception 'Only approved or partially received purchase orders can be received.'; end if;

  insert into public.purchase_receipts(business_id,purchase_order_id,receipt_number,notes,received_by,location_id)
  values(p_business_id,p_order_id,btrim(p_receipt_number),nullif(btrim(p_notes),''),v_user_id,p_location_id)
  returning id into v_receipt_id;

  for v_item in select value from jsonb_array_elements(p_items) loop
    v_order_item_id:=(v_item->>'purchase_order_item_id')::uuid;
    v_quantity:=(v_item->>'quantity_received')::numeric;
    if v_quantity is null or v_quantity<=0 or v_quantity<>round(v_quantity,4) then raise exception 'Received quantities must be positive with no more than four decimal places.'; end if;
    select i.catalog_item_id,i.quantity_ordered-i.quantity_received,i.unit_cost_minor
    into v_catalog_item_id,v_remaining,v_unit_cost
    from public.purchase_order_items i
    where i.id=v_order_item_id and i.business_id=p_business_id and i.purchase_order_id=p_order_id for update;
    if not found then raise exception 'A receipt line does not belong to this purchase order.'; end if;
    if v_quantity>v_remaining then raise exception 'Received quantity exceeds the outstanding quantity for one or more products.'; end if;
    v_movement_id:=private.record_location_inventory_movement(
      p_business_id,p_location_id,v_catalog_item_id,'received',v_quantity,v_unit_cost::numeric,
      'Purchase receipt '||btrim(p_receipt_number)
    );
    insert into public.purchase_receipt_items(
      business_id,purchase_receipt_id,purchase_order_id,purchase_order_item_id,catalog_item_id,
      quantity_received,unit_cost_minor,inventory_movement_id
    ) values(p_business_id,v_receipt_id,p_order_id,v_order_item_id,v_catalog_item_id,v_quantity,v_unit_cost,v_movement_id);
    update public.purchase_order_items set quantity_received=quantity_received+v_quantity
    where id=v_order_item_id and business_id=p_business_id and purchase_order_id=p_order_id;
    v_count:=v_count+1;
  end loop;
  if v_count=0 then raise exception 'A receipt must contain at least one product.'; end if;
  select not exists(select 1 from public.purchase_order_items i where i.business_id=p_business_id and i.purchase_order_id=p_order_id and i.quantity_received<i.quantity_ordered)
  into v_all_received;
  update public.purchase_orders set status=case when v_all_received then 'received' else 'partially_received' end
  where id=p_order_id and business_id=p_business_id;
  return v_receipt_id;
end;
$function$;

create or replace function public.receive_purchase_order_at_location(
  p_business_id uuid,p_order_id uuid,p_location_id uuid,p_receipt_number text,p_notes text,p_items jsonb
) returns uuid
language sql
set search_path=''
as $function$
  select private.receive_purchase_order_at_location(p_business_id,p_order_id,p_location_id,p_receipt_number,p_notes,p_items);
$function$;

revoke all on function private.record_location_inventory_movement(uuid,uuid,uuid,text,numeric,numeric,text) from public, anon;
revoke all on function private.set_location_inventory_reorder_level(uuid,uuid,uuid,numeric) from public, anon;
revoke all on function private.receive_purchase_order_at_location(uuid,uuid,uuid,text,text,jsonb) from public, anon;
grant execute on function private.record_location_inventory_movement(uuid,uuid,uuid,text,numeric,numeric,text) to authenticated;
grant execute on function private.set_location_inventory_reorder_level(uuid,uuid,uuid,numeric) to authenticated;
grant execute on function private.receive_purchase_order_at_location(uuid,uuid,uuid,text,text,jsonb) to authenticated;

revoke all on function public.record_location_inventory_movement(uuid,uuid,uuid,text,numeric,numeric,text) from public, anon;
revoke all on function public.set_location_inventory_reorder_level(uuid,uuid,uuid,numeric) from public, anon;
revoke all on function public.update_sale_location(uuid,uuid,uuid) from public, anon;
revoke all on function public.receive_purchase_order_at_location(uuid,uuid,uuid,text,text,jsonb) from public, anon;
grant execute on function public.record_location_inventory_movement(uuid,uuid,uuid,text,numeric,numeric,text) to authenticated;
grant execute on function public.set_location_inventory_reorder_level(uuid,uuid,uuid,numeric) to authenticated;
grant execute on function public.update_sale_location(uuid,uuid,uuid) to authenticated;
grant execute on function public.receive_purchase_order_at_location(uuid,uuid,uuid,text,text,jsonb) to authenticated;
