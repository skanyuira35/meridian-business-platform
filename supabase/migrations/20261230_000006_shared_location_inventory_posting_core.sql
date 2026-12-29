create or replace function private.apply_location_inventory_movement(
  p_business_id uuid,
  p_location_id uuid,
  p_catalog_item_id uuid,
  p_movement_type text,
  p_quantity numeric,
  p_unit_cost_minor numeric default null,
  p_notes text default null,
  p_transfer_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path to ''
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
  if v_user_id is null then
    raise exception 'Authentication is required.';
  end if;

  if p_movement_type not in (
    'opening','received','issued','adjustment_in','adjustment_out',
    'transfer_in','transfer_out'
  ) then
    raise exception 'Invalid inventory movement type.';
  end if;

  if p_quantity is null or p_quantity <= 0 or p_quantity <> round(p_quantity,4) then
    raise exception 'Quantity must be positive with no more than four decimal places.';
  end if;

  if p_unit_cost_minor is not null
     and (p_unit_cost_minor < 0 or p_unit_cost_minor <> round(p_unit_cost_minor,4)) then
    raise exception 'Unit cost must be zero or greater with no more than four decimal places.';
  end if;

  if p_movement_type in ('issued','adjustment_out','transfer_out')
     and p_unit_cost_minor is not null then
    raise exception 'Unit cost is calculated from the current average cost for stock leaving inventory.';
  end if;

  if p_notes is not null and char_length(p_notes) > 1000 then
    raise exception 'Notes cannot exceed 1000 characters.';
  end if;

  if p_movement_type in ('transfer_in','transfer_out') and p_transfer_id is null then
    raise exception 'A transfer movement must reference its stock transfer.';
  end if;

  if p_movement_type not in ('transfer_in','transfer_out') and p_transfer_id is not null then
    raise exception 'A transfer reference is only valid for transfer movements.';
  end if;

  select ci.item_type into v_item_type
  from public.catalog_items ci
  where ci.id = p_catalog_item_id
    and ci.business_id = p_business_id
  for update;

  if not found then
    raise exception 'The selected catalogue item does not belong to this business.';
  end if;

  if v_item_type <> 'product' then
    raise exception 'Inventory can only be tracked for physical products.';
  end if;

  if not exists (
    select 1
    from public.business_locations l
    where l.id = p_location_id
      and l.business_id = p_business_id
      and l.is_active
  ) then
    raise exception 'Select an active location in this business.';
  end if;

  insert into public.location_inventory_stock(
    business_id, location_id, catalog_item_id, created_by
  )
  values (p_business_id, p_location_id, p_catalog_item_id, v_user_id)
  on conflict (business_id, location_id, catalog_item_id) do nothing;

  select s.quantity_on_hand, s.average_unit_cost_minor
    into v_current, v_average
  from public.location_inventory_stock s
  where s.business_id = p_business_id
    and s.location_id = p_location_id
    and s.catalog_item_id = p_catalog_item_id
  for update;

  if p_movement_type = 'opening' then
    select exists (
      select 1
      from public.location_inventory_movements m
      where m.business_id = p_business_id
        and m.location_id = p_location_id
        and m.catalog_item_id = p_catalog_item_id
    ) into v_has_movements;

    if v_current <> 0 or v_has_movements then
      raise exception 'Opening stock can only be recorded before other stock movements.';
    end if;
  end if;

  if p_movement_type in ('issued','adjustment_out','transfer_out')
     and p_quantity > v_current then
    raise exception 'Insufficient stock at this location. Available quantity: %', v_current;
  end if;

  if p_movement_type in ('opening','received','adjustment_in','transfer_in') then
    v_after := v_current + p_quantity;
  else
    v_after := v_current - p_quantity;
  end if;

  v_recorded := p_unit_cost_minor;

  if p_movement_type in ('opening','received','adjustment_in','transfer_in')
     and p_unit_cost_minor is not null then
    if v_current = 0 or v_average is null then
      v_average := p_unit_cost_minor;
    else
      v_average := round(((v_current * v_average) + (p_quantity * p_unit_cost_minor)) / v_after, 4);
    end if;
  end if;

  if p_movement_type in ('issued','adjustment_out','transfer_out') then
    v_recorded := v_average;
  end if;

  update public.location_inventory_stock
  set quantity_on_hand = v_after,
      average_unit_cost_minor = v_average,
      updated_at = pg_catalog.now()
  where business_id = p_business_id
    and location_id = p_location_id
    and catalog_item_id = p_catalog_item_id;

  insert into public.location_inventory_movements(
    business_id, location_id, catalog_item_id, movement_type,
    quantity, quantity_before, quantity_after, unit_cost_minor,
    notes, transfer_id, created_by
  )
  values (
    p_business_id, p_location_id, p_catalog_item_id, p_movement_type,
    p_quantity, v_current, v_after, v_recorded,
    nullif(btrim(p_notes), ''), p_transfer_id, v_user_id
  )
  returning id into v_movement_id;

  return v_movement_id;
end;
$function$;

revoke all on function private.apply_location_inventory_movement(
  uuid,uuid,uuid,text,numeric,numeric,text,uuid
) from public, anon, authenticated;

create or replace function private.record_location_inventory_movement(
  p_business_id uuid,
  p_location_id uuid,
  p_catalog_item_id uuid,
  p_movement_type text,
  p_quantity numeric,
  p_unit_cost_minor numeric,
  p_notes text
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_user_id uuid := (select auth.uid());
begin
  if v_user_id is null then
    raise exception 'Authentication is required.';
  end if;

  if not private.has_business_role(
    p_business_id,
    array['owner','admin','manager']::text[]
  ) then
    raise exception 'You do not have permission to manage inventory for this business.';
  end if;

  return private.apply_location_inventory_movement(
    p_business_id,
    p_location_id,
    p_catalog_item_id,
    p_movement_type,
    p_quantity,
    p_unit_cost_minor,
    p_notes,
    null
  );
end;
$function$;

grant execute on function private.record_location_inventory_movement(
  uuid,uuid,uuid,text,numeric,numeric,text
) to authenticated;

notify pgrst, 'reload schema';
