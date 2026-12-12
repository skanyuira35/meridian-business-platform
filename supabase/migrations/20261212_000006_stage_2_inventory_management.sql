
-- SENA KREST MAVEN (SKM)
-- Stage 2.3: Inventory Management
-- Business-scoped stock balances and immutable stock movement history.
-- Stock movements are applied atomically through restricted database functions.

begin;

create table public.inventory_stock (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  catalog_item_id uuid not null,

  quantity_on_hand numeric(20,4) not null default 0
    check (quantity_on_hand >= 0),

  reorder_level numeric(20,4)
    check (reorder_level is null or reorder_level >= 0),

  average_unit_cost_minor numeric(20,4)
    check (
      average_unit_cost_minor is null
      or average_unit_cost_minor >= 0
    ),

  created_by uuid not null default auth.uid()
    references auth.users(id) on delete restrict,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  constraint inventory_stock_catalog_item_fk
    foreign key (business_id, catalog_item_id)
    references public.catalog_items (business_id, id)
    on delete restrict,

  constraint inventory_stock_business_item_unique
    unique (business_id, catalog_item_id)
);

create index inventory_stock_business_idx
  on public.inventory_stock (business_id);

create table public.inventory_movements (
  id uuid primary key default gen_random_uuid(),

  business_id uuid not null,
  catalog_item_id uuid not null,

  movement_type text not null
    check (
      movement_type in (
        'opening',
        'received',
        'issued',
        'adjustment_in',
        'adjustment_out'
      )
    ),

  quantity numeric(20,4) not null
    check (quantity > 0),

  quantity_before numeric(20,4) not null
    check (quantity_before >= 0),

  quantity_after numeric(20,4) not null
    check (quantity_after >= 0),

  unit_cost_minor numeric(20,4)
    check (unit_cost_minor is null or unit_cost_minor >= 0),

  notes text
    check (notes is null or char_length(notes) <= 1000),

  created_by uuid not null default auth.uid()
    references auth.users(id) on delete restrict,

  created_at timestamptz not null default now(),

  constraint inventory_movements_stock_fk
    foreign key (business_id, catalog_item_id)
    references public.inventory_stock (business_id, catalog_item_id)
    on delete restrict
);

create index inventory_movements_business_created_idx
  on public.inventory_movements (business_id, created_at desc);

create index inventory_movements_item_created_idx
  on public.inventory_movements (
    business_id,
    catalog_item_id,
    created_at desc
  );

create trigger inventory_stock_set_updated_at
before update on public.inventory_stock
for each row
execute function public.set_updated_at();

alter table public.inventory_stock enable row level security;
alter table public.inventory_movements enable row level security;

create policy "inventory_stock_select_for_members"
on public.inventory_stock
for select
to authenticated
using (
  private.has_business_role(
    business_id,
    array['owner', 'admin', 'manager', 'accountant', 'staff']::text[]
  )
);

create policy "inventory_movements_select_for_members"
on public.inventory_movements
for select
to authenticated
using (
  private.has_business_role(
    business_id,
    array['owner', 'admin', 'manager', 'accountant', 'staff']::text[]
  )
);

revoke all on table
  public.inventory_stock,
  public.inventory_movements
from public, anon, authenticated;

grant select on table
  public.inventory_stock,
  public.inventory_movements
to authenticated;

grant usage on schema private to authenticated;

create or replace function private.record_inventory_movement(
  p_business_id uuid,
  p_catalog_item_id uuid,
  p_movement_type text,
  p_quantity numeric,
  p_unit_cost_minor numeric,
  p_notes text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := (select auth.uid());
  v_item_type text;
  v_current_quantity numeric(20,4);
  v_new_quantity numeric(20,4);
  v_average_cost numeric(20,4);
  v_recorded_cost numeric(20,4);
  v_movement_id uuid;
  v_has_movements boolean;
begin
  if v_user_id is null then
    raise exception 'Authentication is required.';
  end if;

  if not private.has_business_role(
    p_business_id,
    array['owner', 'admin', 'manager']::text[]
  ) then
    raise exception 'You do not have permission to manage inventory for this business.';
  end if;

  if p_movement_type not in (
    'opening',
    'received',
    'issued',
    'adjustment_in',
    'adjustment_out'
  ) then
    raise exception 'Invalid inventory movement type.';
  end if;

  if p_quantity is null
    or p_quantity <= 0
    or p_quantity <> round(p_quantity, 4) then
    raise exception 'Quantity must be greater than zero and have no more than four decimal places.';
  end if;

  if p_unit_cost_minor is not null
    and (
      p_unit_cost_minor < 0
      or p_unit_cost_minor <> round(p_unit_cost_minor, 4)
    ) then
    raise exception 'Unit cost must be zero or greater and have no more than four decimal places.';
  end if;

  if p_movement_type in ('issued', 'adjustment_out')
    and p_unit_cost_minor is not null then
    raise exception 'Unit cost is calculated from the current average cost for stock leaving inventory.';
  end if;

  if p_notes is not null and char_length(p_notes) > 1000 then
    raise exception 'Notes cannot exceed 1000 characters.';
  end if;

  select ci.item_type
    into v_item_type
  from public.catalog_items as ci
  where ci.id = p_catalog_item_id
    and ci.business_id = p_business_id
  for update;

  if not found then
    raise exception 'The selected catalogue item does not belong to this business.';
  end if;

  if v_item_type <> 'product' then
    raise exception 'Inventory can only be tracked for physical products, not services.';
  end if;

  insert into public.inventory_stock (
    business_id,
    catalog_item_id,
    created_by
  )
  values (
    p_business_id,
    p_catalog_item_id,
    v_user_id
  )
  on conflict (business_id, catalog_item_id) do nothing;

  select
    s.quantity_on_hand,
    s.average_unit_cost_minor
  into
    v_current_quantity,
    v_average_cost
  from public.inventory_stock as s
  where s.business_id = p_business_id
    and s.catalog_item_id = p_catalog_item_id
  for update;

  if p_movement_type = 'opening' then
    select exists (
      select 1
      from public.inventory_movements as m
      where m.business_id = p_business_id
        and m.catalog_item_id = p_catalog_item_id
    )
    into v_has_movements;

    if v_current_quantity <> 0 or v_has_movements then
      raise exception 'Opening stock can only be recorded before other stock movements.';
    end if;
  end if;

  if p_movement_type in ('issued', 'adjustment_out')
    and p_quantity > v_current_quantity then
    raise exception 'Insufficient stock. Available quantity: %', v_current_quantity;
  end if;

  if p_movement_type in ('opening', 'received', 'adjustment_in') then
    v_new_quantity := v_current_quantity + p_quantity;
  else
    v_new_quantity := v_current_quantity - p_quantity;
  end if;

  v_recorded_cost := p_unit_cost_minor;

  if p_movement_type in ('opening', 'received', 'adjustment_in')
    and p_unit_cost_minor is not null then
    if v_current_quantity = 0 or v_average_cost is null then
      v_average_cost := p_unit_cost_minor;
    else
      v_average_cost := round(
        (
          (v_current_quantity * v_average_cost)
          + (p_quantity * p_unit_cost_minor)
        ) / v_new_quantity,
        4
      );
    end if;
  end if;

  if p_movement_type in ('issued', 'adjustment_out') then
    v_recorded_cost := v_average_cost;
  end if;

  update public.inventory_stock
  set
    quantity_on_hand = v_new_quantity,
    average_unit_cost_minor = v_average_cost
  where business_id = p_business_id
    and catalog_item_id = p_catalog_item_id;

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
    p_catalog_item_id,
    p_movement_type,
    p_quantity,
    v_current_quantity,
    v_new_quantity,
    v_recorded_cost,
    nullif(btrim(p_notes), ''),
    v_user_id
  )
  returning id into v_movement_id;

  return v_movement_id;
end;
$function$;

create or replace function public.record_inventory_movement(
  p_business_id uuid,
  p_catalog_item_id uuid,
  p_movement_type text,
  p_quantity numeric,
  p_unit_cost_minor numeric default null,
  p_notes text default null
)
returns uuid
language sql
security invoker
set search_path = ''
as $function$
  select private.record_inventory_movement(
    p_business_id,
    p_catalog_item_id,
    p_movement_type,
    p_quantity,
    p_unit_cost_minor,
    p_notes
  );
$function$;

create or replace function private.set_inventory_reorder_level(
  p_business_id uuid,
  p_catalog_item_id uuid,
  p_reorder_level numeric
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := (select auth.uid());
  v_item_type text;
  v_stock_id uuid;
begin
  if v_user_id is null then
    raise exception 'Authentication is required.';
  end if;

  if not private.has_business_role(
    p_business_id,
    array['owner', 'admin', 'manager']::text[]
  ) then
    raise exception 'You do not have permission to manage inventory for this business.';
  end if;

  if p_reorder_level is not null
    and (
      p_reorder_level < 0
      or p_reorder_level <> round(p_reorder_level, 4)
    ) then
    raise exception 'Reorder level must be zero or greater and have no more than four decimal places.';
  end if;

  select ci.item_type
    into v_item_type
  from public.catalog_items as ci
  where ci.id = p_catalog_item_id
    and ci.business_id = p_business_id
  for update;

  if not found then
    raise exception 'The selected catalogue item does not belong to this business.';
  end if;

  if v_item_type <> 'product' then
    raise exception 'Reorder levels can only be set for physical products.';
  end if;

  insert into public.inventory_stock (
    business_id,
    catalog_item_id,
    reorder_level,
    created_by
  )
  values (
    p_business_id,
    p_catalog_item_id,
    p_reorder_level,
    v_user_id
  )
  on conflict (business_id, catalog_item_id)
  do update set
    reorder_level = excluded.reorder_level,
    updated_at = now()
  returning id into v_stock_id;

  return v_stock_id;
end;
$function$;

create or replace function public.set_inventory_reorder_level(
  p_business_id uuid,
  p_catalog_item_id uuid,
  p_reorder_level numeric
)
returns uuid
language sql
security invoker
set search_path = ''
as $function$
  select private.set_inventory_reorder_level(
    p_business_id,
    p_catalog_item_id,
    p_reorder_level
  );
$function$;

revoke all on function private.record_inventory_movement(
  uuid, uuid, text, numeric, numeric, text
) from public, anon;

revoke all on function private.set_inventory_reorder_level(
  uuid, uuid, numeric
) from public, anon;

grant execute on function private.record_inventory_movement(
  uuid, uuid, text, numeric, numeric, text
) to authenticated;

grant execute on function private.set_inventory_reorder_level(
  uuid, uuid, numeric
) to authenticated;

revoke all on function public.record_inventory_movement(
  uuid, uuid, text, numeric, numeric, text
) from public, anon;

revoke all on function public.set_inventory_reorder_level(
  uuid, uuid, numeric
) from public, anon;

grant execute on function public.record_inventory_movement(
  uuid, uuid, text, numeric, numeric, text
) to authenticated;

grant execute on function public.set_inventory_reorder_level(
  uuid, uuid, numeric
) to authenticated;

comment on table public.inventory_stock is
  'Current business-scoped stock balance and reorder threshold for physical catalogue products. Quantity and average cost are maintained only through restricted inventory functions.';

comment on table public.inventory_movements is
  'Append-only business-scoped inventory movement ledger with before/after quantities and cost snapshots.';

comment on column public.inventory_stock.average_unit_cost_minor is
  'Weighted average cost per stock unit, stored in fractional minor currency units for valuation calculations.';

comment on function public.record_inventory_movement(
  uuid, uuid, text, numeric, numeric, text
) is
  'Atomically records an opening, receipt, issue, or adjustment movement and updates the stock balance.';

comment on function public.set_inventory_reorder_level(
  uuid, uuid, numeric
) is
  'Creates or updates the reorder threshold without permitting client changes to stock quantity or valuation.';

commit;
