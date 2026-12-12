
-- MERIDIAN
-- Stage 1.2: International business onboarding

begin;

-- Store the user's own business category when they select Other.
alter table public.businesses
add column custom_business_type text;

-- Replace the original five-argument RPC with a six-argument version.
drop function public.create_business(text, text, text, text, text);

create function public.create_business(
  p_name text,
  p_business_type text,
  p_country_code text,
  p_currency_code text,
  p_timezone text,
  p_custom_business_type text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_business_id uuid;
  v_name text;
  v_business_type text;
  v_country_code text;
  v_currency_code text;
  v_timezone text;
  v_custom_business_type text;
begin
  v_user_id := auth.uid();

  if v_user_id is null then
    raise exception 'Authentication is required.';
  end if;

  v_name := btrim(coalesce(p_name, ''));
  v_business_type := lower(btrim(coalesce(p_business_type, '')));
  v_country_code := upper(btrim(coalesce(p_country_code, '')));
  v_currency_code := upper(btrim(coalesce(p_currency_code, '')));
  v_timezone := btrim(coalesce(p_timezone, ''));
  v_custom_business_type := nullif(btrim(coalesce(p_custom_business_type, '')), '');

  if length(v_name) < 1 or length(v_name) > 160 then
    raise exception 'Business name must contain between 1 and 160 characters.';
  end if;

  if v_business_type not in (
    'retail', 'salon', 'restaurant', 'services', 'wholesale', 'other'
  ) then
    raise exception 'Unsupported business type.';
  end if;

  if v_business_type = 'other' and v_custom_business_type is null then
    raise exception 'Please specify your business type.';
  end if;

  if v_custom_business_type is not null
     and length(v_custom_business_type) > 100 then
    raise exception 'Custom business type must not exceed 100 characters.';
  end if;

  if v_business_type <> 'other' then
    v_custom_business_type := null;
  end if;

  if v_country_code !~ '^[A-Z]{2}$' then
    raise exception 'Country code must be a two-letter ISO code.';
  end if;

  if v_currency_code !~ '^[A-Z]{3}$' then
    raise exception 'Currency code must be a three-letter ISO code.';
  end if;

  if not exists (
    select 1
    from pg_catalog.pg_timezone_names
    where name = v_timezone
  ) then
    raise exception 'Invalid or unsupported IANA timezone.';
  end if;

  insert into public.profiles (id)
  values (v_user_id)
  on conflict (id) do nothing;

  insert into public.businesses (
    name,
    business_type,
    custom_business_type,
    country_code,
    currency_code,
    timezone,
    created_by
  )
  values (
    v_name,
    v_business_type,
    v_custom_business_type,
    v_country_code,
    v_currency_code,
    v_timezone,
    v_user_id
  )
  returning id into v_business_id;

  insert into public.business_memberships (
    business_id,
    user_id,
    role
  )
  values (
    v_business_id,
    v_user_id,
    'owner'
  );

  return v_business_id;
end;
$$;

revoke all on function public.create_business(
  text, text, text, text, text, text
) from public, anon, authenticated;

grant execute on function public.create_business(
  text, text, text, text, text, text
) to authenticated;

comment on column public.businesses.custom_business_type is
  'User-provided business category when business_type is other.';

commit;
