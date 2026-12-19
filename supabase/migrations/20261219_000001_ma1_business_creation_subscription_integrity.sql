-- MA1: Atomic business creation and subscription integrity.
-- Business creation, owner membership, billing-account association and the
-- initial/current subscription are kept in one database transaction.

begin;

create or replace function private.ensure_billing_account()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_account_id uuid;
  v_subscription_id uuid;
begin
  if v_user is null then
    raise exception 'Sign in to manage subscriptions.';
  end if;

  if not exists (
    select 1
    from public.business_memberships bm
    where bm.user_id = v_user
      and bm.role = 'owner'
  ) then
    raise exception 'Only a business owner can manage the billing account.';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_user::text, 0)
  );

  insert into public.billing_accounts(owner_user_id)
  values (v_user)
  on conflict (owner_user_id) do nothing;

  select ba.id
  into v_account_id
  from public.billing_accounts ba
  where ba.owner_user_id = v_user
  for update;

  if not found then
    raise exception 'Could not initialize the billing account.';
  end if;

  if not exists (
    select 1
    from public.billing_accounts ba
    where ba.id = v_account_id
      and ba.status = 'active'
  ) then
    raise exception 'This billing account is not active.';
  end if;

  -- Ownership may have changed since a business was first linked. The
  -- current owner is authoritative, so move only businesses they now own.
  insert into public.billing_account_businesses (
    billing_account_id,
    business_id,
    linked_by
  )
  select v_account_id, bm.business_id, v_user
  from public.business_memberships bm
  where bm.user_id = v_user
    and bm.role = 'owner'
  on conflict (business_id) do update
    set billing_account_id = excluded.billing_account_id,
        linked_by = excluded.linked_by;

  select s.id
  into v_subscription_id
  from public.subscriptions s
  where s.billing_account_id = v_account_id
    and s.status in ('trialing', 'active')
  order by s.created_at desc
  limit 1;

  if v_subscription_id is null then
    if exists (
      select 1
      from public.subscriptions s
      where s.billing_account_id = v_account_id
        and s.status in ('past_due', 'suspended')
    ) then
      raise exception 'Resolve the billing account subscription status before continuing.';
    end if;

    insert into public.subscriptions (
      billing_account_id,
      plan_id,
      status,
      is_simulated,
      created_by
    )
    values (
      v_account_id,
      'starter',
      'active',
      true,
      v_user
    )
    returning id into v_subscription_id;

    insert into public.subscription_events (
      billing_account_id,
      subscription_id,
      event_type,
      description,
      metadata,
      actor_user_id
    )
    values (
      v_account_id,
      v_subscription_id,
      'subscription_initialized',
      'Starter subscription initialized in simulated mode.',
      jsonb_build_object('plan_id', 'starter', 'simulated', true),
      v_user
    );
  end if;

  return v_account_id;
end;
$$;

create or replace function public.create_business(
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
  v_user_id uuid := auth.uid();
  v_business_id uuid;
  v_billing_account_id uuid;
  v_subscription_id uuid;
  v_plan_id text;
  v_max_businesses bigint;
  v_business_count bigint;
  v_name text;
  v_business_type text;
  v_country_code text;
  v_currency_code text;
  v_timezone text;
  v_custom_business_type text;
begin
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

  -- Serialize all business-creation attempts for this owner, including the
  -- first-business case where no billing-account row exists yet.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_user_id::text, 0)
  );

  insert into public.profiles (id)
  values (v_user_id)
  on conflict (id) do nothing;

  -- A first-time owner has no membership yet, so initialize their billing
  -- account directly here rather than calling ensure_billing_account().
  insert into public.billing_accounts (owner_user_id)
  values (v_user_id)
  on conflict (owner_user_id) do nothing;

  select ba.id
  into v_billing_account_id
  from public.billing_accounts ba
  where ba.owner_user_id = v_user_id
  for update;

  if not found then
    raise exception 'Could not initialize the billing account.';
  end if;

  if not exists (
    select 1
    from public.billing_accounts ba
    where ba.id = v_billing_account_id
      and ba.status = 'active'
  ) then
    raise exception 'This billing account is not active.';
  end if;

  select s.id, s.plan_id
  into v_subscription_id, v_plan_id
  from public.subscriptions s
  where s.billing_account_id = v_billing_account_id
    and s.status in ('trialing', 'active')
  order by s.created_at desc
  limit 1;

  if v_subscription_id is null then
    if exists (
      select 1
      from public.subscriptions s
      where s.billing_account_id = v_billing_account_id
        and s.status in ('past_due', 'suspended')
    ) then
      raise exception 'Resolve the billing account subscription status before creating another business.';
    end if;

    insert into public.subscriptions (
      billing_account_id,
      plan_id,
      status,
      is_simulated,
      created_by
    )
    values (
      v_billing_account_id,
      'starter',
      'active',
      true,
      v_user_id
    )
    returning id, plan_id into v_subscription_id, v_plan_id;

    insert into public.subscription_events (
      billing_account_id,
      subscription_id,
      event_type,
      description,
      metadata,
      actor_user_id
    )
    values (
      v_billing_account_id,
      v_subscription_id,
      'subscription_initialized',
      'Starter subscription initialized in simulated mode.',
      jsonb_build_object('plan_id', 'starter', 'simulated', true),
      v_user_id
    );
  end if;

  -- Capacity is resolved from the current subscription's hard entitlement.
  -- Missing, informational, or custom/unconfigured limits fail closed.
  select pe.numeric_value
  into v_max_businesses
  from public.plan_entitlements pe
  where pe.plan_id = v_plan_id
    and pe.entitlement_key = 'businesses.max'
    and pe.value_type = 'number'
    and pe.enforcement_mode = 'hard';

  if not found or v_max_businesses is null or v_max_businesses < 1 then
    raise exception 'The business capacity for the current subscription is not configured. Contact SKM support.';
  end if;

  -- Reconcile business links for businesses this user currently owns. This
  -- also repairs links after an ownership transfer without changing records
  -- for businesses the user no longer owns.
  insert into public.billing_account_businesses (
    billing_account_id,
    business_id,
    linked_by
  )
  select v_billing_account_id, bm.business_id, v_user_id
  from public.business_memberships bm
  where bm.user_id = v_user_id
    and bm.role = 'owner'
  on conflict (business_id) do update
    set billing_account_id = excluded.billing_account_id,
        linked_by = excluded.linked_by;

  select count(*)
  into v_business_count
  from public.business_memberships bm
  join public.businesses b on b.id = bm.business_id
  where bm.user_id = v_user_id
    and bm.role = 'owner'
    and b.archived_at is null;

  if v_business_count >= v_max_businesses then
    raise exception
      'Your % plan allows up to % active business(es). Upgrade your plan to create another business.',
      initcap(v_plan_id),
      v_max_businesses;
  end if;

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

  insert into public.billing_account_businesses (
    billing_account_id,
    business_id,
    linked_by
  )
  values (
    v_billing_account_id,
    v_business_id,
    v_user_id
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

comment on function public.create_business(
  text, text, text, text, text, text
) is
  'Atomically creates a business, owner membership, billing-account link and initial subscription; enforces the active plan business limit.';

commit;
