create or replace function private.update_business_location(
 p_business_id uuid,p_location_id uuid,p_name text,p_code text,p_address text,p_is_active boolean
) returns uuid
language plpgsql
security definer
set search_path=''
as $function$
declare
 v_user_id uuid := (select auth.uid());
 v_default boolean;
 v_current_active boolean;
 v_billing_account_id uuid;
 v_plan_id text;
 v_limit bigint;
 v_mode text;
begin
 if v_user_id is null then raise exception 'Authentication is required.'; end if;
 if not private.has_business_role(p_business_id,array['owner','admin','manager']::text[]) then
   raise exception 'You do not have permission to manage locations for this business.';
 end if;
 if p_name is null or char_length(btrim(p_name)) not between 1 and 120 then raise exception 'Location name must contain between 1 and 120 characters.'; end if;
 if p_code is not null and char_length(btrim(p_code))>32 then raise exception 'Location code cannot exceed 32 characters.'; end if;
 if p_address is not null and char_length(btrim(p_address))>300 then raise exception 'Location address cannot exceed 300 characters.'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_business_id::text,0));
 select l.is_default,l.is_active into v_default,v_current_active
 from public.business_locations l where l.id=p_location_id and l.business_id=p_business_id for update;
 if not found then raise exception 'Location not found in this business.'; end if;
 if v_default and p_is_active is false then raise exception 'The default location cannot be deactivated.'; end if;
 if not v_current_active and p_is_active then
   select bab.billing_account_id into v_billing_account_id from public.billing_account_businesses bab where bab.business_id=p_business_id;
   select s.plan_id into v_plan_id from public.subscriptions s
   where s.billing_account_id=v_billing_account_id and s.status in ('active','trialing')
   order by s.created_at desc limit 1 for update;
   select pe.numeric_value,pe.enforcement_mode into v_limit,v_mode
   from public.plan_entitlements pe where pe.plan_id=v_plan_id and pe.entitlement_key='locations.per_business';
   if v_mode is distinct from 'hard' or v_limit is null or v_limit<1 then raise exception 'Location capacity is not configured for this subscription.'; end if;
   if (select count(*) from public.business_locations l where l.business_id=p_business_id and l.is_active)>=v_limit then
     raise exception 'This business has reached its location limit for the current plan.';
   end if;
 end if;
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
