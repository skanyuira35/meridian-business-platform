-- MA4: location-specific product and service catalogues.
-- Catalogue definitions remain tenant-owned records; location membership determines
-- where each item/category is available. Transfers automatically add destination membership.

create table public.location_catalog_items (
  business_id uuid not null,
  location_id uuid not null,
  catalog_item_id uuid not null,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  constraint location_catalog_items_pk primary key (business_id, location_id, catalog_item_id),
  constraint location_catalog_items_location_fk foreign key (business_id, location_id)
    references public.business_locations(business_id, id) on delete cascade,
  constraint location_catalog_items_item_fk foreign key (business_id, catalog_item_id)
    references public.catalog_items(business_id, id) on delete cascade
);

create index location_catalog_items_lookup_idx
  on public.location_catalog_items(business_id, location_id, catalog_item_id);

create table public.location_catalog_categories (
  business_id uuid not null,
  location_id uuid not null,
  catalog_category_id uuid not null,
  item_type text not null check (item_type in ('product','service')),
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  constraint location_catalog_categories_pk primary key (business_id, location_id, catalog_category_id),
  constraint location_catalog_categories_location_fk foreign key (business_id, location_id)
    references public.business_locations(business_id, id) on delete cascade,
  constraint location_catalog_categories_category_fk foreign key (business_id, catalog_category_id, item_type)
    references public.catalog_categories(business_id, id, item_type) on delete cascade
);

create index location_catalog_categories_lookup_idx
  on public.location_catalog_categories(business_id, location_id, catalog_category_id);

alter table public.location_catalog_items enable row level security;
alter table public.location_catalog_categories enable row level security;

create policy location_catalog_items_select_for_members
  on public.location_catalog_items for select to authenticated
  using (private.has_business_role(business_id,array['owner','admin','manager','accountant','staff']::text[]));
create policy location_catalog_items_insert_for_managers
  on public.location_catalog_items for insert to authenticated
  with check (created_by=(select auth.uid()) and private.has_business_role(business_id,array['owner','admin','manager']::text[]));
create policy location_catalog_categories_select_for_members
  on public.location_catalog_categories for select to authenticated
  using (private.has_business_role(business_id,array['owner','admin','manager','accountant','staff']::text[]));
create policy location_catalog_categories_insert_for_managers
  on public.location_catalog_categories for insert to authenticated
  with check (created_by=(select auth.uid()) and private.has_business_role(business_id,array['owner','admin','manager']::text[]));

revoke all on public.location_catalog_items, public.location_catalog_categories from public, anon, authenticated;
grant select on public.location_catalog_items, public.location_catalog_categories to authenticated;
grant insert (business_id, location_id, catalog_item_id) on public.location_catalog_items to authenticated;
grant insert (business_id, location_id, catalog_category_id, item_type) on public.location_catalog_categories to authenticated;

-- Existing catalogue records remain available in their historical/default location.
insert into public.location_catalog_items(business_id, location_id, catalog_item_id, created_by)
select ci.business_id, bl.id, ci.id, ci.created_by
from public.catalog_items ci
join public.business_locations bl on bl.business_id=ci.business_id and bl.is_default
on conflict do nothing;

insert into public.location_catalog_categories(business_id, location_id, catalog_category_id, item_type, created_by)
select cc.business_id, bl.id, cc.id, cc.item_type, cc.created_by
from public.catalog_categories cc
join public.business_locations bl on bl.business_id=cc.business_id and bl.is_default
on conflict do nothing;

-- Existing transfer history retains the same catalogue item at both ends.
alter table public.stock_transfer_items
  add column if not exists destination_catalog_item_id uuid;

update public.stock_transfer_items
set destination_catalog_item_id=catalog_item_id
where destination_catalog_item_id is null;

alter table public.stock_transfer_items
  alter column destination_catalog_item_id set not null;

alter table public.stock_transfer_items
  add constraint stock_transfer_items_destination_catalog_fk
  foreign key (business_id, destination_catalog_item_id)
  references public.catalog_items(business_id, id);

-- Replace the transfer function with a location-catalogue-aware version.
create or replace function private.transfer_location_stock(
  p_business_id uuid,
  p_source_location_id uuid,
  p_destination_location_id uuid,
  p_catalog_item_id uuid,
  p_quantity numeric,
  p_transfer_number text,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path to ''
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
  if not private.has_business_role(p_business_id,array['owner','admin','manager']::text[]) then
    raise exception 'Only an owner, admin or manager can transfer stock between locations.';
  end if;
  if p_source_location_id=p_destination_location_id then raise exception 'Source and destination locations must be different.'; end if;
  if p_quantity is null or p_quantity<=0 or p_quantity<>round(p_quantity,4) then
    raise exception 'Transfer quantity must be positive with no more than four decimal places.';
  end if;
  if p_transfer_number is null or char_length(btrim(p_transfer_number)) not between 1 and 40 then
    raise exception 'Transfer number must contain between 1 and 40 characters.';
  end if;
  if p_notes is not null and char_length(p_notes)>1000 then raise exception 'Transfer notes cannot exceed 1000 characters.'; end if;
  if not exists(select 1 from public.business_locations l where l.id=p_source_location_id and l.business_id=p_business_id and l.is_active)
     or not exists(select 1 from public.business_locations l where l.id=p_destination_location_id and l.business_id=p_business_id and l.is_active) then
    raise exception 'Both locations must be active locations belonging to this business.';
  end if;
  if not exists(
    select 1 from public.catalog_items ci
    join public.location_catalog_items lci on lci.business_id=ci.business_id and lci.catalog_item_id=ci.id
    where ci.id=p_catalog_item_id and ci.business_id=p_business_id and ci.item_type='product'
      and lci.location_id=p_source_location_id and ci.is_active
  ) then raise exception 'The selected product is not active in the source location catalogue.'; end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    p_business_id::text||':'||p_source_location_id::text||':'||p_catalog_item_id::text,0));

  -- The transferred product is automatically registered in the destination catalogue.
  insert into public.location_catalog_items(business_id,location_id,catalog_item_id,created_by)
  values(p_business_id,p_destination_location_id,p_catalog_item_id,v_user_id)
  on conflict do nothing;

  insert into public.location_inventory_stock(business_id,location_id,catalog_item_id,created_by)
  values(p_business_id,p_source_location_id,p_catalog_item_id,v_user_id),
        (p_business_id,p_destination_location_id,p_catalog_item_id,v_user_id)
  on conflict(business_id,location_id,catalog_item_id) do nothing;

  select quantity_on_hand,average_unit_cost_minor into v_source_qty,v_source_cost
  from public.location_inventory_stock
  where business_id=p_business_id and location_id=p_source_location_id and catalog_item_id=p_catalog_item_id
  for update;

  select quantity_on_hand,average_unit_cost_minor into v_dest_qty,v_dest_cost
  from public.location_inventory_stock
  where business_id=p_business_id and location_id=p_destination_location_id and catalog_item_id=p_catalog_item_id
  for update;

  if v_source_qty<p_quantity then
    raise exception 'Insufficient stock at the source location. Available: %, required: %.',v_source_qty,p_quantity;
  end if;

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

  insert into public.stock_transfer_items(business_id,transfer_id,catalog_item_id,destination_catalog_item_id,quantity,unit_cost_minor,source_movement_id,destination_movement_id)
  values(p_business_id,v_transfer_id,p_catalog_item_id,p_catalog_item_id,p_quantity,v_source_cost,v_source_movement_id,v_dest_movement_id);

  return v_transfer_id;
end;
$function$;

revoke all on function private.transfer_location_stock(uuid,uuid,uuid,uuid,numeric,text,text) from public, anon, authenticated;
grant execute on function private.transfer_location_stock(uuid,uuid,uuid,uuid,numeric,text,text) to authenticated;
