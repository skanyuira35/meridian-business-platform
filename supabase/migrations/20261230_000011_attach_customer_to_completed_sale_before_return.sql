create or replace function private.attach_customer_to_completed_sale(
  p_business_id uuid,
  p_sale_id uuid,
  p_customer_contact_id uuid
)
returns void
language plpgsql
security definer
set search_path=''
as $fn$
declare
  v_user_id uuid := auth.uid();
  v_sale public.sales%rowtype;
begin
  if v_user_id is null then
    raise exception 'Authentication is required.';
  end if;
  if not private.has_business_role(p_business_id,array['owner','admin','manager','accountant']::text[]) then
    raise exception 'You do not have permission to attach a customer to this sale.';
  end if;
  if p_customer_contact_id is null then
    raise exception 'Choose a customer to attach.';
  end if;

  select * into v_sale
  from public.sales
  where business_id=p_business_id and id=p_sale_id
  for update;

  if not found or v_sale.status<>'completed' then
    raise exception 'Only completed sales can be updated from the returns workflow.';
  end if;
  if v_sale.customer_contact_id is not null then
    if v_sale.customer_contact_id=p_customer_contact_id then return; end if;
    raise exception 'This sale already has a customer attached. The customer cannot be changed from the returns workflow.';
  end if;
  if not exists (
    select 1 from public.business_contacts c
    where c.business_id=p_business_id
      and c.id=p_customer_contact_id
      and c.is_customer=true
  ) then
    raise exception 'Choose an active customer belonging to this business.';
  end if;

  update public.sales
  set customer_contact_id=p_customer_contact_id,
      updated_at=pg_catalog.now()
  where business_id=p_business_id and id=p_sale_id
    and customer_contact_id is null;
  if not found then
    raise exception 'The sale customer changed. Refresh the sale and try again.';
  end if;
end;
$fn$;

create or replace function public.attach_customer_to_completed_sale(
  p_business_id uuid,
  p_sale_id uuid,
  p_customer_contact_id uuid
)
returns void
language sql
security invoker
set search_path=''
as $fn$
  select private.attach_customer_to_completed_sale(p_business_id,p_sale_id,p_customer_contact_id);
$fn$;

revoke all on function private.attach_customer_to_completed_sale(uuid,uuid,uuid) from public, anon, authenticated;
grant execute on function private.attach_customer_to_completed_sale(uuid,uuid,uuid) to authenticated;
revoke all on function public.attach_customer_to_completed_sale(uuid,uuid,uuid) from public, anon;
grant execute on function public.attach_customer_to_completed_sale(uuid,uuid,uuid) to authenticated;
