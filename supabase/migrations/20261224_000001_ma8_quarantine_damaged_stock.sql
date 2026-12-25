-- MA8: track returned non-sellable inventory and controlled disposition.
alter table public.sales_return_items add constraint sales_return_items_business_id_id_unique unique(business_id,id);
create table public.location_non_sellable_stock (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.businesses(id) on delete restrict,
 location_id uuid not null,
 catalog_item_id uuid not null,
 source_return_item_id uuid not null,
 source_return_id uuid not null,
 original_disposition text not null check (original_disposition in ('damaged','quarantine','write_off')),
 status text not null check (status in ('quarantined','damaged','released','written_off')),
 quantity numeric(20,4) not null check (quantity>0 and quantity=round(quantity,4)),
 unit_cost_minor bigint check (unit_cost_minor is null or unit_cost_minor>=0),
 notes text,
 resolution_note text,
 received_at timestamptz not null default now(),
 resolved_at timestamptz,
 resolved_by uuid references auth.users(id),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 constraint non_sellable_source_unique unique (business_id,source_return_item_id),
 constraint non_sellable_location_fk foreign key (business_id,location_id) references public.business_locations(business_id,id) on delete restrict,
 constraint non_sellable_catalog_fk foreign key (business_id,catalog_item_id) references public.catalog_items(business_id,id) on delete restrict,
 constraint non_sellable_return_fk foreign key (business_id,source_return_id) references public.sales_returns(business_id,id) on delete restrict,
 constraint non_sellable_return_item_fk foreign key (business_id,source_return_item_id) references public.sales_return_items(business_id,id) on delete restrict
);

create index location_non_sellable_stock_location_status_idx
 on public.location_non_sellable_stock(business_id,location_id,status,received_at desc);
create index location_non_sellable_stock_item_idx
 on public.location_non_sellable_stock(business_id,catalog_item_id,status);

alter table public.location_non_sellable_stock enable row level security;
create policy location_non_sellable_stock_read on public.location_non_sellable_stock
 for select to authenticated using (
  private.has_business_role(business_id,array['owner','admin','manager','accountant','staff']::text[])
 );
revoke all on public.location_non_sellable_stock from public,anon,authenticated;
grant select on public.location_non_sellable_stock to authenticated;

-- Automatically register damaged, quarantined and written-off returned products.
-- Sellable quantity is deliberately untouched by this trigger.
create or replace function private.capture_non_sellable_return_item()
returns trigger language plpgsql security definer set search_path=''
as $fn$
declare r public.sales_returns%rowtype; avg_cost bigint; initial_status text;
begin
 if new.item_type_snapshot<>'product' or new.disposition not in ('damaged','quarantine','write_off') then
  return new;
 end if;
 select * into r from public.sales_returns
  where business_id=new.business_id and id=new.return_id;
 if not found then raise exception 'Return record not found for non-sellable stock.'; end if;
 select average_unit_cost_minor into avg_cost
  from public.location_inventory_stock
  where business_id=new.business_id and location_id=r.location_id and catalog_item_id=new.catalog_item_id;
 initial_status:=case new.disposition
  when 'damaged' then 'damaged'
  when 'quarantine' then 'quarantined'
  else 'written_off'
 end;
 insert into public.location_non_sellable_stock(
  business_id,location_id,catalog_item_id,source_return_item_id,source_return_id,
  original_disposition,status,quantity,unit_cost_minor,notes,resolved_at,resolved_by
 ) values (
  new.business_id,r.location_id,new.catalog_item_id,new.id,new.return_id,
  new.disposition,initial_status,new.quantity,avg_cost,r.reason,
  case when initial_status='written_off' then now() else null end,
  case when initial_status='written_off' then r.processed_by else null end
 );
 return new;
end;
$fn$;

drop trigger if exists ma8_capture_non_sellable_return on public.sales_return_items;
create trigger ma8_capture_non_sellable_return
 after insert on public.sales_return_items
 for each row execute function private.capture_non_sellable_return_item();

-- Controlled lifecycle:
-- quarantined -> released or written_off
-- damaged -> quarantined or written_off
-- written_off/released are terminal.
create or replace function private.resolve_location_non_sellable_stock(
 p_business_id uuid,p_record_id uuid,p_action text,p_note text default null
) returns void language plpgsql security definer set search_path=''
as $fn$
declare u uuid:=(select auth.uid()); item public.location_non_sellable_stock%rowtype;
 st public.location_inventory_stock%rowtype; after_qty numeric(20,4); next_status text;
begin
 if u is null then raise exception 'Authentication is required.'; end if;
 if not private.has_business_role(p_business_id,array['owner','admin','manager']::text[]) then
  raise exception 'Only owners, admins and managers can resolve non-sellable stock.';
 end if;
 if p_action not in ('release','quarantine','write_off') then raise exception 'Choose a valid stock disposition action.'; end if;
 if p_note is not null and char_length(p_note)>1000 then raise exception 'Resolution note cannot exceed 1000 characters.'; end if;
 select * into item from public.location_non_sellable_stock
  where business_id=p_business_id and id=p_record_id for update;
 if not found then raise exception 'Non-sellable stock record not found.'; end if;
 if item.status in ('released','written_off') then raise exception 'This record has already been resolved.'; end if;
 if item.status='quarantined' and p_action='quarantine' then raise exception 'This item is already quarantined.'; end if;
 if item.status='damaged' and p_action='release' then raise exception 'Damaged stock must be moved to quarantine and inspected before it can be released.'; end if;
 if item.status='quarantined' and p_action='release' then
  insert into public.location_inventory_stock(business_id,location_id,catalog_item_id,created_by)
  values(p_business_id,item.location_id,item.catalog_item_id,u)
  on conflict(business_id,location_id,catalog_item_id) do nothing;
  select * into st from public.location_inventory_stock
   where business_id=p_business_id and location_id=item.location_id and catalog_item_id=item.catalog_item_id for update;
  after_qty:=st.quantity_on_hand+item.quantity;
  update public.location_inventory_stock
   set quantity_on_hand=after_qty,
       average_unit_cost_minor=case
        when item.unit_cost_minor is null then average_unit_cost_minor
        when st.quantity_on_hand<=0 then item.unit_cost_minor
        else round(((st.quantity_on_hand*coalesce(st.average_unit_cost_minor,0))+
                    (item.quantity*item.unit_cost_minor))/(st.quantity_on_hand+item.quantity))::bigint
       end,
       updated_at=now()
   where business_id=p_business_id and location_id=item.location_id and catalog_item_id=item.catalog_item_id;
  insert into public.location_inventory_movements(
   business_id,location_id,catalog_item_id,movement_type,quantity,quantity_before,quantity_after,
   unit_cost_minor,notes,created_by
  ) values (
   p_business_id,item.location_id,item.catalog_item_id,'received',item.quantity,
   st.quantity_on_hand,after_qty,item.unit_cost_minor,
   'Quarantine release — non-sellable record '||item.id||case when nullif(btrim(p_note),'') is null then '' else ' — '||btrim(p_note) end,u
  );
  next_status:='released';
 elsif p_action='quarantine' then
  next_status:='quarantined';
 elsif p_action='write_off' then
  next_status:='written_off';
 else
  raise exception 'This transition is not allowed.';
 end if;
 update public.location_non_sellable_stock
  set status=next_status,
      resolution_note=nullif(btrim(p_note),''),
      resolved_at=case when next_status in ('released','written_off') then now() else null end,
      resolved_by=case when next_status in ('released','written_off') then u else null end,
      updated_at=now()
  where business_id=p_business_id and id=p_record_id;
end;
$fn$;

create or replace function public.resolve_location_non_sellable_stock(
 p_business_id uuid,p_record_id uuid,p_action text,p_note text default null
) returns void language sql set search_path='' as $fn$
 select private.resolve_location_non_sellable_stock(p_business_id,p_record_id,p_action,p_note);
$fn$;

revoke all on function private.capture_non_sellable_return_item() from public,anon,authenticated;
revoke all on function private.resolve_location_non_sellable_stock(uuid,uuid,text,text) from public,anon,authenticated;
revoke all on function public.resolve_location_non_sellable_stock(uuid,uuid,text,text) from public,anon;
grant execute on function public.resolve_location_non_sellable_stock(uuid,uuid,text,text) to authenticated;

-- Keep lifecycle changes visible in the business-wide activity history.
drop trigger if exists ma5_audit_location_non_sellable_stock on public.location_non_sellable_stock;
create trigger ma5_audit_location_non_sellable_stock
 after insert or update or delete on public.location_non_sellable_stock
 for each row execute function private.capture_business_activity();
