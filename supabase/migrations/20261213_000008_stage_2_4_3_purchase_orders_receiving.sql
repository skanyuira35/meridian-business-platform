
create or replace function private.save_purchase_order(
  p_business_id uuid,
  p_supplier_contact_id uuid,
  p_order_number text,
  p_order_date date,
  p_expected_delivery_date date,
  p_tax_minor bigint,
  p_notes text,
  p_items jsonb,
  p_source_plan_id uuid default null,
  p_order_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := (select auth.uid());
  v_order_id uuid;
  v_item jsonb;
  v_catalog_item_id uuid;
  v_quantity numeric(20,4);
  v_unit_cost bigint;
  v_line_total bigint;
  v_subtotal numeric := 0;
  v_name text;
  v_sku text;
  v_unit text;
  v_currency text;
  v_status text;
begin
  if v_user_id is null then
    raise exception 'Authentication is required.';
  end if;

  if not private.has_business_role(
    p_business_id,
    array['owner','admin','manager','accountant']::text[]
  ) then
    raise exception 'You do not have permission to manage purchase orders for this business.';
  end if;

  if p_order_number is null
    or char_length(btrim(p_order_number)) not between 1 and 40 then
    raise exception 'Order number must contain between 1 and 40 characters.';
  end if;

  if p_tax_minor is null or p_tax_minor < 0 then
    raise exception 'Tax amount cannot be negative.';
  end if;

  if p_notes is not null and char_length(p_notes) > 3000 then
    raise exception 'Notes cannot exceed 3000 characters.';
  end if;

  if p_items is null
    or jsonb_typeof(p_items) <> 'array'
    or jsonb_array_length(p_items) = 0 then
    raise exception 'Add at least one product to the purchase order.';
  end if;

  if jsonb_array_length(p_items) > 500 then
    raise exception 'A purchase order cannot contain more than 500 product lines.';
  end if;

  select b.currency_code into v_currency
  from public.businesses b
  where b.id = p_business_id
    and b.archived_at is null;

  if not found then
    raise exception 'Business not found or archived.';
  end if;

  if not exists (
    select 1
    from public.business_contacts c
    where c.id = p_supplier_contact_id
      and c.business_id = p_business_id
      and c.is_supplier = true
      and c.is_active = true
  ) then
    raise exception 'Select an active supplier registered in this business.';
  end if;

  if p_expected_delivery_date is not null
    and p_expected_delivery_date < p_order_date then
    raise exception 'Expected delivery date cannot be earlier than the order date.';
  end if;

  if p_source_plan_id is not null and not exists (
    select 1
    from public.purchase_plans pp
    where pp.id = p_source_plan_id
      and pp.business_id = p_business_id
      and pp.status = 'approved'
  ) then
    raise exception 'The linked purchase plan must be approved and belong to this business.';
  end if;

  if p_order_id is null then
    insert into public.purchase_orders (
      business_id,
      supplier_contact_id,
      source_plan_id,
      order_number,
      order_date,
      expected_delivery_date,
      currency_code,
      subtotal_minor,
      tax_minor,
      total_minor,
      notes,
      created_by
    )
    values (
      p_business_id,
      p_supplier_contact_id,
      p_source_plan_id,
      btrim(p_order_number),
      p_order_date,
      p_expected_delivery_date,
      v_currency,
      0,
      p_tax_minor,
      p_tax_minor,
      nullif(btrim(p_notes), ''),
      v_user_id
    )
    returning id into v_order_id;
  else
    select id, status
    into v_order_id, v_status
    from public.purchase_orders
    where id = p_order_id
      and business_id = p_business_id
    for update;

    if not found then
      raise exception 'Purchase order not found for this business.';
    end if;

    if v_status <> 'draft' then
      raise exception 'Only draft purchase orders can be edited.';
    end if;

    update public.purchase_orders
    set supplier_contact_id = p_supplier_contact_id,
        source_plan_id = p_source_plan_id,
        order_number = btrim(p_order_number),
        order_date = p_order_date,
        expected_delivery_date = p_expected_delivery_date,
        currency_code = v_currency,
        tax_minor = p_tax_minor,
        total_minor = subtotal_minor + p_tax_minor,
        notes = nullif(btrim(p_notes), '')
    where id = v_order_id
      and business_id = p_business_id;

    delete from public.purchase_order_items
    where business_id = p_business_id
      and purchase_order_id = v_order_id;
  end if;

  for v_item in
    select value from jsonb_array_elements(p_items)
  loop
    v_catalog_item_id := (v_item->>'catalog_item_id')::uuid;
    v_quantity := (v_item->>'quantity_ordered')::numeric;
    v_unit_cost := (v_item->>'unit_cost_minor')::bigint;

    if v_quantity is null
      or v_quantity <= 0
      or v_quantity <> round(v_quantity, 4) then
      raise exception 'Each ordered quantity must be positive with no more than four decimal places.';
    end if;

    if v_unit_cost is null or v_unit_cost < 0 then
      raise exception 'Unit cost must be zero or greater.';
    end if;

    select ci.name, ci.sku, ci.unit_label
    into v_name, v_sku, v_unit
    from public.catalog_items ci
    where ci.id = v_catalog_item_id
      and ci.business_id = p_business_id
      and ci.item_type = 'product'
      and ci.is_active = true
    for share;

    if not found then
      raise exception 'Every order line must be an active physical product belonging to this business.';
    end if;

    v_line_total := round(v_quantity * v_unit_cost)::bigint;
    v_subtotal := v_subtotal + v_line_total;

    insert into public.purchase_order_items (
      business_id,
      purchase_order_id,
      catalog_item_id,
      product_name_snapshot,
      sku_snapshot,
      unit_label_snapshot,
      quantity_ordered,
      unit_cost_minor,
      line_total_minor
    )
    values (
      p_business_id,
      v_order_id,
      v_catalog_item_id,
      v_name,
      v_sku,
      v_unit,
      v_quantity,
      v_unit_cost,
      v_line_total
    );
  end loop;

  if v_subtotal > 9223372036854775807::numeric - p_tax_minor then
    raise exception 'Purchase order total exceeds the supported amount.';
  end if;

  update public.purchase_orders
  set subtotal_minor = v_subtotal::bigint,
      tax_minor = p_tax_minor,
      total_minor = (v_subtotal + p_tax_minor)::bigint
  where id = v_order_id
    and business_id = p_business_id;

  return v_order_id;
end;
$function$;


create or replace function public.save_purchase_order(
  p_business_id uuid,
  p_supplier_contact_id uuid,
  p_order_number text,
  p_order_date date,
  p_expected_delivery_date date,
  p_tax_minor bigint,
  p_notes text,
  p_items jsonb,
  p_source_plan_id uuid default null,
  p_order_id uuid default null
)
returns uuid
language sql
set search_path = ''
as $function$
  select private.save_purchase_order(
    p_business_id,
    p_supplier_contact_id,
    p_order_number,
    p_order_date,
    p_expected_delivery_date,
    p_tax_minor,
    p_notes,
    p_items,
    p_source_plan_id,
    p_order_id
  );
$function$;


create or replace function private.set_purchase_order_status(
  p_business_id uuid,
  p_order_id uuid,
  p_status text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := (select auth.uid());
  v_current_status text;
begin
  if v_user_id is null then
    raise exception 'Authentication is required.';
  end if;

  if p_status not in ('submitted','approved','cancelled') then
    raise exception 'Invalid purchase order status transition.';
  end if;

  select status into v_current_status
  from public.purchase_orders
  where id = p_order_id
    and business_id = p_business_id
  for update;

  if not found then
    raise exception 'Purchase order not found for this business.';
  end if;

  if p_status = 'submitted' then
    if not private.has_business_role(
      p_business_id,
      array['owner','admin','manager','accountant']::text[]
    ) then
      raise exception 'You do not have permission to submit purchase orders.';
    end if;

    if v_current_status <> 'draft' then
      raise exception 'Only draft purchase orders can be submitted.';
    end if;

    if not exists (
      select 1
      from public.purchase_order_items i
      where i.business_id = p_business_id
        and i.purchase_order_id = p_order_id
    ) then
      raise exception 'A purchase order must contain at least one product.';
    end if;

    update public.purchase_orders
    set status = 'submitted',
        approved_by = null,
        approved_at = null
    where id = p_order_id
      and business_id = p_business_id;

  elsif p_status = 'approved' then
    if not private.has_business_role(
      p_business_id,
      array['owner','admin','manager']::text[]
    ) then
      raise exception 'Only an owner, admin or manager can approve purchase orders.';
    end if;

    if v_current_status <> 'submitted' then
      raise exception 'Only submitted purchase orders can be approved.';
    end if;

    update public.purchase_orders
    set status = 'approved',
        approved_by = v_user_id,
        approved_at = now()
    where id = p_order_id
      and business_id = p_business_id;

  else
    if not private.has_business_role(
      p_business_id,
      array['owner','admin','manager']::text[]
    ) then
      raise exception 'Only an owner, admin or manager can cancel purchase orders.';
    end if;

    if v_current_status not in ('draft','submitted') then
      raise exception 'Only draft or submitted purchase orders can be cancelled.';
    end if;

    update public.purchase_orders
    set status = 'cancelled',
        approved_by = null,
        approved_at = null
    where id = p_order_id
      and business_id = p_business_id;
  end if;

  return p_order_id;
end;
$function$;


create or replace function public.set_purchase_order_status(
  p_business_id uuid,
  p_order_id uuid,
  p_status text
)
returns uuid
language sql
set search_path = ''
as $function$
  select private.set_purchase_order_status(
    p_business_id,
    p_order_id,
    p_status
  );
$function$;


create or replace function private.receive_purchase_order(
  p_business_id uuid,
  p_order_id uuid,
  p_receipt_number text,
  p_notes text,
  p_items jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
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
  v_item_count integer := 0;
  v_all_received boolean;
begin
  if v_user_id is null then
    raise exception 'Authentication is required.';
  end if;

  if not private.has_business_role(
    p_business_id,
    array['owner','admin','manager']::text[]
  ) then
    raise exception 'Only an owner, admin or manager can receive purchase orders.';
  end if;

  if p_receipt_number is null
    or char_length(btrim(p_receipt_number)) not between 1 and 40 then
    raise exception 'Receipt number must contain between 1 and 40 characters.';
  end if;

  if p_notes is not null and char_length(p_notes) > 3000 then
    raise exception 'Notes cannot exceed 3000 characters.';
  end if;

  if p_items is null
    or jsonb_typeof(p_items) <> 'array'
    or jsonb_array_length(p_items) = 0 then
    raise exception 'Add at least one received product.';
  end if;

  if jsonb_array_length(p_items) > 500 then
    raise exception 'A receipt cannot contain more than 500 product lines.';
  end if;

  select status into v_order_status
  from public.purchase_orders
  where id = p_order_id
    and business_id = p_business_id
  for update;

  if not found then
    raise exception 'Purchase order not found for this business.';
  end if;

  if v_order_status not in ('approved','partially_received') then
    raise exception 'Only approved or partially received purchase orders can be received.';
  end if;

  insert into public.purchase_receipts (
    business_id,
    purchase_order_id,
    receipt_number,
    notes,
    received_by
  )
  values (
    p_business_id,
    p_order_id,
    btrim(p_receipt_number),
    nullif(btrim(p_notes), ''),
    v_user_id
  )
  returning id into v_receipt_id;

  for v_item in
    select value from jsonb_array_elements(p_items)
  loop
    v_order_item_id := (v_item->>'purchase_order_item_id')::uuid;
    v_quantity := (v_item->>'quantity_received')::numeric;

    if v_quantity is null
      or v_quantity <= 0
      or v_quantity <> round(v_quantity, 4) then
      raise exception 'Received quantities must be positive with no more than four decimal places.';
    end if;

    select
      i.catalog_item_id,
      i.quantity_ordered - i.quantity_received,
      i.unit_cost_minor
    into
      v_catalog_item_id,
      v_remaining,
      v_unit_cost
    from public.purchase_order_items i
    where i.id = v_order_item_id
      and i.business_id = p_business_id
      and i.purchase_order_id = p_order_id
    for update;

    if not found then
      raise exception 'A receipt line does not belong to this purchase order.';
    end if;

    if v_quantity > v_remaining then
      raise exception 'Received quantity exceeds the outstanding quantity for one or more products.';
    end if;

    v_movement_id := private.record_inventory_movement(
      p_business_id,
      v_catalog_item_id,
      'received',
      v_quantity,
      v_unit_cost::numeric,
      'Purchase receipt ' || btrim(p_receipt_number)
    );

    insert into public.purchase_receipt_items (
      business_id,
      purchase_receipt_id,
      purchase_order_id,
      purchase_order_item_id,
      catalog_item_id,
      quantity_received,
      unit_cost_minor,
      inventory_movement_id
    )
    values (
      p_business_id,
      v_receipt_id,
      p_order_id,
      v_order_item_id,
      v_catalog_item_id,
      v_quantity,
      v_unit_cost,
      v_movement_id
    );

    update public.purchase_order_items
    set quantity_received = quantity_received + v_quantity
    where id = v_order_item_id
      and business_id = p_business_id
      and purchase_order_id = p_order_id;

    v_item_count := v_item_count + 1;
  end loop;

  if v_item_count = 0 then
    raise exception 'A receipt must contain at least one product.';
  end if;

  select not exists (
    select 1
    from public.purchase_order_items i
    where i.business_id = p_business_id
      and i.purchase_order_id = p_order_id
      and i.quantity_received < i.quantity_ordered
  )
  into v_all_received;

  update public.purchase_orders
  set status = case
    when v_all_received then 'received'
    else 'partially_received'
  end
  where id = p_order_id
    and business_id = p_business_id;

  return v_receipt_id;
end;
$function$;


create or replace function public.receive_purchase_order(
  p_business_id uuid,
  p_order_id uuid,
  p_receipt_number text,
  p_notes text,
  p_items jsonb
)
returns uuid
language sql
set search_path = ''
as $function$
  select private.receive_purchase_order(
    p_business_id,
    p_order_id,
    p_receipt_number,
    p_notes,
    p_items
  );
$function$;


revoke all on function private.save_purchase_order(
  uuid,uuid,text,date,date,bigint,text,jsonb,uuid,uuid
) from public, anon, authenticated;

revoke all on function private.set_purchase_order_status(
  uuid,uuid,text
) from public, anon, authenticated;

revoke all on function private.receive_purchase_order(
  uuid,uuid,text,text,jsonb
) from public, anon, authenticated;

revoke all on function public.save_purchase_order(
  uuid,uuid,text,date,date,bigint,text,jsonb,uuid,uuid
) from public, anon, authenticated;

revoke all on function public.set_purchase_order_status(
  uuid,uuid,text
) from public, anon, authenticated;

revoke all on function public.receive_purchase_order(
  uuid,uuid,text,text,jsonb
) from public, anon, authenticated;

grant execute on function public.save_purchase_order(
  uuid,uuid,text,date,date,bigint,text,jsonb,uuid,uuid
) to authenticated;

grant execute on function public.set_purchase_order_status(
  uuid,uuid,text
) to authenticated;

grant execute on function public.receive_purchase_order(
  uuid,uuid,text,text,jsonb
) to authenticated;
