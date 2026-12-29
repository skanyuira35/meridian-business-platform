-- MA9: controlled location stocktakes and variance reconciliation.
create table public.location_stocktakes (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.businesses(id) on delete restrict,
 location_id uuid not null,
 stocktake_number text not null,
 status text not null default 'draft' check (status in ('draft','completed','cancelled')),
 notes text,
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 completed_by uuid references auth.users(id),
 completed_at timestamptz,
 constraint location_stocktakes_location_fk foreign key (business_id,location_id)
  references public.business_locations(business_id,id) on delete restrict,
 constraint location_stocktakes_number_unique unique (business_id,stocktake_number),
 constraint location_stocktakes_business_id_id_unique unique (business_id,id)
);
create table public.location_stocktake_items (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null,
 stocktake_id uuid not null,
 catalog_item_id uuid not null,
 quantity_snapshot numeric(20,4) not null check (quantity_snapshot>=0 and quantity_snapshot=round(quantity_snapshot,4)),
 average_unit_cost_minor bigint check (average_unit_cost_minor is null or average_unit_cost_minor>=0),
 counted_quantity numeric(20,4) check (counted_quantity is null or (counted_quantity>=0 and counted_quantity=round(counted_quantity,4))),
 variance_quantity numeric(20,4),
 notes text,
 counted_by uuid references auth.users(id),
 counted_at timestamptz,
 created_at timestamptz not null default now(),
 constraint location_stocktake_items_session_fk foreign key (business_id,stocktake_id)
  references public.location_stocktakes(business_id,id) on delete restrict,
 constraint location_stocktake_items_catalog_fk foreign key (business_id,catalog_item_id)
  references public.catalog_items(business_id,id) on delete restrict,
 constraint location_stocktake_items_unique unique (business_id,stocktake_id,catalog_item_id)
);
create index location_stocktakes_location_idx on public.location_stocktakes(business_id,location_id,created_at desc);
create index location_stocktake_items_session_idx on public.location_stocktake_items(business_id,stocktake_id,catalog_item_id);
alter table public.location_stocktakes enable row level security;
alter table public.location_stocktake_items enable row level security;
create policy location_stocktakes_read on public.location_stocktakes for select to authenticated using (
 private.has_business_role(business_id,array['owner','admin','manager','accountant','staff']::text[])
);
create policy location_stocktake_items_read on public.location_stocktake_items for select to authenticated using (
 private.has_business_role(business_id,array['owner','admin','manager','accountant','staff']::text[])
);
revoke all on public.location_stocktakes from public,anon,authenticated;
revoke all on public.location_stocktake_items from public,anon,authenticated;
grant select on public.location_stocktakes,public.location_stocktake_items to authenticated;

create or replace function public.create_location_stocktake(p_business_id uuid,p_location_id uuid,p_notes text default null)
returns uuid language plpgsql security definer set search_path=''
as $fn$
declare u uuid:=(select auth.uid()); v_id uuid; v_number text;
begin
 if u is null then raise exception 'Authentication is required.'; end if;
 if not private.has_business_role(p_business_id,array['owner','admin','manager']::text[]) then raise exception 'Only owners, admins and managers can start a stocktake.'; end if;
 if p_notes is not null and char_length(p_notes)>2000 then raise exception 'Stocktake notes cannot exceed 2000 characters.'; end if;
 if not exists(select 1 from public.business_locations l where l.id=p_location_id and l.business_id=p_business_id and l.is_active) then raise exception 'Select an active location in this business.'; end if;
 if exists(select 1 from public.location_stocktakes s where s.business_id=p_business_id and s.location_id=p_location_id and s.status='draft') then raise exception 'Complete or cancel the existing draft stocktake at this location before starting another.'; end if;
 v_number:='ST-'||pg_catalog.to_char(pg_catalog.clock_timestamp(),'YYYYMMDD')||'-'||pg_catalog.upper(pg_catalog.substr(pg_catalog.replace(pg_catalog.gen_random_uuid()::text,'-',''),1,6));
 insert into public.location_stocktakes(business_id,location_id,stocktake_number,notes,created_by) values(p_business_id,p_location_id,v_number,nullif(btrim(p_notes),''),u) returning id into v_id;
 insert into public.location_stocktake_items(business_id,stocktake_id,catalog_item_id,quantity_snapshot,average_unit_cost_minor)
 select p_business_id,v_id,lc.catalog_item_id,coalesce(st.quantity_on_hand,0),st.average_unit_cost_minor
 from public.location_catalog_items lc join public.catalog_items ci on ci.id=lc.catalog_item_id and ci.business_id=lc.business_id
 left join public.location_inventory_stock st on st.business_id=lc.business_id and st.location_id=lc.location_id and st.catalog_item_id=lc.catalog_item_id
 where lc.business_id=p_business_id and lc.location_id=p_location_id and ci.item_type='product' order by lc.catalog_item_id;
 if not exists(select 1 from public.location_stocktake_items i where i.business_id=p_business_id and i.stocktake_id=v_id) then raise exception 'There are no physical products assigned to this location to count.'; end if;
 return v_id;
end;
$fn$;

create or replace function public.set_location_stocktake_count(p_business_id uuid,p_stocktake_id uuid,p_item_id uuid,p_counted_quantity numeric,p_note text default null)
returns void language plpgsql security definer set search_path=''
as $fn$
declare u uuid:=(select auth.uid()); v_status text;
begin
 if u is null then raise exception 'Authentication is required.'; end if;
 if not private.has_business_role(p_business_id,array['owner','admin','manager']::text[]) then raise exception 'Only owners, admins and managers can enter stocktake counts.'; end if;
 if p_counted_quantity is null or p_counted_quantity<0 or p_counted_quantity<>round(p_counted_quantity,4) then raise exception 'Counted quantity must be zero or greater with no more than four decimal places.'; end if;
 if p_note is not null and char_length(p_note)>1000 then raise exception 'Count note cannot exceed 1000 characters.'; end if;
 select status into v_status from public.location_stocktakes where business_id=p_business_id and id=p_stocktake_id for update;
 if not found then raise exception 'Stocktake not found.'; end if;
 if v_status<>'draft' then raise exception 'Only draft stocktakes can be edited.'; end if;
 update public.location_stocktake_items set counted_quantity=p_counted_quantity,variance_quantity=p_counted_quantity-quantity_snapshot,notes=nullif(btrim(p_note),''),counted_by=u,counted_at=now()
 where business_id=p_business_id and stocktake_id=p_stocktake_id and id=p_item_id;
 if not found then raise exception 'Stocktake item not found.'; end if;
end;
$fn$;

create or replace function public.complete_location_stocktake(p_business_id uuid,p_stocktake_id uuid)
returns void language plpgsql security definer set search_path=''
as $fn$
declare u uuid:=(select auth.uid()); s public.location_stocktakes%rowtype; i record; v_current numeric(20,4); v_variance numeric(20,4);
begin
 if u is null then raise exception 'Authentication is required.'; end if;
 if not private.has_business_role(p_business_id,array['owner','admin','manager']::text[]) then raise exception 'Only owners, admins and managers can complete a stocktake.'; end if;
 select * into s from public.location_stocktakes where business_id=p_business_id and id=p_stocktake_id for update;
 if not found then raise exception 'Stocktake not found.'; end if;
 if s.status<>'draft' then raise exception 'This stocktake is no longer a draft.'; end if;
 if exists(select 1 from public.location_stocktake_items where business_id=p_business_id and stocktake_id=p_stocktake_id and counted_quantity is null) then raise exception 'Count every listed product, including zero quantities, before completing the stocktake.'; end if;
 for i in select * from public.location_stocktake_items where business_id=p_business_id and stocktake_id=p_stocktake_id order by catalog_item_id loop
  insert into public.location_inventory_stock(business_id,location_id,catalog_item_id,created_by) values(p_business_id,s.location_id,i.catalog_item_id,u) on conflict(business_id,location_id,catalog_item_id) do nothing;
  select quantity_on_hand into v_current from public.location_inventory_stock where business_id=p_business_id and location_id=s.location_id and catalog_item_id=i.catalog_item_id for update;
  if v_current<>i.quantity_snapshot then raise exception 'Stock for product % changed after this stocktake began. Cancel it and start a fresh count.',i.catalog_item_id; end if;
 end loop;
 for i in select * from public.location_stocktake_items where business_id=p_business_id and stocktake_id=p_stocktake_id order by catalog_item_id loop
  v_variance:=i.counted_quantity-i.quantity_snapshot;
  if v_variance>0 then
   perform private.record_location_inventory_movement(p_business_id,s.location_id,i.catalog_item_id,'adjustment_in',v_variance,i.average_unit_cost_minor::numeric,'Stocktake '||s.stocktake_number||' — physical count surplus');
  elsif v_variance<0 then
   perform private.record_location_inventory_movement(p_business_id,s.location_id,i.catalog_item_id,'adjustment_out',abs(v_variance),null,'Stocktake '||s.stocktake_number||' — physical count shortage');
  end if;
 end loop;
 update public.location_stocktakes set status='completed',completed_by=u,completed_at=now() where business_id=p_business_id and id=p_stocktake_id;
end;
$fn$;
revoke all on function public.create_location_stocktake(uuid,uuid,text) from public,anon;
revoke all on function public.set_location_stocktake_count(uuid,uuid,uuid,numeric,text) from public,anon;
revoke all on function public.complete_location_stocktake(uuid,uuid) from public,anon;
grant execute on function public.create_location_stocktake(uuid,uuid,text) to authenticated;
grant execute on function public.set_location_stocktake_count(uuid,uuid,uuid,numeric,text) to authenticated;
grant execute on function public.complete_location_stocktake(uuid,uuid) to authenticated;
drop trigger if exists ma9_audit_location_stocktakes on public.location_stocktakes;
create trigger ma9_audit_location_stocktakes after insert or update on public.location_stocktakes for each row execute function private.capture_business_activity();
