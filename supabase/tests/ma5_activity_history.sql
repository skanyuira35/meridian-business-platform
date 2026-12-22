-- MA5 database regression checks. Run with: supabase test db
begin;

do $test$
declare
  v_business_id uuid;
  v_log_id uuid;
  v_before timestamptz;
begin
  if to_regclass('public.business_activity_logs') is null then
    raise exception 'MA5 audit table is missing';
  end if;
  if not (select c.relrowsecurity from pg_class c where c.oid='public.business_activity_logs'::regclass) then
    raise exception 'MA5 audit table must have RLS enabled';
  end if;
  if has_table_privilege('authenticated','public.business_activity_logs','INSERT')
     or has_table_privilege('authenticated','public.business_activity_logs','UPDATE')
     or has_table_privilege('authenticated','public.business_activity_logs','DELETE') then
    raise exception 'Authenticated users must not write or mutate audit rows directly';
  end if;
  if has_function_privilege('authenticated','private.capture_business_activity()','EXECUTE') then
    raise exception 'Authenticated users must not execute the internal capture trigger function';
  end if;
  if exists(select 1 from pg_constraint where conrelid='public.business_activity_logs'::regclass and conname in ('business_activity_logs_location_id_fkey','business_activity_logs_actor_user_id_fkey')) then
    raise exception 'Audit history must retain snapshot references without cascading foreign-key updates';
  end if;
  if not exists(select 1 from pg_policy where polrelid='public.business_activity_logs'::regclass and polname='business_activity_logs_read_authorized_roles') then
    raise exception 'MA5 business-role read policy is missing';
  end if;
  if (select count(*) from pg_trigger where not tgisinternal and tgname like 'ma5_audit_%') < 20 then
    raise exception 'MA5 is not attached to the expected business-operation tables';
  end if;

  select id into v_business_id from public.businesses order by created_at limit 1;
  if v_business_id is not null then
    insert into public.business_activity_logs(business_id,action,entity_table,entity_id,actor_type)
    values(v_business_id,'INSERT','ma5_test','append-only-check','system')
    returning id,created_at into v_log_id,v_before;
    begin
      update public.business_activity_logs set entity_id='tampered' where id=v_log_id;
      raise exception 'MA5 append-only guard did not reject an update';
    exception when others then
      if sqlerrm not like 'Business activity history is append-only%' then raise; end if;
    end;
    if not exists(select 1 from public.business_activity_logs where id=v_log_id and entity_id='append-only-check' and created_at=v_before) then
      raise exception 'MA5 append-only guard did not preserve the original audit record';
    end if;
  end if;
end;
$test$;

rollback;
