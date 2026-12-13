create or replace function public.save_sale(
  p_business_id uuid,
  p_sale_id uuid,
  p_sale_number text,
  p_sale_date timestamptz,
  p_customer_contact_id uuid,
  p_notes text,
  p_items jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'Sale items must be provided as a JSON array.';
  end if;

  return private.save_sale(
    p_business_id,
    p_sale_id,
    p_sale_number,
    p_sale_date,
    p_customer_contact_id,
    p_notes,
    p_items
  );
end;
$function$;

revoke all on function public.save_sale(
  uuid, uuid, text, timestamptz, uuid, text, jsonb
) from public, anon;

grant execute on function public.save_sale(
  uuid, uuid, text, timestamptz, uuid, text, jsonb
) to authenticated;
