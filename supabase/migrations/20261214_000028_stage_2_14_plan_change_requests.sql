-- Stage 2.14: complete plan limits and add controlled plan-change requests.
begin;

insert into public.plan_entitlements
(plan_id,entitlement_key,value_type,numeric_value,boolean_value,text_value,enforcement_mode)
values
('pro','transactions.monthly_per_business','text',null,null,'unlimited','informational'),
('pro','customers.per_business','text',null,null,'unlimited','informational'),
('pro','suppliers.per_business','text',null,null,'unlimited','informational'),
('business','transactions.monthly_per_business','text',null,null,'unlimited','informational'),
('business','customers.per_business','text',null,null,'unlimited','informational'),
('business','suppliers.per_business','text',null,null,'unlimited','informational'),
('enterprise','transactions.monthly_per_business','text',null,null,'custom','informational'),
('enterprise','customers.per_business','text',null,null,'custom','informational'),
('enterprise','suppliers.per_business','text',null,null,'custom','informational')
on conflict (plan_id,entitlement_key) do update set
  value_type=excluded.value_type,numeric_value=excluded.numeric_value,
  boolean_value=excluded.boolean_value,text_value=excluded.text_value,
  enforcement_mode=excluded.enforcement_mode,updated_at=now();

create table public.subscription_change_requests (
  id uuid primary key default gen_random_uuid(),
  billing_account_id uuid not null references public.billing_accounts(id) on delete cascade,
  current_subscription_id uuid not null references public.subscriptions(id) on delete restrict,
  requested_plan_id text not null references public.subscription_plans(id) on delete restrict,
  status text not null default 'pending_approval'
    check (status in ('pending_approval','approved','rejected','canceled')),
  requested_by uuid not null references auth.users(id) on delete restrict,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index subscription_change_requests_one_pending
  on public.subscription_change_requests (billing_account_id)
  where status='pending_approval';

create index subscription_change_requests_history_idx
  on public.subscription_change_requests (billing_account_id,created_at desc);

alter table public.subscription_change_requests enable row level security;
create policy subscription_change_requests_owner_read
on public.subscription_change_requests
for select to authenticated
using (private.is_billing_account_owner(billing_account_id));

revoke all on table public.subscription_change_requests from public,anon,authenticated;
grant select on public.subscription_change_requests to authenticated;

create or replace function private.request_subscription_plan_change(
  p_billing_account_id uuid,
  p_requested_plan_id text
)
returns uuid
language plpgsql security definer set search_path=''
as $$
declare
  v_user uuid := auth.uid();
  v_subscription public.subscriptions%rowtype;
  v_plan public.subscription_plans%rowtype;
  v_request_id uuid;
begin
  if v_user is null then raise exception 'Sign in to request a plan change.'; end if;
  if not private.is_billing_account_owner(p_billing_account_id) then
    raise exception 'Only the billing account owner can request a plan change.';
  end if;

  select s.* into v_subscription
  from public.subscriptions s
  where s.billing_account_id=p_billing_account_id and s.status in ('trialing','active')
  order by s.created_at desc limit 1;
  if not found then raise exception 'There is no active subscription to change.'; end if;

  select sp.* into v_plan
  from public.subscription_plans sp
  where sp.id=p_requested_plan_id and sp.is_active=true;
  if not found then raise exception 'The selected plan is not available.'; end if;
  if v_subscription.plan_id=p_requested_plan_id then
    raise exception 'Your billing account is already on this plan.';
  end if;

  insert into public.subscription_change_requests
    (billing_account_id,current_subscription_id,requested_plan_id,status,requested_by)
  values
    (p_billing_account_id,v_subscription.id,p_requested_plan_id,'pending_approval',v_user)
  returning id into v_request_id;

  insert into public.subscription_events
    (billing_account_id,subscription_id,event_type,description,metadata,actor_user_id)
  values
    (p_billing_account_id,v_subscription.id,'plan_change_requested',
     'A subscription plan change was submitted for approval.',
     jsonb_build_object('requested_plan_id',p_requested_plan_id,'request_id',v_request_id),v_user);

  return v_request_id;
exception when unique_violation then
  raise exception 'A plan change request is already awaiting approval.';
end;
$$;

revoke all on function private.request_subscription_plan_change(uuid,text) from public,anon,authenticated;
grant execute on function private.request_subscription_plan_change(uuid,text) to authenticated;

create or replace function public.request_subscription_plan_change(
  p_billing_account_id uuid,p_requested_plan_id text
)
returns uuid language sql security invoker set search_path=''
as $$ select private.request_subscription_plan_change(p_billing_account_id,p_requested_plan_id); $$;

revoke all on function public.request_subscription_plan_change(uuid,text) from public,anon,authenticated;
grant execute on function public.request_subscription_plan_change(uuid,text) to authenticated;

commit;
