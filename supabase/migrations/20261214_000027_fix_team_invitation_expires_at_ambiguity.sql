-- Fix PL/pgSQL ambiguity between the RETURNS TABLE output
-- parameter expires_at and business_invitations.expires_at.
-- Qualify every reference to the table column in the expiry cleanup.
create or replace function private.create_business_invitation(
  p_business_id uuid,
  p_email text,
  p_role text
)
returns table(invitation_id uuid, invitation_token text, expires_at timestamptz)
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_email text := lower(btrim(coalesce(p_email,'')));
  v_token text;
  v_expires timestamptz := now() + interval '7 days';
  v_actor_role text;
  v_id uuid;
begin
  if v_actor is null then raise exception 'Authentication is required.'; end if;
  if v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then
    raise exception 'Enter a valid email address.';
  end if;
  if p_role not in ('admin','manager','accountant','staff') then
    raise exception 'Choose a valid team role.';
  end if;
  select bm.role into v_actor_role from public.business_memberships bm
  where bm.business_id=p_business_id and bm.user_id=v_actor;
  if coalesce(v_actor_role,'') not in ('owner','admin') then
    raise exception 'Only the business owner or an admin can invite team members.';
  end if;
  if v_actor_role='admin' and p_role='admin' then
    raise exception 'Only the business owner can invite another admin.';
  end if;
  if exists (
    select 1 from auth.users u join public.business_memberships bm on bm.user_id=u.id
    where bm.business_id=p_business_id and lower(u.email)=v_email
  ) then raise exception 'This person is already a member of the business.'; end if;
  update public.business_invitations as bi
  set status='expired',updated_at=now()
  where bi.business_id=p_business_id
    and bi.invited_email=v_email
    and bi.status='pending'
    and bi.expires_at<=now();
  if exists (
    select 1 from public.business_invitations bi where bi.business_id=p_business_id
      and bi.invited_email=v_email and bi.status='pending' and bi.expires_at>now()
  ) then raise exception 'A pending invitation already exists for this email.'; end if;
  v_token:=encode(extensions.gen_random_bytes(32),'hex');
  insert into public.business_invitations(business_id,invited_email,role,token_hash,invited_by,expires_at)
  values(p_business_id,v_email,p_role,encode(extensions.digest(v_token,'sha256'),'hex'),v_actor,v_expires)
  returning id into v_id;
  return query select v_id,v_token,v_expires;
end;
$function$;
