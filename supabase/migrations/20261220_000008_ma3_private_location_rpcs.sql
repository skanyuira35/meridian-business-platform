create or replace function private.create_business_location(
 p_business_id uuid,p_name text,p_code text default null,p_address text default null
) returns uuid
language plpgsql
security definer
set search_path=''
as $function$
declare
  v_user_id uuid := (select auth.uid());
  v_billing_account_id uuid;
  v_plan_id text;
  v_limit bigint;
  v_mode text;
  v_location_id uuid;
begin
  if v_user_id is null then raise exception 'Authentication is required.'; end if;
  if not private.has_business_role(p_business_id,array['owner','admin','manager']::text[]) then
    raise exception 'You do not have permission to manage locations for this business.';
  end if;
  if p_name is null or char_length(btrim(p_name)) not between 1 and 120 then raise exception 'Location name must contain between 1 and 120 characters.'; end if;
  if p_code is not null and char_length(btrim(p_code)) not between 1 and 32 then raise exception 'Location code must contain between 1 and 32 characters.'; end if;
  if p_address is not null and char_length(btrim(p_address))>300 then raise exception 'Location address cannot exceed 300 characters.'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_business_id::text,0));
  select bab.billing_account_id into v_billing_account_id from public.billing_account_businesses bab where bab.business_id=p_business_id;
  if v_billing_account_id is null then raise exception 'This business is not linked to a billing account. Refresh subscription setup before adding a location.'; end if;
  select s.plan_id into v_plan_id from public.subscriptions s
  where s.billing_account_id=v_billing_account_id and s.status in ('active','trialing')
  order by s.created_at desc limit 1 for update;
  if v_plan_id is null then raise exception 'An active subscription is required to add a location.'; end if;
  select pe.numeric_value,pe.enforcement_mode into v_limit,v_mode
  from public.plan_entitlements pe where pe.plan_id=v_plan_id and pe.entitlement_key='locations.per_business';
  if v_mode is distinct from 'hard' or v_limit is null or v_limit<1 then raise exception 'Location capacity is not configured for this subscription.'; end if;
  if (select count(*) from public.business_locations l where l.business_id=p_business_id and l.is_active)>=v_limit then
    raise exception 'This business has reached its location limit for the current plan.';
  end if;
  insert into public.business_locations(business_id,name,code,address,is_default,created_by)
  values(p_business_id,btrim(p_name),nullif(btrim(p_code),''),nullif(btrim(p_address),''),false,v_user_id)
  returning id into v_location_id;
  return v_location_id;
end;
$function$;

create or replace function public.create_business_location(
 p_business_id uuid,p_name text,p_code text default null,p_address text default null
) returns uuid
language sql
set search_path=''
as $function$
 select private.create_business_location(p_business_id,p_name,p_code,p_address);
$function$;

create or replace function private.transfer_location_stock(
 p_business_id uuid,p_source_location_id uuid,p_destination_location_id uuid,
 p_catalog_item_id uuid,p_quantity numeric,p_transfer_number text,p_notes text default null
) returns uuid
language plpgsql
security definer
set search_path=''
as $function$
declare
  v_user_id uuid := (select auth.uid());
  v_source_qty numeric(20,4);
  v_dest_qty numeric(20,4);
  v_source_cost numeric(20,4);
  v_dest_cost numeric(20,4);
  v_transfer_id uuid;
  v_source_movement_id uuid;
  v_dest_movement_id uuid;
  v_new_dest_qty numeric(20,4);
  v_new_dest_cost numeric(20,4);
begin
  if v_user_id is null then raise exception 'Authentication is required.'; end if;
  if not private.has_business_role(p_business_id,array['owner','admin','manager']::text[]) then raise exception 'Only an owner, admin or manager can transfer stock between locations.'; end if;
  if p_source_location_id=p_destination_location_id then raise exception 'Source and destination locations must be different.'; end if;
  if p_quantity is null or p_quantity<=0 or p_quantity<>round(p_quantity,4) then raise exception 'Transfer quantity must be positive with no more than four decimal places.'; end if;
  if p_transfer_number is null or char_length(btrim(p_transfer_number)) not between 1 and 40 then raise exception 'Transfer number must contain between 1 and 40 characters.'; end if;
  if p_notes is not null and char_length(p_notes)>1000 then raise exception 'Transfer notes cannot exceed 1000 characters.'; end if;
  if not exists(select 1 from public.business_locations l where l.id=p_source_location_id and l.business_id=p_business_id and l.is_active)
     or not exists(select 1 from public.business_locations l where l.id=p_destination_location_id and l.business_id=p_business_id and l.is_active) then
    raise exception 'Both locations must be active locations belonging to this business.';
  end if;
  if not exists(select 1 from public.catalog_items ci where ci.id=p_catalog_item_id and ci.business_id=p_business_id and ci.item_type='product') then
    raise exception 'The selected catalogue item is not an inventory product in this business.';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_business_id::text||':'||p_catalog_item_id::text,0));
  insert into public.location_inventory_stock(business_id,location_id,catalog_item_id,created_by)
  values(p_business_id,p_source_location_id,p_catalog_item_id,v_user_id),(p_business_id,p_destination_location_id,p_catalog_item_id,v_user_id)
  on conflict(business_id,location_id,catalog_item_id) do nothing;
  select quantity_on_hand,average_unit_cost_minor into v_source_qty,v_source_cost
  from public.location_inventory_stock where business_id=p_business_id and location_id=p_source_location_id and catalog_item_id=p_catalog_item_id for update;
  select quantity_on_hand,average_unit_cost_minor into v_dest_qty,v_dest_cost
  from public.location_inventory_stock where business_id=p_business_id and location_id=p_destination_location_id and catalog_item_id=p_catalog_item_id for update;
  if v_source_qty<p_quantity then raise exception 'Insufficient stock at the source location. Available: %, required: %.',v_source_qty,p_quantity; end if;
  v_new_dest_qty:=v_dest_qty+p_quantity;
  if v_source_cost is null then v_new_dest_cost:=v_dest_cost;
  elsif v_dest_qty=0 or v_dest_cost is null then v_new_dest_cost:=v_source_cost;
  else v_new_dest_cost:=round(((v_dest_qty*v_dest_cost)+(p_quantity*v_source_cost))/v_new_dest_qty,4); end if;
  insert into public.stock_transfers(business_id,transfer_number,source_location_id,destination_location_id,notes,transferred_by)
  values(p_business_id,btrim(p_transfer_number),p_source_location_id,p_destination_location_id,nullif(btrim(p_notes),''),v_user_id)
  returning id into v_transfer_id;
  update public.location_inventory_stock set quantity_on_hand=v_source_qty-p_quantity,updated_at=pg_catalog.now()
  where business_id=p_business_id and location_id=p_source_location_id and catalog_item_id=p_catalog_item_id;
  update public.location_inventory_stock set quantity_on_hand=v_new_dest_qty,average_unit_cost_minor=v_new_dest_cost,updated_at=pg_catalog.now()
  where business_id=p_business_id and location_id=p_destination_location_id and catalog_item_id=p_catalog_item_id;
  insert into public.location_inventory_movements(business_id,location_id,catalog_item_id,movement_type,quantity,quantity_before,quantity_after,unit_cost_minor,notes,transfer_id,created_by)
  values(p_business_id,p_source_location_id,p_catalog_item_id,'transfer_out',p_quantity,v_source_qty,v_source_qty-p_quantity,v_source_cost,'Transfer '||btrim(p_transfer_number)||' to destination location.',v_transfer_id,v_user_id)
  returning id into v_source_movement_id;
  insert into public.location_inventory_movements(business_id,location_id,catalog_item_id,movement_type,quantity,quantity_before,quantity_after,unit_cost_minor,notes,transfer_id,created_by)
  values(p_business_id,p_destination_location_id,p_catalog_item_id,'transfer_in',p_quantity,v_dest_qty,v_new_dest_qty,v_source_cost,'Transfer '||btrim(p_transfer_number)||' from source location.',v_transfer_id,v_user_id)
  returning id into v_dest_movement_id;
  insert into public.stock_transfer_items(business_id,transfer_id,catalog_item_id,quantity,unit_cost_minor,source_movement_id,destination_movement_id)
  values(p_business_id,v_transfer_id,p_catalog_item_id,p_quantity,v_source_cost,v_source_movement_id,v_dest_movement_id);
  return v_transfer_id;
end;
$function$;

create or replace function public.transfer_location_stock(
 p_business_id uuid,p_source_location_id uuid,p_destination_location_id uuid,
 p_catalog_item_id uuid,p_quantity numeric,p_transfer_number text,p_notes text default null
) returns uuid
language sql
set search_path=''
as $function$
 select private.transfer_location_stock(p_business_id,p_source_location_id,p_destination_location_id,p_catalog_item_id,p_quantity,p_transfer_number,p_notes);
$function$;

revoke all on function private.create_business_location(uuid,text,text,text) from public,anon;
revoke all on function private.transfer_location_stock(uuid,uuid,uuid,uuid,numeric,text,text) from public,anon;
revoke all on function public.create_business_location(uuid,text,text,text) from public,anon;
revoke all on function public.transfer_location_stock(uuid,uuid,uuid,uuid,numeric,text,text) from public,anon;
grant execute on function private.create_business_location(uuid,text,text,text) to authenticated;
grant execute on function private.transfer_location_stock(uuid,uuid,uuid,uuid,numeric,text,text) to authenticated;
grant execute on function public.create_business_location(uuid,text,text,text) to authenticated;
grant execute on function public.transfer_location_stock(uuid,uuid,uuid,uuid,numeric,text,text) to authenticated;
