
create or replace function private.save_purchase_plan(
  p_business_id uuid,
  p_plan_number text,
  p_planned_for_date date,
  p_currency_code text,
  p_notes text,
  p_items jsonb,
  p_plan_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := (select auth.uid());
  v_plan_id uuid;
  v_item jsonb;
  v_catalog_item_id uuid;
  v_quantity numeric(20,4);
  v_estimated_cost bigint;
  v_name text;
  v_sku text;
  v_unit text;
  v_currency text;
begin
  if v_user_id is null then
    raise exception 'Authentication is required.';
  end if;

  if not private.has_business_role(
    p_business_id,
    array['owner','admin','manager','accountant']::text[]
  ) then
    raise exception 'You do not have permission to manage purchase plans for this business.';
  end if;

  if p_plan_number is null
    or char_length(btrim(p_plan_number)) not between 1 and 40 then
    raise exception 'Plan number must contain between 1 and 40 characters.';
  end if;

  if p_notes is not null and char_length(p_notes) > 3000 then
    raise exception 'Notes cannot exceed 3000 characters.';
  end if;

  if p_items is null
    or jsonb_typeof(p_items) <> 'array'
    or jsonb_array_length(p_items) = 0 then
    raise exception 'Add at least one product to the purchase plan.';
  end if;

  if jsonb_array_length(p_items) > 500 then
    raise exception 'A purchase plan cannot contain more than 500 product lines.';
  end if;

  select b.currency_code into v_currency
  from public.businesses b
  where b.id = p_business_id and b.archived_at is null;

  if not found then
    raise exception 'Business not found or archived.';
  end if;

  if p_currency_code is distinct from v_currency then
    raise exception 'Purchase plan currency must match the business currency (%).', v_currency;
  end if;

  if p_plan_id is null then
    insert into public.purchase_plans (
      business_id,
      plan_number,
      planned_for_date,
      currency_code,
      notes,
      created_by
    )
    values (
      p_business_id,
      btrim(p_plan_number),
      p_planned_for_date,
      v_currency,
      nullif(btrim(p_notes), ''),
      v_user_id
    )
    returning id into v_plan_id;
  else
    select id into v_plan_id
    from public.purchase_plans
    where id = p_plan_id
      and business_id = p_business_id
    for update;

    if not found then
      raise exception 'Purchase plan not found for this business.';
    end if;

    if (
      select status
      from public.purchase_plans
      where id = v_plan_id
    ) <> 'draft' then
      raise exception 'Only draft purchase plans can be edited.';
    end if;

    update public.purchase_plans
    set plan_number = btrim(p_plan_number),
        planned_for_date = p_planned_for_date,
        currency_code = v_currency,
        notes = nullif(btrim(p_notes), '')
    where id = v_plan_id;

    delete from public.purchase_plan_items
    where business_id = p_business_id
      and purchase_plan_id = v_plan_id;
  end if;

  for v_item in
    select value from jsonb_array_elements(p_items)
  loop
    v_catalog_item_id := (v_item->>'catalog_item_id')::uuid;
    v_quantity := (v_item->>'quantity_planned')::numeric;
    v_estimated_cost :=
      nullif(v_item->>'estimated_unit_cost_minor', '')::bigint;

    if v_quantity is null
      or v_quantity <= 0
      or v_quantity <> round(v_quantity, 4) then
      raise exception 'Each planned quantity must be positive with no more than four decimal places.';
    end if;

    if v_estimated_cost is not null and v_estimated_cost < 0 then
      raise exception 'Estimated unit cost cannot be negative.';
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
      raise exception 'Every planned item must be an active physical product belonging to this business.';
    end if;

    insert into public.purchase_plan_items (
      business_id,
      purchase_plan_id,
      catalog_item_id,
      product_name_snapshot,
      sku_snapshot,
      unit_label_snapshot,
      quantity_planned,
      estimated_unit_cost_minor,
      notes
    )
    values (
      p_business_id,
      v_plan_id,
      v_catalog_item_id,
      v_name,
      v_sku,
      v_unit,
      v_quantity,
      v_estimated_cost,
      nullif(left(btrim(v_item->>'notes'), 1000), '')
    );
  end loop;

  return v_plan_id;
end;
$function$;

create or replace function public.save_purchase_plan(
  p_business_id uuid,
  p_plan_number text,
  p_planned_for_date date,
  p_currency_code text,
  p_notes text,
  p_items jsonb,
  p_plan_id uuid default null
)
returns uuid
language sql
set search_path = ''
as $function$
  select private.save_purchase_plan(
    p_business_id,
    p_plan_number,
    p_planned_for_date,
    p_currency_code,
    p_notes,
    p_items,
    p_plan_id
  );
$function$;

create or replace function private.set_purchase_plan_status(
  p_business_id uuid,
  p_plan_id uuid,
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

  if not private.has_business_role(
    p_business_id,
    array['owner','admin','manager']::text[]
  ) then
    raise exception 'You do not have permission to approve or change purchase plans for this business.';
  end if;

  if p_status not in ('approved','rejected','cancelled') then
    raise exception 'Invalid purchase plan status transition.';
  end if;

  select status into v_current_status
  from public.purchase_plans
  where id = p_plan_id
    and business_id = p_business_id
  for update;

  if not found then
    raise exception 'Purchase plan not found for this business.';
  end if;

  if v_current_status <> 'draft' then
    raise exception 'Only draft purchase plans can be approved, rejected or cancelled.';
  end if;

  update public.purchase_plans
  set status = p_status,
      approved_by = case
        when p_status = 'approved' then v_user_id
        else null
      end,
      approved_at = case
        when p_status = 'approved' then now()
        else null
      end
  where id = p_plan_id
    and business_id = p_business_id;

  return p_plan_id;
end;
$function$;

create or replace function public.set_purchase_plan_status(
  p_business_id uuid,
  p_plan_id uuid,
  p_status text
)
returns uuid
language sql
set search_path = ''
as $function$
  select private.set_purchase_plan_status(
    p_business_id,
    p_plan_id,
    p_status
  );
$function$;

revoke all on function private.save_purchase_plan(
  uuid,text,date,text,text,jsonb,uuid
) from public, anon, authenticated;

revoke all on function private.set_purchase_plan_status(
  uuid,uuid,text
) from public, anon, authenticated;

revoke all on function public.save_purchase_plan(
  uuid,text,date,text,text,jsonb,uuid
) from public, anon, authenticated;

revoke all on function public.set_purchase_plan_status(
  uuid,uuid,text
) from public, anon, authenticated;

grant execute on function public.save_purchase_plan(
  uuid,text,date,text,text,jsonb,uuid
) to authenticated;

grant execute on function public.set_purchase_plan_status(
  uuid,uuid,text
) to authenticated;
