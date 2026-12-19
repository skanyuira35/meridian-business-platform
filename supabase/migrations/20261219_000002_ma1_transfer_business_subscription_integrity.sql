-- MA1 follow-up: keep subscription capacity and billing ownership correct
-- when an existing business is transferred to another member.

begin;

create or replace function public.transfer_business_ownership(
  p_business_id uuid,
  p_new_owner_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_current_owner_id uuid := auth.uid();
  v_business_archived_at timestamptz;
  v_billing_account_id uuid;
  v_subscription_id uuid;
  v_plan_id text;
  v_max_businesses bigint;
  v_owned_business_count bigint;
begin
  if v_current_owner_id is null then
    raise exception 'Authentication is required.';
  end if;

  if p_new_owner_id is null
     or p_new_owner_id = v_current_owner_id then
    raise exception 'Choose another existing business member as the new owner.';
  end if;

  -- Acquire both user locks in a deterministic order to avoid deadlocks
  -- between simultaneous ownership transfers and business creation.
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      least(v_current_owner_id::text, p_new_owner_id::text),
      0
    )
  );
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      greatest(v_current_owner_id::text, p_new_owner_id::text),
      0
    )
  );

  select b.archived_at
  into v_business_archived_at
  from public.businesses b
  where b.id = p_business_id
  for update;

  if not found then
    raise exception 'Business not found.';
  end if;

  if v_business_archived_at is not null then
    raise exception 'Ownership of an archived business cannot be transferred.';
  end if;

  if not exists (
    select 1
    from public.business_memberships bm
    where bm.business_id = p_business_id
      and bm.user_id = v_current_owner_id
      and bm.role = 'owner'
  ) then
    raise exception 'Only the current owner can transfer ownership.';
  end if;

  if not exists (
    select 1
    from public.business_memberships bm
    where bm.business_id = p_business_id
      and bm.user_id = p_new_owner_id
  ) then
    raise exception 'The new owner must already be a member of this business.';
  end if;

  -- Initialize or retrieve the recipient's billing account. This is the
  -- first-owner bootstrap path for a recipient who has never owned a business.
  insert into public.billing_accounts (owner_user_id)
  values (p_new_owner_id)
  on conflict (owner_user_id) do nothing;

  select ba.id
  into v_billing_account_id
  from public.billing_accounts ba
  where ba.owner_user_id = p_new_owner_id
  for update;

  if not found or not exists (
    select 1
    from public.billing_accounts ba
    where ba.id = v_billing_account_id
      and ba.status = 'active'
  ) then
    raise exception 'The new owner billing account is unavailable or inactive.';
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
      raise exception 'Resolve the new owner billing account subscription status before transferring this business.';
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
      p_new_owner_id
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
      p_new_owner_id
    );
  end if;

  select pe.numeric_value
  into v_max_businesses
  from public.plan_entitlements pe
  where pe.plan_id = v_plan_id
    and pe.entitlement_key = 'businesses.max'
    and pe.value_type = 'number'
    and pe.enforcement_mode = 'hard';

  if not found or v_max_businesses is null or v_max_businesses < 1 then
    raise exception 'The new owner business capacity is not configured. Contact SKM support.';
  end if;

  -- Repair links for the recipient's existing businesses before counting.
  insert into public.billing_account_businesses (
    billing_account_id,
    business_id,
    linked_by
  )
  select v_billing_account_id, bm.business_id, p_new_owner_id
  from public.business_memberships bm
  where bm.user_id = p_new_owner_id
    and bm.role = 'owner'
    and bm.business_id <> p_business_id
  on conflict (business_id) do update
    set billing_account_id = excluded.billing_account_id,
        linked_by = excluded.linked_by;

  select count(*)
  into v_owned_business_count
  from public.business_memberships bm
  join public.businesses b on b.id = bm.business_id
  where bm.user_id = p_new_owner_id
    and bm.role = 'owner'
    and b.archived_at is null
    and bm.business_id <> p_business_id;

  if v_owned_business_count >= v_max_businesses then
    raise exception
      'The new owner % plan allows up to % active business(es). They must upgrade their plan before accepting ownership.',
      initcap(v_plan_id),
      v_max_businesses;
  end if;

  -- Demote the current owner first to satisfy the unique owner index.
  update public.business_memberships
  set role = 'admin'
  where business_id = p_business_id
    and user_id = v_current_owner_id
    and role = 'owner';

  update public.business_memberships
  set role = 'owner'
  where business_id = p_business_id
    and user_id = p_new_owner_id;

  -- A business belongs to one billing account: move its association to the
  -- new owner's account in the same transaction as the ownership change.
  insert into public.billing_account_businesses (
    billing_account_id,
    business_id,
    linked_by
  )
  values (
    v_billing_account_id,
    p_business_id,
    p_new_owner_id
  )
  on conflict (business_id) do update
    set billing_account_id = excluded.billing_account_id,
        linked_by = excluded.linked_by;

  insert into public.business_ownership_history (
    business_id,
    previous_owner_id,
    new_owner_id,
    transferred_by
  )
  values (
    p_business_id,
    v_current_owner_id,
    p_new_owner_id,
    v_current_owner_id
  );
end;
$$;

revoke all on function public.transfer_business_ownership(uuid, uuid)
from public, anon, authenticated;

grant execute on function public.transfer_business_ownership(uuid, uuid)
to authenticated;

comment on function public.transfer_business_ownership(uuid, uuid) is
  'Transfers business ownership only when the recipient has available subscription capacity; updates billing-account association atomically.';

commit;
