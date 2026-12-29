create or replace function private.save_sale_with_discount(
  p_business_id uuid,
  p_sale_id uuid,
  p_sale_number text,
  p_sale_date timestamptz,
  p_customer_contact_id uuid,
  p_notes text,
  p_items jsonb,
  p_sale_level_discount_minor bigint
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_sale_id uuid;
  v_discountable_minor numeric := 0;
  v_total_discount_minor numeric := 0;
  v_subtotal_minor numeric := 0;
  v_tax_minor numeric := 0;
  v_total_minor numeric := 0;
begin
  if p_sale_level_discount_minor is null or p_sale_level_discount_minor < 0 then
    raise exception 'Overall sale discount must be zero or greater.';
  end if;

  v_sale_id := private.save_sale(
    p_business_id,p_sale_id,p_sale_number,p_sale_date,
    p_customer_contact_id,p_notes,p_items
  );

  select coalesce(sum(greatest(si.line_subtotal_minor-si.line_discount_minor,0)),0)
    into v_discountable_minor
  from public.sale_items si
  where si.business_id=p_business_id and si.sale_id=v_sale_id;

  if p_sale_level_discount_minor::numeric > v_discountable_minor then
    raise exception 'Overall sale discount cannot exceed the remaining item subtotal after line discounts.';
  end if;

  if p_sale_level_discount_minor > 0 and v_discountable_minor <= 0 then
    raise exception 'An overall sale discount requires a positive discountable item subtotal.';
  end if;

  -- Allocate integer minor units proportionally using largest remainders.
  -- Update each allocation and its dependent line total in the same statement
  -- so the table's consistency constraint is never temporarily violated.
  with eligible as (
    select si.id,
      greatest(si.line_subtotal_minor-si.line_discount_minor,0)::numeric as base_minor
    from public.sale_items si
    where si.business_id=p_business_id and si.sale_id=v_sale_id
  ),
  raw_allocations as (
    select e.id,
      floor(p_sale_level_discount_minor::numeric*e.base_minor/v_discountable_minor)::bigint as floor_minor,
      mod(p_sale_level_discount_minor::numeric*e.base_minor,v_discountable_minor) as remainder_minor
    from eligible e
    where e.base_minor>0 and p_sale_level_discount_minor>0
  ),
  ranked as (
    select r.id,r.floor_minor,
      row_number() over(order by r.remainder_minor desc,r.id) as allocation_rank,
      p_sale_level_discount_minor::numeric-sum(r.floor_minor) over() as remaining_minor
    from raw_allocations r
  ),
  allocated as (
    select e.id,
      coalesce(
        r.floor_minor + case when r.allocation_rank<=r.remaining_minor then 1 else 0 end,
        0
      )::bigint as allocation_minor
    from eligible e
    left join ranked r on r.id=e.id
  )
  update public.sale_items si
  set sale_level_discount_allocation_minor=a.allocation_minor,
      line_total_minor=si.line_subtotal_minor-si.line_discount_minor-a.allocation_minor+si.line_tax_minor
  from allocated a
  where si.id=a.id;

  select
    coalesce(sum(si.line_subtotal_minor),0),
    coalesce(sum(si.line_discount_minor+si.sale_level_discount_allocation_minor),0),
    coalesce(sum(si.line_tax_minor),0),
    coalesce(sum(si.line_total_minor),0)
  into v_subtotal_minor,v_total_discount_minor,v_tax_minor,v_total_minor
  from public.sale_items si
  where si.business_id=p_business_id and si.sale_id=v_sale_id;

  if v_subtotal_minor>9223372036854775807
    or v_total_discount_minor>9223372036854775807
    or v_tax_minor>9223372036854775807
    or v_total_minor>9223372036854775807 then
    raise exception 'The sale total exceeds the supported amount.';
  end if;

  update public.sales
  set sale_level_discount_minor=p_sale_level_discount_minor,
      subtotal_minor=v_subtotal_minor::bigint,
      discount_minor=v_total_discount_minor::bigint,
      tax_minor=v_tax_minor::bigint,
      total_minor=v_total_minor::bigint,
      updated_at=pg_catalog.now()
  where id=v_sale_id and business_id=p_business_id;

  return v_sale_id;
end;
$function$;

notify pgrst,'reload schema';
