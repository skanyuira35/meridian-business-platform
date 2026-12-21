create or replace function private.update_sale_location(
  p_business_id uuid,p_sale_id uuid,p_location_id uuid
) returns uuid
language plpgsql
security definer
set search_path=''
as $function$
declare v_user_id uuid := (select auth.uid()); v_status text;
begin
  if v_user_id is null then raise exception 'Authentication is required.'; end if;
  if not private.has_business_role(p_business_id,array['owner','admin','manager','accountant','staff']::text[]) then
    raise exception 'You do not have permission to update sales for this business.';
  end if;
  if not exists(select 1 from public.business_locations l where l.id=p_location_id and l.business_id=p_business_id and l.is_active) then
    raise exception 'Select an active location in this business.';
  end if;
  select s.status into v_status from public.sales s
  where s.id=p_sale_id and s.business_id=p_business_id
    and (s.created_by=v_user_id or private.has_business_role(p_business_id,array['owner','admin','manager','accountant']::text[]))
  for update;
  if not found then raise exception 'Sale not found or access denied.'; end if;
  if v_status<>'draft' then raise exception 'Only draft sales can change location.'; end if;
  update public.sales set location_id=p_location_id,updated_at=pg_catalog.now()
  where id=p_sale_id and business_id=p_business_id;
  return p_sale_id;
end;
$function$;

create or replace function public.update_sale_location(
  p_business_id uuid,p_sale_id uuid,p_location_id uuid
) returns uuid
language sql
set search_path=''
as $function$
  select private.update_sale_location(p_business_id,p_sale_id,p_location_id);
$function$;

revoke all on function public.update_sale_location(uuid,uuid,uuid) from public,anon;
revoke all on function private.update_sale_location(uuid,uuid,uuid) from public,anon;
grant execute on function private.update_sale_location(uuid,uuid,uuid) to authenticated;
grant execute on function public.update_sale_location(uuid,uuid,uuid) to authenticated;
