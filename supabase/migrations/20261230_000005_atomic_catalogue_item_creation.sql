-- Atomically create a business-wide catalogue item and make it available at one location.
-- Product opening stock is optional; a zero balance does not create a fake movement.
create or replace function private.create_catalog_item_at_location(
  p_business_id uuid,
  p_location_id uuid,
  p_item_type text,
  p_category_id uuid,
  p_name text,
  p_description text,
  p_sku text,
  p_barcode text,
  p_unit_label text,
  p_purchase_price_minor bigint,
  p_selling_price_minor bigint,
  p_initial_quantity numeric,
  p_initial_unit_cost_minor bigint
) returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := (select auth.uid());
  v_billing_account_id uuid;
  v_plan_id text;
  v_entitlement_type text;
  v_catalogue_limit bigint;
  v_enforcement_mode text;
  v_active_item_count bigint;
  v_item_id uuid;
  v_quantity numeric(20,4);
begin
  if v_user_id is null then
    raise exception 'Authentication is required.';
  end if;

  if not private.has_business_role(
    p_business_id,
    array['owner','admin','manager']::text[]
  ) then
    raise exception 'You do not have permission to add catalogue items for this business.';
  end if;

  if p_item_type is null or p_item_type not in ('product','service') then
    raise exception 'Choose a valid product or service type.';
  end if;

  if p_name is null or char_length(btrim(p_name)) not between 1 and 160 then
    raise exception 'Item name must contain between 1 and 160 characters.';
  end if;

  if p_description is not null and char_length(btrim(p_description)) > 3000 then
    raise exception 'Description cannot exceed 3000 characters.';
  end if;

  if p_sku is not null and char_length(btrim(p_sku)) not between 1 and 80 then
    raise exception 'SKU must contain between 1 and 80 characters.';
  end if;

  if p_barcode is not null and char_length(btrim(p_barcode)) not between 1 and 120 then
    raise exception 'Barcode must contain between 1 and 120 characters.';
  end if;

  if p_unit_label is null or char_length(btrim(p_unit_label)) not between 1 and 40 then
    raise exception 'Unit label must contain between 1 and 40 characters.';
  end if;

  if p_purchase_price_minor is not null and p_purchase_price_minor < 0 then
    raise exception 'Default purchase cost cannot be negative.';
  end if;

  if p_selling_price_minor is null or p_selling_price_minor < 0 then
    raise exception 'Selling price must be zero or greater.';
  end if;

  if p_initial_quantity is null
     or p_initial_quantity < 0
     or p_initial_quantity <> round(p_initial_quantity,4) then
    raise exception 'Opening quantity must be zero or greater with up to four decimal places.';
  end if;

  if p_initial_unit_cost_minor is not null and p_initial_unit_cost_minor < 0 then
    raise exception 'Opening stock unit cost cannot be negative.';
  end if;

  v_quantity := p_initial_quantity::numeric(20,4);

  if p_item_type = 'service' and (v_quantity <> 0 or p_initial_unit_cost_minor is not null) then
    raise exception 'Services cannot have opening inventory.';
  end if;

  if v_quantity = 0 and p_initial_unit_cost_minor is not null then
    raise exception 'An opening stock cost can only be supplied when opening quantity is greater than zero.';
  end if;

  if not exists (
    select 1 from public.business_locations l
    where l.id = p_location_id
      and l.business_id = p_business_id
      and l.is_active
  ) then
    raise exception 'Choose an active location belonging to this business.';
  end if;

  if p_category_id is not null and not exists (
    select 1 from public.catalog_categories c
    where c.id = p_category_id
      and c.business_id = p_business_id
      and c.item_type = p_item_type
      and c.is_active
  ) then
    raise exception 'The selected category is not active or does not match this item type.';
  end if;

  -- Serialize catalogue creation per business so concurrent requests cannot exceed a hard plan limit.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_business_id::text,0)
  );

  select bab.billing_account_id
  into v_billing_account_id
  from public.billing_account_businesses bab
  where bab.business_id = p_business_id;

  if v_billing_account_id is null then
    raise exception 'This business is not linked to a billing account. Refresh subscription setup before adding an item.';
  end if;

  select s.plan_id
  into v_plan_id
  from public.subscriptions s
  where s.billing_account_id = v_billing_account_id
    and s.status in ('active','trialing')
  order by s.created_at desc
  limit 1
  for update;

  if v_plan_id is null then
    raise exception 'An active subscription is required to add catalogue items.';
  end if;

  select pe.value_type, pe.numeric_value, pe.enforcement_mode
  into v_entitlement_type, v_catalogue_limit, v_enforcement_mode
  from public.plan_entitlements pe
  where pe.plan_id = v_plan_id
    and pe.entitlement_key = 'catalogue.active_items_per_business';

  if v_enforcement_mode is null then
    raise exception 'The active subscription does not have a configured catalogue entitlement.';
  end if;

  if v_enforcement_mode = 'hard' then
    if v_entitlement_type <> 'number' or v_catalogue_limit is null or v_catalogue_limit < 0 then
      raise exception 'The catalogue capacity for this subscription is not configured correctly.';
    end if;

    select count(*)
    into v_active_item_count
    from public.catalog_items ci
    where ci.business_id = p_business_id
      and ci.is_active;

    if v_active_item_count >= v_catalogue_limit then
      raise exception 'This business has reached its active catalogue item limit for the current plan.';
    end if;
  end if;

  begin
    insert into public.catalog_items (
      business_id,item_type,category_id,name,description,sku,barcode,unit_label,
      purchase_price_minor,selling_price_minor,created_by
    ) values (
      p_business_id,p_item_type,p_category_id,btrim(p_name),
      nullif(btrim(p_description),''),nullif(btrim(p_sku),''),nullif(btrim(p_barcode),''),
      btrim(p_unit_label),p_purchase_price_minor,p_selling_price_minor,v_user_id
    )
    returning id into v_item_id;
  exception
    when unique_violation then
      raise exception 'A catalogue item with this SKU or barcode already exists in this business.';
  end;

  insert into public.location_catalog_items (
    business_id,location_id,catalog_item_id,created_by
  ) values (
    p_business_id,p_location_id,v_item_id,v_user_id
  );

  if p_item_type = 'product' then
    insert into public.location_inventory_stock (
      business_id,location_id,catalog_item_id,quantity_on_hand,average_unit_cost_minor,created_by
    ) values (
      p_business_id,p_location_id,v_item_id,v_quantity,p_initial_unit_cost_minor,v_user_id
    );

    if v_quantity > 0 then
      insert into public.location_inventory_movements (
        business_id,location_id,catalog_item_id,movement_type,quantity,
        quantity_before,quantity_after,unit_cost_minor,notes,created_by
      ) values (
        p_business_id,p_location_id,v_item_id,'opening',v_quantity,
        0,v_quantity,p_initial_unit_cost_minor,'Opening stock',v_user_id
      );
    end if;
  end if;

  return v_item_id;
end;
$function$;

create or replace function public.create_catalog_item_at_location(
  p_business_id uuid,
  p_location_id uuid,
  p_item_type text,
  p_category_id uuid,
  p_name text,
  p_description text,
  p_sku text,
  p_barcode text,
  p_unit_label text,
  p_purchase_price_minor bigint,
  p_selling_price_minor bigint,
  p_initial_quantity numeric,
  p_initial_unit_cost_minor bigint
) returns uuid
language sql
set search_path = ''
as $function$
  select private.create_catalog_item_at_location(
    p_business_id,p_location_id,p_item_type,p_category_id,p_name,p_description,
    p_sku,p_barcode,p_unit_label,p_purchase_price_minor,p_selling_price_minor,
    p_initial_quantity,p_initial_unit_cost_minor
  );
$function$;

revoke all on function private.create_catalog_item_at_location(uuid,uuid,text,uuid,text,text,text,text,text,bigint,bigint,numeric,bigint) from public,anon,authenticated;
revoke all on function public.create_catalog_item_at_location(uuid,uuid,text,uuid,text,text,text,text,text,bigint,bigint,numeric,bigint) from public,anon,authenticated;
grant execute on function private.create_catalog_item_at_location(uuid,uuid,text,uuid,text,text,text,text,text,bigint,bigint,numeric,bigint) to authenticated;
grant execute on function public.create_catalog_item_at_location(uuid,uuid,text,uuid,text,text,text,text,text,bigint,bigint,numeric,bigint) to authenticated;
