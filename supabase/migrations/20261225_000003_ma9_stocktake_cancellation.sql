-- MA9 follow-up: safely close stale or abandoned draft stocktakes.
create or replace function public.cancel_location_stocktake(
 p_business_id uuid,p_stocktake_id uuid
) returns void
language plpgsql security definer set search_path=''
as $fn$
declare u uuid:=(select auth.uid()); v_status text;
begin
 if u is null then raise exception 'Authentication is required.'; end if;
 if not private.has_business_role(p_business_id,array['owner','admin','manager']::text[]) then
  raise exception 'Only owners, admins and managers can cancel a stocktake.';
 end if;
 select status into v_status from public.location_stocktakes where business_id=p_business_id and id=p_stocktake_id for update;
 if not found then raise exception 'Stocktake not found.'; end if;
 if v_status<>'draft' then raise exception 'Only a draft stocktake can be cancelled.'; end if;
 update public.location_stocktakes set status='cancelled' where business_id=p_business_id and id=p_stocktake_id;
end;
$fn$;
revoke all on function public.cancel_location_stocktake(uuid,uuid) from public,anon;
grant execute on function public.cancel_location_stocktake(uuid,uuid) to authenticated;
