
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

  select b.currency_code
  into v_currency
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

    -- Keep the amount constraint valid while replacement lines are rebuilt.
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
    select value
    from jsonb_array_elements(p_items)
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
