create or replace function private.sync_location_catalogue_category()
returns trigger language plpgsql security definer set search_path to '' as $function$
declare v_category_id uuid; v_item_type text;
begin
  select ci.category_id,ci.item_type into v_category_id,v_item_type
  from public.catalog_items ci where ci.business_id=new.business_id and ci.id=new.catalog_item_id;
  if v_category_id is not null then
    insert into public.location_catalog_categories(business_id,location_id,catalog_category_id,item_type,created_by)
    values(new.business_id,new.location_id,v_category_id,v_item_type,new.created_by)
    on conflict do nothing;
  end if;
  return new;
end;
$function$;
revoke all on function private.sync_location_catalogue_category() from public,anon,authenticated;
drop trigger if exists location_catalog_items_sync_category on public.location_catalog_items;
create trigger location_catalog_items_sync_category after insert on public.location_catalog_items
for each row execute function private.sync_location_catalogue_category();
