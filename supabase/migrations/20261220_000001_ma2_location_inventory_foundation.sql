
-- SKM multi-location foundation and location-aware inventory ledger.
-- Existing business-wide inventory remains operational during the UI transition;
-- legacy stock/movement writes are mirrored into each business's default location.

create table public.business_locations (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null,
  code text,
  address text,
  is_default boolean not null default false,
  is_active boolean not null default true,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint business_locations_name_check check (char_length(btrim(name)) between 1 and 120),
  constraint business_locations_code_check check (code is null or char_length(btrim(code)) between 1 and 32),
  constraint business_locations_business_id_id_key unique (business_id,id),
  constraint business_locations_business_name_key unique (business_id,name)
);

create unique index business_locations_one_default_idx
  on public.business_locations(business_id) where is_default;
create unique index business_locations_business_code_idx
  on public.business_locations(business_id, lower(code)) where code is not null;
create index business_locations_business_active_idx
  on public.business_locations(business_id,is_active);

alter table public.business_locations enable row level security;
create policy business_locations_select_for_members
  on public.business_locations for select to authenticated
  using (private.has_business_role(business_id,array['owner','admin','manager','accountant','staff']::text[]));
revoke insert, update, delete on public.business_locations from anon, authenticated;
grant select on public.business_locations to authenticated;

create table public.location_inventory_stock (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  location_id uuid not null,
  catalog_item_id uuid not null,
  quantity_on_hand numeric(20,4) not null default 0,
  reorder_level numeric(20,4),
  average_unit_cost_minor numeric(20,4),
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint location_inventory_stock_qty_check check (quantity_on_hand >= 0),
  constraint location_inventory_stock_reorder_check check (reorder_level is null or reorder_level >= 0),
  constraint location_inventory_stock_cost_check check (average_unit_cost_minor is null or average_unit_cost_minor >= 0),
  constraint location_inventory_stock_location_fk
    foreign key (business_id,location_id) references public.business_locations(business_id,id),
  constraint location_inventory_stock_catalog_fk
    foreign key (business_id,catalog_item_id) references public.catalog_items(business_id,id),
  constraint location_inventory_stock_business_location_item_key
    unique (business_id,location_id,catalog_item_id)
);

create table public.location_inventory_movements (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  location_id uuid not null,
  catalog_item_id uuid not null,
  movement_type text not null,
  quantity numeric(20,4) not null,
  quantity_before numeric(20,4) not null,
  quantity_after numeric(20,4) not null,
  unit_cost_minor numeric(20,4),
  notes text,
  transfer_id uuid,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_at timestamptz not null default now(),
  constraint location_inventory_movements_type_check
    check (movement_type in ('opening','received','issued','adjustment_in','adjustment_out','transfer_in','transfer_out')),
  constraint location_inventory_movements_quantity_check check (quantity > 0),
  constraint location_inventory_movements_before_check check (quantity_before >= 0),
  constraint location_inventory_movements_after_check check (quantity_after >= 0),
  constraint location_inventory_movements_cost_check check (unit_cost_minor is null or unit_cost_minor >= 0),
  constraint location_inventory_movements_location_fk
    foreign key (business_id,location_id,catalog_item_id)
    references public.location_inventory_stock(business_id,location_id,catalog_item_id),
  constraint location_inventory_movements_notes_check check (notes is null or char_length(notes) <= 1000)
);
create index location_inventory_movements_lookup_idx
  on public.location_inventory_movements(business_id,location_id,created_at desc);
create index location_inventory_movements_item_idx
  on public.location_inventory_movements(business_id,location_id,catalog_item_id,created_at desc);

alter table public.location_inventory_stock enable row level security;
alter table public.location_inventory_movements enable row level security;
create policy location_inventory_stock_select_for_members
  on public.location_inventory_stock for select to authenticated
  using (private.has_business_role(business_id,array['owner','admin','manager','accountant','staff']::text[]));
create policy location_inventory_movements_select_for_members
  on public.location_inventory_movements for select to authenticated
  using (private.has_business_role(business_id,array['owner','admin','manager','accountant','staff']::text[]));
revoke insert, update, delete on public.location_inventory_stock from anon, authenticated;
revoke insert, update, delete on public.location_inventory_movements from anon, authenticated;
grant select on public.location_inventory_stock,public.location_inventory_movements to authenticated;

create table public.stock_transfers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  transfer_number text not null,
  source_location_id uuid not null,
  destination_location_id uuid not null,
  status text not null default 'completed',
  notes text,
  transferred_by uuid not null default auth.uid() references auth.users(id),
  transferred_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  constraint stock_transfers_status_check check (status = 'completed'),
  constraint stock_transfers_different_locations_check check (source_location_id <> destination_location_id),
  constraint stock_transfers_number_check check (char_length(btrim(transfer_number)) between 1 and 40),
  constraint stock_transfers_notes_check check (notes is null or char_length(notes) <= 1000),
  constraint stock_transfers_source_location_fk foreign key (business_id,source_location_id)
    references public.business_locations(business_id,id),
  constraint stock_transfers_destination_location_fk foreign key (business_id,destination_location_id)
    references public.business_locations(business_id,id),
  constraint stock_transfers_business_number_key unique (business_id,transfer_number),
  constraint stock_transfers_business_id_id_key unique (business_id,id)
);

create table public.stock_transfer_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  transfer_id uuid not null references public.stock_transfers(id) on delete cascade,
  catalog_item_id uuid not null,
  quantity numeric(20,4) not null,
  unit_cost_minor numeric(20,4),
  source_movement_id uuid not null references public.location_inventory_movements(id),
  destination_movement_id uuid not null references public.location_inventory_movements(id),
  created_at timestamptz not null default now(),
  constraint stock_transfer_items_quantity_check check (quantity > 0),
  constraint stock_transfer_items_cost_check check (unit_cost_minor is null or unit_cost_minor >= 0),
  constraint stock_transfer_items_transfer_fk foreign key (business_id,transfer_id)
    references public.stock_transfers(business_id,id),
  constraint stock_transfer_items_catalog_fk foreign key (business_id,catalog_item_id)
    references public.catalog_items(business_id,id)
);

alter table public.stock_transfers enable row level security;
alter table public.stock_transfer_items enable row level security;
create policy stock_transfers_select_for_members
  on public.stock_transfers for select to authenticated
  using (private.has_business_role(business_id,array['owner','admin','manager','accountant','staff']::text[]));
create policy stock_transfer_items_select_for_members
  on public.stock_transfer_items for select to authenticated
  using (private.has_business_role(business_id,array['owner','admin','manager','accountant','staff']::text[]));
revoke insert, update, delete on public.stock_transfers,public.stock_transfer_items from anon,authenticated;
grant select on public.stock_transfers,public.stock_transfer_items to authenticated;

-- Create one default location for every existing business.
insert into public.business_locations(business_id,name,code,is_default,created_by)
select b.id,'Main location','MAIN',true,b.created_by
from public.businesses b
where not exists(select 1 from public.business_locations l where l.business_id=b.id);

-- Seed the location ledger from existing business-wide inventory.
insert into public.location_inventory_stock(
  business_id,location_id,catalog_item_id,quantity_on_hand,reorder_level,
  average_unit_cost_minor,created_by,created_at,updated_at
)
select s.business_id,l.id,s.catalog_item_id,s.quantity_on_hand,s.reorder_level,
       s.average_unit_cost_minor,s.created_by,s.created_at,s.updated_at
from public.inventory_stock s
join public.business_locations l on l.business_id=s.business_id and l.is_default
on conflict(business_id,location_id,catalog_item_id) do update
set quantity_on_hand=excluded.quantity_on_hand,
    reorder_level=excluded.reorder_level,
    average_unit_cost_minor=excluded.average_unit_cost_minor,
    updated_at=excluded.updated_at;

insert into public.location_inventory_movements(
  business_id,location_id,catalog_item_id,movement_type,quantity,
  quantity_before,quantity_after,unit_cost_minor,notes,created_by,created_at
)
select m.business_id,l.id,m.catalog_item_id,m.movement_type,m.quantity,
       m.quantity_before,m.quantity_after,m.unit_cost_minor,m.notes,m.created_by,m.created_at
from public.inventory_movements m
join public.business_locations l on l.business_id=m.business_id and l.is_default;

-- Mirror the still-active legacy inventory workflows into the default location.
create or replace function private.mirror_legacy_stock_to_default_location()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_location_id uuid;
begin
  select l.id into v_location_id
  from public.business_locations l
  where l.business_id=new.business_id and l.is_default and l.is_active;
  if v_location_id is null then
    raise exception 'The business default location is unavailable.';
  end if;

  insert into public.location_inventory_stock(
    business_id,location_id,catalog_item_id,quantity_on_hand,reorder_level,
    average_unit_cost_minor,created_by,created_at,updated_at
  ) values (
    new.business_id,v_location_id,new.catalog_item_id,new.quantity_on_hand,
    new.reorder_level,new.average_unit_cost_minor,new.created_by,new.created_at,new.updated_at
  )
  on conflict(business_id,location_id,catalog_item_id) do update
  set quantity_on_hand=excluded.quantity_on_hand,
      reorder_level=excluded.reorder_level,
      average_unit_cost_minor=excluded.average_unit_cost_minor,
      updated_at=excluded.updated_at;
  return new;
end;
$function$;


create trigger inventory_stock_mirror_default_location
after insert or update on public.inventory_stock
for each row execute function private.mirror_legacy_stock_to_default_location();

-- Transfers that touch the default location must remain visible in the existing
-- inventory screen until the location-aware UI replaces the legacy data source.
create or replace function private.sync_default_location_stock_to_legacy()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if exists(
    select 1 from public.business_locations l
    where l.id=new.location_id and l.business_id=new.business_id
      and l.is_default and l.is_active
  ) then
    update public.inventory_stock s
    set quantity_on_hand=new.quantity_on_hand,
        reorder_level=new.reorder_level,
        average_unit_cost_minor=new.average_unit_cost_minor,
        updated_at=new.updated_at
    where s.business_id=new.business_id
      and s.catalog_item_id=new.catalog_item_id
      and (s.quantity_on_hand,s.reorder_level,s.average_unit_cost_minor)
          is distinct from
          (new.quantity_on_hand,new.reorder_level,new.average_unit_cost_minor);

    if not found then
      insert into public.inventory_stock(
        business_id,catalog_item_id,quantity_on_hand,reorder_level,
        average_unit_cost_minor,created_by,created_at,updated_at
      ) values(
        new.business_id,new.catalog_item_id,new.quantity_on_hand,new.reorder_level,
        new.average_unit_cost_minor,new.created_by,new.created_at,new.updated_at
      )
      on conflict(business_id,catalog_item_id) do nothing;
    end if;
  end if;
  return new;
end;
$function$;

create trigger location_stock_sync_default_to_legacy
after insert or update on public.location_inventory_stock
for each row execute function private.sync_default_location_stock_to_legacy();


create or replace function private.mirror_legacy_movement_to_default_location()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_location_id uuid;
begin
  select l.id into v_location_id
  from public.business_locations l
  where l.business_id=new.business_id and l.is_default and l.is_active;
  if v_location_id is null then
    raise exception 'The business default location is unavailable.';
  end if;

  insert into public.location_inventory_movements(
    business_id,location_id,catalog_item_id,movement_type,quantity,
    quantity_before,quantity_after,unit_cost_minor,notes,created_by,created_at
  ) values (
    new.business_id,v_location_id,new.catalog_item_id,new.movement_type,new.quantity,
    new.quantity_before,new.quantity_after,new.unit_cost_minor,new.notes,new.created_by,new.created_at
  );
  return new;
end;
$function$;

create trigger inventory_movements_mirror_default_location
after insert on public.inventory_movements
for each row execute function private.mirror_legacy_movement_to_default_location();

-- Every new business automatically receives a default location.
create or replace function private.create_default_business_location()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  insert into public.business_locations(business_id,name,code,is_default,created_by)
  values(new.id,'Main location','MAIN',true,new.created_by);
  return new;
end;
$function$;

create trigger businesses_create_default_location
after insert on public.businesses
for each row execute function private.create_default_business_location();

-- Add location attribution to sales and purchase receipts; historical rows are
-- assigned to the default location without changing any financial values.
alter table public.sales add column location_id uuid;
update public.sales s set location_id=l.id
from public.business_locations l
where l.business_id=s.business_id and l.is_default and s.location_id is null;
alter table public.sales alter column location_id set not null;
alter table public.sales add constraint sales_business_location_fk
  foreign key(business_id,location_id) references public.business_locations(business_id,id);

alter table public.purchase_receipts add column location_id uuid;
update public.purchase_receipts r set location_id=l.id
from public.business_locations l
where l.business_id=r.business_id and l.is_default and r.location_id is null;
alter table public.purchase_receipts alter column location_id set not null;
alter table public.purchase_receipts add constraint purchase_receipts_business_location_fk
  foreign key(business_id,location_id) references public.business_locations(business_id,id);

create or replace function private.assign_default_location_to_transaction()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_location_id uuid;
begin
  if new.location_id is null then
    select l.id into v_location_id
    from public.business_locations l
    where l.business_id=new.business_id and l.is_default and l.is_active;
    new.location_id := v_location_id;
  end if;

  if not exists(
    select 1 from public.business_locations l
    where l.id=new.location_id and l.business_id=new.business_id and l.is_active
  ) then
    raise exception 'Choose an active location belonging to this business.';
  end if;
  return new;
end;
$function$;

create trigger sales_assign_location
before insert or update of business_id,location_id on public.sales
for each row execute function private.assign_default_location_to_transaction();
create trigger purchase_receipts_assign_location
before insert or update of business_id,location_id on public.purchase_receipts
for each row execute function private.assign_default_location_to_transaction();

-- Location capacity is enforced server-side against the active subscription.
create or replace function public.create_business_location(
  p_business_id uuid,
  p_name text,
  p_code text default null,
  p_address text default null
)
returns uuid
language plpgsql
security definer
set search_path to ''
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
  if p_name is null or char_length(btrim(p_name)) not between 1 and 120 then
    raise exception 'Location name must contain between 1 and 120 characters.';
  end if;
  if p_code is not null and char_length(btrim(p_code)) not between 1 and 32 then
    raise exception 'Location code must contain between 1 and 32 characters.';
  end if;
  if p_address is not null and char_length(btrim(p_address)) > 300 then
    raise exception 'Location address cannot exceed 300 characters.';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_business_id::text,0));

  select bab.billing_account_id into v_billing_account_id
  from public.billing_account_businesses bab
  where bab.business_id=p_business_id;

  if v_billing_account_id is null then
    raise exception 'This business is not linked to a billing account. Refresh subscription setup before adding a location.';
  end if;

  select s.plan_id into v_plan_id
  from public.subscriptions s
  where s.billing_account_id=v_billing_account_id
    and s.status in ('active','trialing')
  order by s.created_at desc
  limit 1
  for update;

  if v_plan_id is null then raise exception 'An active subscription is required to add a location.'; end if;

  select pe.numeric_value,pe.enforcement_mode
    into v_limit,v_mode
  from public.plan_entitlements pe
  where pe.plan_id=v_plan_id and pe.entitlement_key='locations.per_business';

  if v_mode is distinct from 'hard' or v_limit is null or v_limit < 1 then
    raise exception 'Location capacity is not configured for this subscription.';
  end if;

  if (select count(*) from public.business_locations l
      where l.business_id=p_business_id and l.is_active) >= v_limit then
    raise exception 'This business has reached its location limit for the current plan.';
  end if;

  insert into public.business_locations(business_id,name,code,address,is_default,created_by)
  values(p_business_id,btrim(p_name),nullif(btrim(p_code),''),nullif(btrim(p_address),''),false,v_user_id)
  returning id into v_location_id;

  return v_location_id;
end;
$function$;

revoke all on function public.create_business_location(uuid,text,text,text) from public,anon;
grant execute on function public.create_business_location(uuid,text,text,text) to authenticated;

-- Atomic inter-location transfer: locks balances in stable order, prevents
-- negative stock, and records paired transfer-out / transfer-in ledger entries.
create or replace function public.transfer_location_stock(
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
  if p_source_location_id=p_destination_location_id then
    raise exception 'Source and destination locations must be different.';
  end if;
  if p_quantity is null or p_quantity<=0 or p_quantity<>round(p_quantity,4) then
    raise exception 'Transfer quantity must be positive with no more than four decimal places.';
  end if;
  if p_transfer_number is null or char_length(btrim(p_transfer_number)) not between 1 and 40 then
    raise exception 'Transfer number must contain between 1 and 40 characters.';
  end if;
  if p_notes is not null and char_length(p_notes)>1000 then
    raise exception 'Transfer notes cannot exceed 1000 characters.';
  end if;
  if not exists(select 1 from public.business_locations l where l.id=p_source_location_id and l.business_id=p_business_id and l.is_active)
     or not exists(select 1 from public.business_locations l where l.id=p_destination_location_id and l.business_id=p_business_id and l.is_active) then
    raise exception 'Both locations must be active locations belonging to this business.';
  end if;
  if not exists(select 1 from public.catalog_items ci where ci.id=p_catalog_item_id and ci.business_id=p_business_id and ci.item_type='product') then
    raise exception 'The selected catalogue item is not an inventory product in this business.';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    p_business_id::text||':'||p_catalog_item_id::text,0));

  insert into public.location_inventory_stock(business_id,location_id,catalog_item_id,created_by)
  values
    (p_business_id,p_source_location_id,p_catalog_item_id,v_user_id),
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
  if v_source_cost is null then
    v_new_dest_cost:=v_dest_cost;
  elsif v_dest_qty=0 or v_dest_cost is null then
    v_new_dest_cost:=v_source_cost;
  else
    v_new_dest_cost:=round(((v_dest_qty*v_dest_cost)+(p_quantity*v_source_cost))/v_new_dest_qty,4);
  end if;

  insert into public.stock_transfers(business_id,transfer_number,source_location_id,destination_location_id,notes,transferred_by)
  values(p_business_id,btrim(p_transfer_number),p_source_location_id,p_destination_location_id,nullif(btrim(p_notes),''),v_user_id)
  returning id into v_transfer_id;

  update public.location_inventory_stock
  set quantity_on_hand=v_source_qty-p_quantity,updated_at=now()
  where business_id=p_business_id and location_id=p_source_location_id and catalog_item_id=p_catalog_item_id;

  update public.location_inventory_stock
  set quantity_on_hand=v_new_dest_qty,average_unit_cost_minor=v_new_dest_cost,updated_at=now()
  where business_id=p_business_id and location_id=p_destination_location_id and catalog_item_id=p_catalog_item_id;

  insert into public.location_inventory_movements(
    business_id,location_id,catalog_item_id,movement_type,quantity,quantity_before,quantity_after,
    unit_cost_minor,notes,transfer_id,created_by
  ) values(
    p_business_id,p_source_location_id,p_catalog_item_id,'transfer_out',p_quantity,
    v_source_qty,v_source_qty-p_quantity,v_source_cost,
    'Transfer '||btrim(p_transfer_number)||' to destination location.',v_transfer_id,v_user_id
  ) returning id into v_source_movement_id;

  insert into public.location_inventory_movements(
    business_id,location_id,catalog_item_id,movement_type,quantity,quantity_before,quantity_after,
    unit_cost_minor,notes,transfer_id,created_by
  ) values(
    p_business_id,p_destination_location_id,p_catalog_item_id,'transfer_in',p_quantity,
    v_dest_qty,v_new_dest_qty,v_source_cost,
    'Transfer '||btrim(p_transfer_number)||' from source location.',v_transfer_id,v_user_id
  ) returning id into v_dest_movement_id;

  insert into public.stock_transfer_items(
    business_id,transfer_id,catalog_item_id,quantity,unit_cost_minor,source_movement_id,destination_movement_id
  ) values(p_business_id,v_transfer_id,p_catalog_item_id,p_quantity,v_source_cost,v_source_movement_id,v_dest_movement_id);

  return v_transfer_id;
end;
$function$;

revoke all on function public.transfer_location_stock(uuid,uuid,uuid,uuid,numeric,text,text) from public,anon;
grant execute on function public.transfer_location_stock(uuid,uuid,uuid,uuid,numeric,text,text) to authenticated;

-- Keep the location ledger synchronized while existing inventory screens and
-- RPCs continue to operate against the original business-wide stock table.
grant execute on function private.mirror_legacy_stock_to_default_location() to service_role;
grant execute on function private.mirror_legacy_movement_to_default_location() to service_role;
grant execute on function private.create_default_business_location() to service_role;
grant execute on function private.assign_default_location_to_transaction() to service_role;

comment on table public.business_locations is 'Physical or operational locations belonging to a business; each business has one active default location.';
comment on table public.location_inventory_stock is 'Per-location inventory balances; seeded from legacy business stock and mirrored for legacy default-location workflows.';
comment on table public.location_inventory_movements is 'Append-only per-location stock movement ledger, including paired location transfers.';
