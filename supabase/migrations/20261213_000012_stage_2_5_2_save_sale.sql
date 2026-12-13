create or replace function private.save_sale(
  p_business_id uuid,
  p_sale_id uuid,
  p_sale_number text,
  p_sale_date timestamptz,
  p_customer_contact_id uuid,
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
  v_role text;
  v_currency_code text;
  v_sale_id uuid;
  v_sale_status text;
  v_created_by uuid;
  v_sale_number text := nullif(btrim(p_sale_number), '');
  v_item jsonb;
  v_item_id uuid;
  v_item_type text;
  v_item_name text;
  v_sku text;
  v_unit_label text;
  v_quantity numeric;
  v_unit_price_minor bigint;
  v_line_subtotal_minor bigint;
  v_line_discount_minor bigint;
  v_line_tax_minor bigint;
  v_line_total_minor bigint;
  v_subtotal_minor numeric := 0;
  v_discount_minor numeric := 0;
  v_tax_minor numeric := 0;
  v_total_minor numeric := 0;
  v_line_count integer := 0;
begin
  if v_user_id is null then
    raise exception 'Authentication is required.';
  end if;

  select bm.role
    into v_role
  from public.business_memberships as bm
  where bm.business_id = p_business_id
    and bm.user_id = v_user_id;

  if v_role is null or v_role not in ('owner', 'admin', 'manager', 'accountant', 'staff') then
    raise exception 'You do not have permission to create sales for this business.';
  end if;

  select b.currency_code
    into v_currency_code
  from public.businesses as b
  where b.id = p_business_id
    and b.archived_at is null;

  if not found then
    raise exception 'The business does not exist or is archived.';
  end if;

  if v_sale_number is null or char_length(v_sale_number) > 80 then
    raise exception 'Sale number is required and cannot exceed 80 characters.';
  end if;

  if p_sale_date is null then
    raise exception 'Sale date is required.';
  end if;

  if p_notes is not null and char_length(p_notes) > 2000 then
    raise exception 'Notes cannot exceed 2000 characters.';
  end if;

  if jsonb_typeof(p_items) <> 'array'
    or jsonb_array_length(p_items) < 1
    or jsonb_array_length(p_items) > 200 then
    raise exception 'A sale must contain between 1 and 200 item lines.';
  end if;

  if p_customer_contact_id is not null and not exists (
    select 1
    from public.business_contacts as bc
    where bc.id = p_customer_contact_id
      and bc.business_id = p_business_id
      and bc.is_customer = true
      and bc.is_active = true
  ) then
    raise exception 'The selected customer is not an active customer in this business.';
  end if;

  if p_sale_id is null then
    insert into public.sales (
      business_id, customer_contact_id, sale_number, status, sale_date,
      currency_code, subtotal_minor, discount_minor, tax_minor, total_minor,
      amount_paid_minor, notes, created_by
    )
    values (
      p_business_id, p_customer_contact_id, v_sale_number, 'draft', p_sale_date,
      v_currency_code, 0, 0, 0, 0, 0, nullif(btrim(p_notes), ''), v_user_id
    )
    returning id into v_sale_id;
  else
    select s.status, s.created_by
      into v_sale_status, v_created_by
    from public.sales as s
    where s.id = p_sale_id
      and s.business_id = p_business_id
    for update;

    if not found then
      raise exception 'The selected sale was not found in this business.';
    end if;

    if v_sale_status <> 'draft' then
      raise exception 'Only draft sales can be edited.';
    end if;

    if v_role = 'staff' and v_created_by <> v_user_id then
      raise exception 'Staff can only edit draft sales they created.';
    end if;

    update public.sales
    set customer_contact_id = p_customer_contact_id,
        sale_number = v_sale_number,
        sale_date = p_sale_date,
        currency_code = v_currency_code,
        subtotal_minor = 0,
        discount_minor = 0,
        tax_minor = 0,
        total_minor = 0,
        notes = nullif(btrim(p_notes), '')
    where id = p_sale_id
      and business_id = p_business_id;

    delete from public.sale_items
    where sale_id = p_sale_id
      and business_id = p_business_id;

    v_sale_id := p_sale_id;
  end if;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_line_count := v_line_count + 1;

    if jsonb_typeof(v_item) <> 'object'
      or v_item->>'catalog_item_id' is null
      or v_item->>'quantity' is null
      or v_item->>'unit_price_minor' is null then
      raise exception 'Each sale line must include a catalogue item, quantity and unit price.';
    end if;

    v_item_id := (v_item->>'catalog_item_id')::uuid;
    v_quantity := (v_item->>'quantity')::numeric;
    v_unit_price_minor := (v_item->>'unit_price_minor')::bigint;
    v_line_discount_minor := coalesce((v_item->>'line_discount_minor')::bigint, 0);
    v_line_tax_minor := coalesce((v_item->>'line_tax_minor')::bigint, 0);

    if v_quantity is null or v_quantity <= 0 or v_quantity <> round(v_quantity, 4) then
      raise exception 'Item quantity must be greater than zero and use no more than four decimal places.';
    end if;

    if v_unit_price_minor < 0 or v_line_discount_minor < 0 or v_line_tax_minor < 0 then
      raise exception 'Prices, discounts and taxes cannot be negative.';
    end if;

    select ci.item_type, ci.name, ci.sku, ci.unit_label
      into v_item_type, v_item_name, v_sku, v_unit_label
    from public.catalog_items as ci
    where ci.id = v_item_id
      and ci.business_id = p_business_id
      and ci.is_active = true;

    if not found then
      raise exception 'A selected catalogue item is inactive or does not belong to this business.';
    end if;

    v_line_subtotal_minor := round(v_quantity * v_unit_price_minor)::bigint;

    if v_line_discount_minor > v_line_subtotal_minor then
      raise exception 'A line discount cannot exceed that line subtotal.';
    end if;

    v_line_total_minor := v_line_subtotal_minor - v_line_discount_minor + v_line_tax_minor;

    insert into public.sale_items (
      business_id, sale_id, catalog_item_id, item_type_snapshot,
      item_name_snapshot, sku_snapshot, unit_label_snapshot, quantity,
      unit_price_minor, line_subtotal_minor, line_discount_minor,
      line_tax_minor, line_total_minor
    )
    values (
      p_business_id, v_sale_id, v_item_id, v_item_type,
      v_item_name, v_sku, v_unit_label, v_quantity,
      v_unit_price_minor, v_line_subtotal_minor, v_line_discount_minor,
      v_line_tax_minor, v_line_total_minor
    );

    v_subtotal_minor := v_subtotal_minor + v_line_subtotal_minor;
    v_discount_minor := v_discount_minor + v_line_discount_minor;
    v_tax_minor := v_tax_minor + v_line_tax_minor;
    v_total_minor := v_total_minor + v_line_total_minor;
  end loop;

  if v_subtotal_minor > 9223372036854775807
    or v_discount_minor > 9223372036854775807
    or v_tax_minor > 9223372036854775807
    or v_total_minor > 9223372036854775807 then
    raise exception 'The sale total exceeds the supported amount.';
  end if;

  update public.sales
  set subtotal_minor = v_subtotal_minor::bigint,
      discount_minor = v_discount_minor::bigint,
      tax_minor = v_tax_minor::bigint,
      total_minor = v_total_minor::bigint
  where id = v_sale_id
    and business_id = p_business_id;

  return v_sale_id;
end;
$function$;

revoke all on function private.save_sale(uuid, uuid, text, timestamptz, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function private.save_sale(uuid, uuid, text, timestamptz, uuid, text, jsonb) to authenticated;

create or replace function public.save_sale(
  p_business_id uuid,
  p_sale_id uuid,
  p_sale_number text,
  p_sale_date timestamptz,
  p_customer_contact_id uuid,
  p_notes text,
  p_items jsonb
)
returns uuid
language sql
security invoker
set search_path = ''
as $function$
  select private.save_sale(
    p_business_id, p_sale_id, p_sale_number, p_sale_date,
    p_customer_contact_id, p_notes, p_items
  );
$function$;

revoke all on function public.save_sale(uuid, uuid, text, timestamptz, uuid, text, jsonb) from public, anon;
grant execute on function public.save_sale(uuid, uuid, text, timestamptz, uuid, text, jsonb) to authenticated;
