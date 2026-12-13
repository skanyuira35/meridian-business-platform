create or replace function private.complete_sale(
  p_business_id uuid,
  p_sale_id uuid
)
returns text
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := (select auth.uid());
  v_role text;
  v_sale_status text;
  v_created_by uuid;
  v_sale_number text;
  v_receipt_number text;
  v_product record;
  v_quantity_before numeric(20,4);
  v_quantity_to_issue numeric(20,4);
  v_quantity_after numeric(20,4);
  v_average_cost numeric(20,4);
begin
  if v_user_id is null then
    raise exception 'Authentication is required.';
  end if;

  select bm.role
    into v_role
  from public.business_memberships as bm
  where bm.business_id = p_business_id
    and bm.user_id = v_user_id;

  if v_role is null or v_role not in (
    'owner', 'admin', 'manager', 'accountant', 'staff'
  ) then
    raise exception 'You do not have permission to complete sales for this business.';
  end if;

  select s.status, s.created_by, s.sale_number
    into v_sale_status, v_created_by, v_sale_number
  from public.sales as s
  where s.id = p_sale_id
    and s.business_id = p_business_id
  for update;

  if not found then
    raise exception 'The selected sale was not found in this business.';
  end if;

  if v_sale_status <> 'draft' then
    raise exception 'Only draft sales can be completed.';
  end if;

  if v_role = 'staff' and v_created_by <> v_user_id then
    raise exception 'Staff can only complete draft sales they created.';
  end if;

  if not exists (
    select 1
    from public.sale_items as si
    where si.business_id = p_business_id
      and si.sale_id = p_sale_id
  ) then
    raise exception 'A sale must contain at least one item before it can be completed.';
  end if;

  if exists (
    select 1
    from public.sale_items as si
    join public.catalog_items as ci
      on ci.id = si.catalog_item_id
     and ci.business_id = si.business_id
    where si.business_id = p_business_id
      and si.sale_id = p_sale_id
      and (
        ci.is_active is not true
        or ci.item_type <> si.item_type_snapshot
      )
  ) then
    raise exception 'A sale contains a catalogue item that is inactive or has changed type.';
  end if;

  insert into public.inventory_stock (
    business_id,
    catalog_item_id,
    created_by
  )
  select distinct
    si.business_id,
    si.catalog_item_id,
    v_user_id
  from public.sale_items as si
  where si.business_id = p_business_id
    and si.sale_id = p_sale_id
    and si.item_type_snapshot = 'product'
  order by si.catalog_item_id
  on conflict (business_id, catalog_item_id) do nothing;

  -- Validate and lock stock balances in a stable order.
  for v_product in
    select
      si.catalog_item_id,
      sum(si.quantity)::numeric(20,4) as quantity_to_issue
    from public.sale_items as si
    where si.business_id = p_business_id
      and si.sale_id = p_sale_id
      and si.item_type_snapshot = 'product'
    group by si.catalog_item_id
    order by si.catalog_item_id
  loop
    select
      st.quantity_on_hand,
      st.average_unit_cost_minor
    into
      v_quantity_before,
      v_average_cost
    from public.inventory_stock as st
    where st.business_id = p_business_id
      and st.catalog_item_id = v_product.catalog_item_id
    for update;

    v_quantity_to_issue := v_product.quantity_to_issue;

    if v_quantity_before < v_quantity_to_issue then
      raise exception
        'Insufficient stock for a product in this sale. Available: %, required: %.',
        v_quantity_before,
        v_quantity_to_issue;
    end if;
  end loop;

  -- Deduct stock and record permanent inventory movements.
  for v_product in
    select
      si.catalog_item_id,
      sum(si.quantity)::numeric(20,4) as quantity_to_issue
    from public.sale_items as si
    where si.business_id = p_business_id
      and si.sale_id = p_sale_id
      and si.item_type_snapshot = 'product'
    group by si.catalog_item_id
    order by si.catalog_item_id
  loop
    select
      st.quantity_on_hand,
      st.average_unit_cost_minor
    into
      v_quantity_before,
      v_average_cost
    from public.inventory_stock as st
    where st.business_id = p_business_id
      and st.catalog_item_id = v_product.catalog_item_id;

    v_quantity_to_issue := v_product.quantity_to_issue;
    v_quantity_after := v_quantity_before - v_quantity_to_issue;

    update public.inventory_stock
    set
      quantity_on_hand = v_quantity_after,
      updated_at = pg_catalog.now()
    where business_id = p_business_id
      and catalog_item_id = v_product.catalog_item_id;

    insert into public.inventory_movements (
      business_id,
      catalog_item_id,
      movement_type,
      quantity,
      quantity_before,
      quantity_after,
      unit_cost_minor,
      notes,
      created_by
    )
    values (
      p_business_id,
      v_product.catalog_item_id,
      'issued',
      v_quantity_to_issue,
      v_quantity_before,
      v_quantity_after,
      v_average_cost,
      pg_catalog.left('Sale ' || v_sale_number || ' completed.', 1000),
      v_user_id
    );
  end loop;

  v_receipt_number :=
    'R-' ||
    pg_catalog.to_char(pg_catalog.clock_timestamp(), 'YYYYMMDD') ||
    '-' ||
    pg_catalog.upper(
      pg_catalog.substr(
        pg_catalog.replace(pg_catalog.gen_random_uuid()::text, '-', ''),
        1,
        8
      )
    );

  update public.sales
  set
    status = 'completed',
    receipt_number = v_receipt_number,
    completed_by = v_user_id,
    completed_at = pg_catalog.now(),
    updated_at = pg_catalog.now()
  where id = p_sale_id
    and business_id = p_business_id;

  return v_receipt_number;
end;
$function$;

revoke all on function private.complete_sale(uuid, uuid)
from public, anon;

grant execute on function private.complete_sale(uuid, uuid)
to authenticated;

create or replace function public.complete_sale(
  p_business_id uuid,
  p_sale_id uuid
)
returns text
language sql
security invoker
set search_path = ''
as $function$
  select private.complete_sale(p_business_id, p_sale_id);
$function$;

revoke all on function public.complete_sale(uuid, uuid)
from public, anon;

grant execute on function public.complete_sale(uuid, uuid)
to authenticated;
