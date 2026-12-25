-- MA8 fix: the public RPC must execute with its owner's privileges
-- because the underlying private lifecycle function is intentionally not
-- executable directly by authenticated clients. Authorization remains enforced
-- inside the private function through auth.uid() and has_business_role().
create or replace function public.resolve_location_non_sellable_stock(
 p_business_id uuid,p_record_id uuid,p_action text,p_note text default null
) returns void
language sql
security definer
set search_path=''
as $fn$
 select private.resolve_location_non_sellable_stock(p_business_id,p_record_id,p_action,p_note);
$fn$;

revoke all on function public.resolve_location_non_sellable_stock(uuid,uuid,text,text) from public,anon;
grant execute on function public.resolve_location_non_sellable_stock(uuid,uuid,text,text) to authenticated;
