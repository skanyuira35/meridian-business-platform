-- MA5: append-only, tenant-scoped activity history for sensitive business operations.
create schema if not exists private;

create table public.business_activity_logs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete restrict,
  location_id uuid references public.business_locations(id) on delete set null,
  location_name text,
  actor_user_id uuid references auth.users(id) on delete set null,
  actor_name text,
  actor_role text,
  actor_type text not null default 'user' check (actor_type in ('user','system')),
  action text not null check (action in ('INSERT','UPDATE','DELETE')),
  entity_table text not null,
  entity_id text,
  changed_fields text[] not null default '{}'::text[],
  old_values jsonb,
  new_values jsonb,
  request_id text,
  created_at timestamptz not null default clock_timestamp()
);

create index business_activity_logs_business_created_idx on public.business_activity_logs(business_id, created_at desc);
create index business_activity_logs_business_entity_idx on public.business_activity_logs(business_id, entity_table, entity_id, created_at desc);
create index business_activity_logs_business_location_idx on public.business_activity_logs(business_id, location_id, created_at desc);

alter table public.business_activity_logs enable row level security;
revoke all on public.business_activity_logs from public, anon, authenticated;
grant select on public.business_activity_logs to authenticated;

create policy business_activity_logs_read_authorized_roles
  on public.business_activity_logs for select to authenticated
  using (private.has_business_role(business_id,array['owner','admin','manager','accountant']::text[]));

comment on table public.business_activity_logs is
  'Append-only audit history for sensitive business operations. Rows are written transactionally by private database triggers and are readable only by authorized business roles.';

create or replace function private.capture_business_activity()
returns trigger language plpgsql security definer set search_path to ''
as $function$
declare
  v_old jsonb := case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) else null end;
  v_new jsonb := case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) else null end;
  v_source jsonb;
  v_business_id uuid;
  v_location_id uuid;
  v_location_name text;
  v_actor_id uuid := (select auth.uid());
  v_actor_name text;
  v_actor_role text;
  v_entity_id text;
  v_old_safe jsonb;
  v_new_safe jsonb;
  v_changed_fields text[] := '{}'::text[];
begin
  v_source := coalesce(v_new, v_old);
  if tg_table_name = 'businesses' then
    v_business_id := nullif(v_source->>'id','')::uuid;
  else
    v_business_id := nullif(v_source->>'business_id','')::uuid;
  end if;
  if v_business_id is null then
    if tg_op = 'DELETE' then return old; else return new; end if;
  end if;

  v_location_id := coalesce(nullif(v_source->>'location_id','')::uuid, nullif(v_source->>'source_location_id','')::uuid);
  if tg_table_name = 'business_locations' then
    v_location_name := v_source->>'name';
  elsif v_location_id is not null then
    select l.name into v_location_name from public.business_locations l
    where l.id=v_location_id and l.business_id=v_business_id;
  end if;

  v_entity_id := coalesce(v_source->>'id', v_source->>'event_id', v_source->>'transfer_id');
  if v_actor_id is not null then
    select p.display_name into v_actor_name from public.profiles p where p.id=v_actor_id;
    select m.role into v_actor_role from public.business_memberships m
    where m.business_id=v_business_id and m.user_id=v_actor_id limit 1;
  end if;

  v_old_safe := case when v_old is null then null else
    v_old - array['token_hash','password','password_hash','secret','access_token','refresh_token']::text[] end;
  v_new_safe := case when v_new is null then null else
    v_new - array['token_hash','password','password_hash','secret','access_token','refresh_token']::text[] end;

  if tg_op='UPDATE' then
    if (v_old_safe-array['updated_at']::text[])=(v_new_safe-array['updated_at']::text[]) then return new; end if;
    select coalesce(array_agg(k order by k),'{}'::text[]) into v_changed_fields
    from (select jsonb_object_keys(coalesce(v_old_safe,'{}'::jsonb)||coalesce(v_new_safe,'{}'::jsonb)) as k) fields
    where (v_old_safe->k) is distinct from (v_new_safe->k) and k not in ('updated_at','created_at');
  elsif tg_op='INSERT' then
    select coalesce(array_agg(k order by k),'{}'::text[]) into v_changed_fields
    from jsonb_object_keys(coalesce(v_new_safe,'{}'::jsonb)) as fields(k)
    where k not in ('created_at','updated_at');
  else
    select coalesce(array_agg(k order by k),'{}'::text[]) into v_changed_fields
    from jsonb_object_keys(coalesce(v_old_safe,'{}'::jsonb)) as fields(k)
    where k not in ('created_at','updated_at');
  end if;

  insert into public.business_activity_logs(
    business_id,location_id,location_name,actor_user_id,actor_name,actor_role,actor_type,
    action,entity_table,entity_id,changed_fields,old_values,new_values,request_id
  ) values (
    v_business_id,v_location_id,v_location_name,v_actor_id,v_actor_name,v_actor_role,
    case when v_actor_id is null then 'system' else 'user' end,
    tg_op,tg_table_name,v_entity_id,v_changed_fields,v_old_safe,v_new_safe,
    nullif(current_setting('request.jwt.claim.request_id',true),'')
  );

  if tg_op='DELETE' then return old; else return new; end if;
end;
$function$;

revoke all on function private.capture_business_activity() from public,anon,authenticated;

create or replace function private.prevent_business_activity_mutation()
returns trigger language plpgsql set search_path to ''
as $function$
begin
  raise exception 'Business activity history is append-only and cannot be changed or deleted.';
end;
$function$;
revoke all on function private.prevent_business_activity_mutation() from public,anon,authenticated;

create trigger business_activity_logs_prevent_mutation
  before update or delete on public.business_activity_logs
  for each row execute function private.prevent_business_activity_mutation();

do $migration$
declare v_table text;
  v_tables text[] := array[
    'businesses','business_locations','business_memberships','business_invitations','business_ownership_history',
    'business_contacts','catalog_categories','catalog_items','inventory_stock','inventory_movements',
    'location_inventory_stock','location_inventory_movements','purchase_plans','purchase_plan_items',
    'purchase_orders','purchase_order_items','purchase_receipts','purchase_receipt_items',
    'sales','sale_items','sale_payments','business_expenses','cash_accounts','cash_transactions',
    'supplier_invoices','supplier_invoice_payments','stock_transfers','stock_transfer_items'
  ];
begin
  foreach v_table in array v_tables loop
    if to_regclass('public.'||v_table) is not null then
      execute format('drop trigger if exists %I on public.%I','ma5_audit_'||v_table,v_table);
      execute format('create trigger %I after insert or update or delete on public.%I for each row execute function private.capture_business_activity()','ma5_audit_'||v_table,v_table);
    end if;
  end loop;
end;
$migration$;
