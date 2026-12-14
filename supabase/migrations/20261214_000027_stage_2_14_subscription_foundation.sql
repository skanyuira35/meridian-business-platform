-- Stage 2.14: subscription, plan entitlement and add-on foundation.
begin;

create table public.subscription_plans (
  id text primary key check (id in ('starter','pro','business','enterprise')),
  name text not null,
  description text not null,
  sort_order integer not null unique,
  is_custom boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.plan_entitlements (
  plan_id text not null references public.subscription_plans(id) on delete cascade,
  entitlement_key text not null,
  value_type text not null check (value_type in ('number','boolean','text')),
  numeric_value bigint,
  boolean_value boolean,
  text_value text,
  enforcement_mode text not null default 'informational'
    check (enforcement_mode in ('hard','soft','informational')),
  updated_at timestamptz not null default now(),
  primary key (plan_id, entitlement_key),
  check (
    (value_type = 'number' and numeric_value is not null and boolean_value is null and text_value is null)
    or (value_type = 'boolean' and numeric_value is null and boolean_value is not null and text_value is null)
    or (value_type = 'text' and numeric_value is null and boolean_value is null and text_value is not null)
  )
);

create table public.billing_accounts (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null unique references auth.users(id) on delete restrict,
  display_name text,
  status text not null default 'active' check (status in ('active','suspended','closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.billing_account_businesses (
  id uuid primary key default gen_random_uuid(),
  billing_account_id uuid not null references public.billing_accounts(id) on delete cascade,
  business_id uuid not null unique references public.businesses(id) on delete restrict,
  linked_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (billing_account_id, business_id)
);

create table public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  billing_account_id uuid not null references public.billing_accounts(id) on delete restrict,
  plan_id text not null references public.subscription_plans(id) on delete restrict,
  status text not null default 'active'
    check (status in ('pending','trialing','active','past_due','suspended','canceled','expired')),
  billing_interval text check (billing_interval is null or billing_interval in ('monthly','quarterly','annually')),
  starts_at timestamptz not null default now(),
  current_period_start timestamptz,
  current_period_end timestamptz,
  trial_ends_at timestamptz,
  canceled_at timestamptz,
  ends_at timestamptz,
  is_simulated boolean not null default true,
  payment_provider text,
  provider_subscription_id text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (current_period_end is null or current_period_start is null or current_period_end > current_period_start)
);

create unique index subscriptions_one_current_per_billing_account
  on public.subscriptions (billing_account_id)
  where status in ('trialing','active','past_due','suspended');

create index subscriptions_account_history_idx
  on public.subscriptions (billing_account_id, created_at desc);

create table public.addon_catalog (
  id text primary key,
  name text not null,
  description text not null,
  category text not null,
  minimum_plan_id text not null references public.subscription_plans(id) on delete restrict,
  is_active boolean not null default true,
  price_minor bigint check (price_minor is null or price_minor >= 0),
  currency_code text check (currency_code is null or currency_code ~ '^[A-Z]{3}$'),
  billing_interval text check (billing_interval is null or billing_interval in ('monthly','quarterly','annually')),
  configuration jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table public.subscription_addons (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null references public.subscriptions(id) on delete restrict,
  addon_id text not null references public.addon_catalog(id) on delete restrict,
  quantity integer not null default 1 check (quantity between 1 and 10000),
  status text not null default 'pending_approval'
    check (status in ('pending_approval','active','rejected','suspended','canceled')),
  requested_by uuid not null references auth.users(id) on delete restrict,
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  starts_at timestamptz,
  ends_at timestamptz,
  configuration jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index subscription_addons_one_open_request
  on public.subscription_addons (subscription_id, addon_id)
  where status in ('pending_approval','active');

create index subscription_addons_subscription_idx
  on public.subscription_addons (subscription_id, status);

create table public.subscription_usage (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null references public.subscriptions(id) on delete cascade,
  billing_account_id uuid not null references public.billing_accounts(id) on delete cascade,
  business_id uuid not null references public.businesses(id) on delete restrict,
  entitlement_key text not null,
  quantity bigint not null default 1 check (quantity > 0),
  period_start date not null,
  period_end date not null,
  source_table text,
  source_record_id uuid,
  idempotency_key text not null unique,
  recorded_at timestamptz not null default now(),
  check (period_end > period_start)
);

create index subscription_usage_period_idx
  on public.subscription_usage (subscription_id, entitlement_key, period_start, period_end);

create table public.subscription_events (
  id uuid primary key default gen_random_uuid(),
  billing_account_id uuid not null references public.billing_accounts(id) on delete cascade,
  subscription_id uuid references public.subscriptions(id) on delete set null,
  event_type text not null,
  description text not null,
  metadata jsonb not null default '{}'::jsonb,
  actor_user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index subscription_events_account_history_idx
  on public.subscription_events (billing_account_id, created_at desc);

insert into public.subscription_plans (id,name,description,sort_order,is_custom) values
('starter','Starter','Essential tools for a single growing business.',1,false),
('pro','Pro','More capacity and deeper business insight.',2,false),
('business','Business','Multi-location operations and advanced controls.',3,false),
('enterprise','Enterprise','A configurable package for larger organisations.',4,true)
on conflict (id) do update set
  name=excluded.name, description=excluded.description, sort_order=excluded.sort_order,
  is_custom=excluded.is_custom, is_active=true;

insert into public.plan_entitlements
(plan_id,entitlement_key,value_type,numeric_value,boolean_value,text_value,enforcement_mode)
values
-- Starter
('starter','businesses.max','number',1,null,null,'hard'),
('starter','team.seats_per_business','number',1,null,null,'hard'),
('starter','locations.per_business','number',1,null,null,'hard'),
('starter','transactions.monthly_per_business','number',100,null,null,'soft'),
('starter','catalogue.active_items_per_business','number',100,null,null,'hard'),
('starter','customers.per_business','number',100,null,null,'hard'),
('starter','suppliers.per_business','number',20,null,null,'hard'),
('starter','dashboard.level','text',null,null,'basic','informational'),
('starter','inventory.level','text',null,null,'basic','informational'),
('starter','contacts.level','text',null,null,'limited','informational'),
('starter','reports.level','text',null,null,'basic','informational'),
('starter','profit_analysis.level','text',null,null,'basic','informational'),
('starter','permissions.level','text',null,null,'basic','informational'),
('starter','multi_location.enabled','boolean',null,false,null,'informational'),
('starter','stock_transfers.enabled','boolean',null,false,null,'informational'),
('starter','audit.level','text',null,null,'basic','informational'),
('starter','automation.level','text',null,null,'none','informational'),
('starter','api.level','text',null,null,'none','informational'),
('starter','exports.level','text',null,null,'basic','informational'),
-- Pro
('pro','businesses.max','number',1,null,null,'hard'),
('pro','team.seats_per_business','number',5,null,null,'hard'),
('pro','locations.per_business','number',1,null,null,'hard'),
('pro','catalogue.active_items_per_business','number',2000,null,null,'hard'),
('pro','dashboard.level','text',null,null,'advanced','informational'),
('pro','inventory.level','text',null,null,'advanced','informational'),
('pro','contacts.level','text',null,null,'full','informational'),
('pro','reports.level','text',null,null,'detailed','informational'),
('pro','profit_analysis.level','text',null,null,'advanced','informational'),
('pro','permissions.level','text',null,null,'standard','informational'),
('pro','multi_location.enabled','boolean',null,false,null,'informational'),
('pro','stock_transfers.enabled','boolean',null,false,null,'informational'),
('pro','audit.level','text',null,null,'standard','informational'),
('pro','automation.level','text',null,null,'basic','informational'),
('pro','api.level','text',null,null,'none','informational'),
('pro','exports.level','text',null,null,'full','informational'),
-- Business
('business','businesses.max','number',3,null,null,'hard'),
('business','team.seats_per_business','number',20,null,null,'hard'),
('business','locations.per_business','number',5,null,null,'hard'),
('business','catalogue.active_items_per_business','number',10000,null,null,'hard'),
('business','dashboard.level','text',null,null,'advanced','informational'),
('business','inventory.level','text',null,null,'advanced','informational'),
('business','contacts.level','text',null,null,'full','informational'),
('business','reports.level','text',null,null,'advanced','informational'),
('business','profit_analysis.level','text',null,null,'advanced','informational'),
('business','permissions.level','text',null,null,'advanced','informational'),
('business','multi_location.enabled','boolean',null,true,null,'informational'),
('business','stock_transfers.enabled','boolean',null,true,null,'informational'),
('business','audit.level','text',null,null,'advanced','informational'),
('business','automation.level','text',null,null,'advanced','informational'),
('business','api.level','text',null,null,'limited','informational'),
('business','exports.level','text',null,null,'full','informational'),
-- Enterprise uses configurable/custom entitlements. Null limits mean no fixed numeric cap.
('enterprise','businesses.max','text',null,null,'custom','informational'),
('enterprise','team.seats_per_business','text',null,null,'custom','informational'),
('enterprise','locations.per_business','text',null,null,'custom','informational'),
('enterprise','catalogue.active_items_per_business','text',null,null,'custom','informational'),
('enterprise','dashboard.level','text',null,null,'custom','informational'),
('enterprise','inventory.level','text',null,null,'advanced','informational'),
('enterprise','contacts.level','text',null,null,'full','informational'),
('enterprise','reports.level','text',null,null,'custom','informational'),
('enterprise','profit_analysis.level','text',null,null,'advanced','informational'),
('enterprise','permissions.level','text',null,null,'custom','informational'),
('enterprise','multi_location.enabled','boolean',null,true,null,'informational'),
('enterprise','stock_transfers.enabled','boolean',null,true,null,'informational'),
('enterprise','audit.level','text',null,null,'advanced','informational'),
('enterprise','automation.level','text',null,null,'custom','informational'),
('enterprise','api.level','text',null,null,'advanced','informational'),
('enterprise','exports.level','text',null,null,'full','informational')
on conflict (plan_id,entitlement_key) do update set
  value_type=excluded.value_type, numeric_value=excluded.numeric_value,
  boolean_value=excluded.boolean_value, text_value=excluded.text_value,
  enforcement_mode=excluded.enforcement_mode, updated_at=now();

insert into public.addon_catalog
(id,name,description,category,minimum_plan_id,configuration)
values
('extra_staff_seats','Extra staff seats','Increase the number of team members allowed in each covered business.','capacity','pro','{"unit":"seat"}'),
('extra_locations','Additional locations','Increase the number of operating locations available to a covered business.','capacity','business','{"unit":"location"}'),
('advanced_analytics','Advanced analytics','Unlock deeper analytics and business performance insights.','analytics','pro','{}'),
('automation_expansion','Automation expansion','Add more workflow automation capacity and rules.','automation','pro','{}'),
('integration_pack','Integration pack','Enable supported third-party and external system integrations.','integrations','business','{}'),
('additional_storage','Additional storage','Increase file and document storage capacity.','storage','starter','{"unit":"GB"}'),
('premium_support','Premium support','Access priority support and faster assistance.','support','pro','{}')
on conflict (id) do update set
  name=excluded.name, description=excluded.description, category=excluded.category,
  minimum_plan_id=excluded.minimum_plan_id, configuration=excluded.configuration, is_active=true;

create or replace function private.is_billing_account_owner(p_billing_account_id uuid)
returns boolean
language sql stable security definer set search_path=''
as $$
  select exists (
    select 1 from public.billing_accounts ba
    where ba.id=p_billing_account_id and ba.owner_user_id=(select auth.uid())
  );
$$;

create or replace function private.ensure_billing_account()
returns uuid
language plpgsql security definer set search_path=''
as $$
declare
  v_user uuid := auth.uid();
  v_account_id uuid;
  v_subscription_id uuid;
begin
  if v_user is null then raise exception 'Sign in to manage subscriptions.'; end if;
  if not exists (
    select 1 from public.business_memberships bm
    where bm.user_id=v_user and bm.role='owner'
  ) then raise exception 'Only a business owner can manage the billing account.'; end if;

  insert into public.billing_accounts(owner_user_id)
  values(v_user)
  on conflict (owner_user_id) do nothing;

  select ba.id into v_account_id
  from public.billing_accounts ba where ba.owner_user_id=v_user;

  insert into public.billing_account_businesses(billing_account_id,business_id,linked_by)
  select v_account_id,bm.business_id,v_user
  from public.business_memberships bm
  where bm.user_id=v_user and bm.role='owner'
  on conflict (business_id) do nothing;

  insert into public.subscriptions(billing_account_id,plan_id,status,is_simulated,created_by)
  select v_account_id,'starter','active',true,v_user
  where not exists (
    select 1 from public.subscriptions s
    where s.billing_account_id=v_account_id
      and s.status in ('trialing','active','past_due','suspended')
  )
  returning id into v_subscription_id;

  if v_subscription_id is not null then
    insert into public.subscription_events
      (billing_account_id,subscription_id,event_type,description,metadata,actor_user_id)
    values
      (v_account_id,v_subscription_id,'subscription_initialized',
       'Starter subscription initialized in simulated mode.',
       jsonb_build_object('plan_id','starter','simulated',true),v_user);
  end if;

  return v_account_id;
end;
$$;

create or replace function private.request_subscription_addon(
  p_billing_account_id uuid,
  p_addon_id text,
  p_quantity integer default 1
)
returns uuid
language plpgsql security definer set search_path=''
as $$
declare
  v_user uuid := auth.uid();
  v_subscription public.subscriptions%rowtype;
  v_addon public.addon_catalog%rowtype;
  v_current_rank integer;
  v_minimum_rank integer;
  v_request_id uuid;
begin
  if v_user is null then raise exception 'Sign in to request an add-on.'; end if;
  if not private.is_billing_account_owner(p_billing_account_id) then
    raise exception 'Only the billing account owner can request add-ons.';
  end if;
  if p_quantity is null or p_quantity < 1 or p_quantity > 10000 then
    raise exception 'Enter a valid add-on quantity.';
  end if;

  select s.* into v_subscription
  from public.subscriptions s
  where s.billing_account_id=p_billing_account_id
    and s.status in ('trialing','active')
  order by s.created_at desc limit 1;
  if not found then raise exception 'There is no active subscription for this billing account.'; end if;

  select ac.* into v_addon from public.addon_catalog ac
  where ac.id=p_addon_id and ac.is_active=true;
  if not found then raise exception 'This add-on is not available.'; end if;

  select sp.sort_order into v_current_rank
  from public.subscription_plans sp where sp.id=v_subscription.plan_id;
  select sp.sort_order into v_minimum_rank
  from public.subscription_plans sp where sp.id=v_addon.minimum_plan_id;
  if v_current_rank < v_minimum_rank then
    raise exception 'This add-on requires the % plan or higher.', initcap(v_addon.minimum_plan_id);
  end if;

  insert into public.subscription_addons
    (subscription_id,addon_id,quantity,status,requested_by)
  values
    (v_subscription.id,p_addon_id,p_quantity,'pending_approval',v_user)
  returning id into v_request_id;

  insert into public.subscription_events
    (billing_account_id,subscription_id,event_type,description,metadata,actor_user_id)
  values
    (p_billing_account_id,v_subscription.id,'addon_requested',
     'An add-on was submitted for approval.',
     jsonb_build_object('addon_id',p_addon_id,'quantity',p_quantity,'request_id',v_request_id),v_user);

  return v_request_id;
exception
  when unique_violation then
    raise exception 'An active or pending request already exists for this add-on.';
end;
$$;

-- Backfill a billing account per existing business owner, then group their owned businesses.
insert into public.billing_accounts(owner_user_id)
select distinct bm.user_id
from public.business_memberships bm
where bm.role='owner'
on conflict (owner_user_id) do nothing;

insert into public.billing_account_businesses(billing_account_id,business_id,linked_by)
select ba.id,b.id,bm.user_id
from public.businesses b
join public.business_memberships bm on bm.business_id=b.id and bm.role='owner'
join public.billing_accounts ba on ba.owner_user_id=bm.user_id
on conflict (business_id) do nothing;

insert into public.subscriptions(billing_account_id,plan_id,status,is_simulated,created_by)
select ba.id,'starter','active',true,ba.owner_user_id
from public.billing_accounts ba
where not exists (
  select 1 from public.subscriptions s
  where s.billing_account_id=ba.id
    and s.status in ('trialing','active','past_due','suspended')
);

-- Catalogues are readable to signed-in users; billing records are owner-only and read-only from the client.
alter table public.subscription_plans enable row level security;
alter table public.plan_entitlements enable row level security;
alter table public.billing_accounts enable row level security;
alter table public.billing_account_businesses enable row level security;
alter table public.subscriptions enable row level security;
alter table public.addon_catalog enable row level security;
alter table public.subscription_addons enable row level security;
alter table public.subscription_usage enable row level security;
alter table public.subscription_events enable row level security;

create policy subscription_plans_read_authenticated on public.subscription_plans
for select to authenticated using (is_active=true);
create policy plan_entitlements_read_authenticated on public.plan_entitlements
for select to authenticated using (
  exists (select 1 from public.subscription_plans sp where sp.id=plan_id and sp.is_active=true)
);
create policy addon_catalog_read_authenticated on public.addon_catalog
for select to authenticated using (is_active=true);

create policy billing_accounts_owner_read on public.billing_accounts
for select to authenticated using (private.is_billing_account_owner(id));
create policy billing_account_businesses_owner_read on public.billing_account_businesses
for select to authenticated using (private.is_billing_account_owner(billing_account_id));
create policy subscriptions_owner_read on public.subscriptions
for select to authenticated using (private.is_billing_account_owner(billing_account_id));
create policy subscription_addons_owner_read on public.subscription_addons
for select to authenticated using (
  exists (select 1 from public.subscriptions s
    where s.id=subscription_id and private.is_billing_account_owner(s.billing_account_id))
);
create policy subscription_usage_owner_read on public.subscription_usage
for select to authenticated using (private.is_billing_account_owner(billing_account_id));
create policy subscription_events_owner_read on public.subscription_events
for select to authenticated using (private.is_billing_account_owner(billing_account_id));

revoke all on table
  public.subscription_plans, public.plan_entitlements, public.billing_accounts,
  public.billing_account_businesses, public.subscriptions, public.addon_catalog,
  public.subscription_addons, public.subscription_usage, public.subscription_events
from public, anon, authenticated;

grant select on public.subscription_plans, public.plan_entitlements, public.addon_catalog,
  public.billing_accounts, public.billing_account_businesses, public.subscriptions,
  public.subscription_addons, public.subscription_usage, public.subscription_events
to authenticated;

revoke all on function private.is_billing_account_owner(uuid) from public,anon,authenticated;
revoke all on function private.ensure_billing_account() from public,anon,authenticated;
revoke all on function private.request_subscription_addon(uuid,text,integer) from public,anon,authenticated;
grant execute on function private.is_billing_account_owner(uuid) to authenticated;
grant execute on function private.ensure_billing_account() to authenticated;
grant execute on function private.request_subscription_addon(uuid,text,integer) to authenticated;

create or replace function public.ensure_billing_account()
returns uuid language sql security invoker set search_path=''
as $$ select private.ensure_billing_account(); $$;

create or replace function public.request_subscription_addon(
  p_billing_account_id uuid,p_addon_id text,p_quantity integer default 1
)
returns uuid language sql security invoker set search_path=''
as $$ select private.request_subscription_addon(p_billing_account_id,p_addon_id,p_quantity); $$;

revoke all on function public.ensure_billing_account() from public,anon,authenticated;
revoke all on function public.request_subscription_addon(uuid,text,integer) from public,anon,authenticated;
grant execute on function public.ensure_billing_account() to authenticated;
grant execute on function public.request_subscription_addon(uuid,text,integer) to authenticated;

commit;
