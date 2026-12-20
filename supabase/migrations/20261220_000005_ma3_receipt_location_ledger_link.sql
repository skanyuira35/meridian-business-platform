alter table public.purchase_receipt_items
  add column if not exists location_inventory_movement_id uuid
  references public.location_inventory_movements(id);

create index if not exists purchase_receipt_items_location_movement_idx
  on public.purchase_receipt_items(location_inventory_movement_id)
  where location_inventory_movement_id is not null;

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
      quantity_received,unit_cost_minor,inventory_movement_id,location_inventory_movement_id
    ) values(p_business_id,v_receipt_id,p_order_id,v_order_item_id,v_catalog_item_id,v_quantity,v_unit_cost,null,v_movement_id);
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
