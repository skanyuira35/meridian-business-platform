create or replace function private.update_business_location(
 p_business_id uuid,p_location_id uuid,p_name text,p_code text,p_address text,p_is_active boolean
) returns uuid
language plpgsql
security definer
set search_path=''
as $function$
declare v_user_id uuid := (select auth.uid()); v_default boolean; v_current_active boolean;
begin
 if v_user_id is null then raise exception 'Authentication is required.'; end if;
 if not private.has_business_role(p_business_id,array['owner','admin','manager']::text[]) then
   raise exception 'You do not have permission to manage locations for this business.';
 end if;
 if p_name is null or char_length(btrim(p_name)) not between 1 and 120 then
   raise exception 'Location name must contain between 1 and 120 characters.';
 end if;
 if p_code is not null and char_length(btrim(p_code))>32 then raise exception 'Location code cannot exceed 32 characters.'; end if;
 if p_address is not null and char_length(btrim(p_address))>300 then raise exception 'Location address cannot exceed 300 characters.'; end if;
 select l.is_default,l.is_active into v_default,v_current_active
 from public.business_locations l where l.id=p_location_id and l.business_id=p_business_id for update;
 if not found then raise exception 'Location not found in this business.'; end if;
 if v_default and p_is_active is false then raise exception 'The default location cannot be deactivated.'; end if;
 if v_current_active and p_is_active is false then
   if exists(select 1 from public.location_inventory_stock s where s.business_id=p_business_id and s.location_id=p_location_id and s.quantity_on_hand<>0) then
     raise exception 'Move or adjust all remaining stock before deactivating this location.';
   end if;
   if exists(select 1 from public.sales s where s.business_id=p_business_id and s.location_id=p_location_id and s.status='draft') then
     raise exception 'Reassign or complete draft sales before deactivating this location.';
   end if;
 end if;
 update public.business_locations
 set name=btrim(p_name),code=nullif(btrim(p_code),''),address=nullif(btrim(p_address),''),
     is_active=coalesce(p_is_active,true),updated_at=pg_catalog.now()
 where id=p_location_id and business_id=p_business_id;
 return p_location_id;
end;
$function$;

create or replace function public.update_business_location(
 p_business_id uuid,p_location_id uuid,p_name text,p_code text,p_address text,p_is_active boolean
) returns uuid
language sql
set search_path=''
as $function$
 select private.update_business_location(p_business_id,p_location_id,p_name,p_code,p_address,p_is_active);
$function$;

revoke all on function private.update_business_location(uuid,uuid,text,text,text,boolean) from public,anon;
revoke all on function public.update_business_location(uuid,uuid,text,text,text,boolean) from public,anon;
grant execute on function private.update_business_location(uuid,uuid,text,text,text,boolean) to authenticated;
grant execute on function public.update_business_location(uuid,uuid,text,text,text,boolean) to authenticated;
