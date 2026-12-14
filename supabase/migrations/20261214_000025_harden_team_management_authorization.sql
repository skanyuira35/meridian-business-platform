-- Stage 2.13: Harden team management authorization against non-members.
begin;
CREATE OR REPLACE FUNCTION private.create_business_invitation(p_business_id uuid, p_email text, p_role text)
 RETURNS TABLE(invitation_id uuid, invitation_token text, expires_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := auth.uid();
  v_email text := lower(btrim(coalesce(p_email,'')));
  v_token text;
  v_expires timestamptz := now() + interval '7 days';
  v_actor_role text;
  v_id uuid;
begin
  if v_actor is null then raise exception 'Authentication is required.'; end if;
  if v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then raise exception 'Enter a valid email address.'; end if;
  if p_role not in ('admin','manager','accountant','staff') then raise exception 'Choose a valid team role.'; end if;
  select bm.role into v_actor_role from public.business_memberships bm
  where bm.business_id=p_business_id and bm.user_id=v_actor;
  if coalesce(v_actor_role,'') not in ('owner','admin') then raise exception 'Only the business owner or an admin can invite team members.'; end if;
  if v_actor_role='admin' and p_role='admin' then raise exception 'Only the business owner can invite another admin.'; end if;
  if exists (select 1 from auth.users u join public.business_memberships bm on bm.user_id=u.id
    where bm.business_id=p_business_id and lower(u.email)=v_email) then
    raise exception 'This person is already a member of the business.';
  end if;
  update public.business_invitations set status='expired',updated_at=now()
  where business_id=p_business_id and invited_email=v_email and status='pending' and expires_at<=now();
  if exists (select 1 from public.business_invitations bi where bi.business_id=p_business_id
    and bi.invited_email=v_email and bi.status='pending' and bi.expires_at>now()) then
    raise exception 'A pending invitation already exists for this email.';
  end if;
  v_token:=encode(extensions.gen_random_bytes(32),'hex');
  insert into public.business_invitations(business_id,invited_email,role,token_hash,invited_by,expires_at)
  values(p_business_id,v_email,p_role,encode(extensions.digest(v_token,'sha256'),'hex'),v_actor,v_expires)
  returning id into v_id;
  return query select v_id,v_token,v_expires;
end;
$function$;


CREATE OR REPLACE FUNCTION private.revoke_business_invitation(p_invitation_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_inv public.business_invitations%rowtype; v_role text;
begin
  select * into v_inv from public.business_invitations where id=p_invitation_id for update;
  if not found then raise exception 'Invitation not found.'; end if;
  select bm.role into v_role from public.business_memberships bm
  where bm.business_id=v_inv.business_id and bm.user_id=auth.uid();
  if coalesce(v_role,'') not in ('owner','admin') then raise exception 'You cannot manage invitations.'; end if;
  if v_role='admin' and v_inv.role='admin' then raise exception 'Only the owner can revoke an admin invitation.'; end if;
  if v_inv.status<>'pending' then raise exception 'Only pending invitations can be revoked.'; end if;
  update public.business_invitations set status='revoked',updated_at=now() where id=p_invitation_id;
end;
$function$;


CREATE OR REPLACE FUNCTION private.update_business_member_role(p_membership_id uuid, p_new_role text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_member public.business_memberships%rowtype; v_actor_role text;
begin
  if p_new_role not in ('admin','manager','accountant','staff') then raise exception 'The owner role can only be assigned through ownership transfer.'; end if;
  select * into v_member from public.business_memberships where id=p_membership_id for update;
  if not found then raise exception 'Team member not found.'; end if;
  select bm.role into v_actor_role from public.business_memberships bm
  where bm.business_id=v_member.business_id and bm.user_id=auth.uid();
  if coalesce(v_actor_role,'') not in ('owner','admin') then raise exception 'You cannot change team roles.'; end if;
  if v_member.role='owner' then raise exception 'The owner role cannot be changed here.'; end if;
  if v_member.user_id=auth.uid() then raise exception 'You cannot change your own role.'; end if;
  if v_actor_role='admin' and v_member.role='admin' then raise exception 'Only the owner can change another admin role.'; end if;
  if v_actor_role='admin' and p_new_role='admin' then raise exception 'Only the owner can assign the admin role.'; end if;
  update public.business_memberships set role=p_new_role,updated_at=now() where id=p_membership_id;
end;
$function$;


CREATE OR REPLACE FUNCTION private.remove_business_member(p_membership_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_member public.business_memberships%rowtype; v_actor_role text;
begin
  select * into v_member from public.business_memberships where id=p_membership_id for update;
  if not found then raise exception 'Team member not found.'; end if;
  select bm.role into v_actor_role from public.business_memberships bm
  where bm.business_id=v_member.business_id and bm.user_id=auth.uid();
  if coalesce(v_actor_role,'') not in ('owner','admin') then raise exception 'You cannot remove team members.'; end if;
  if v_member.role='owner' then raise exception 'The business owner cannot be removed.'; end if;
  if v_member.user_id=auth.uid() then raise exception 'You cannot remove yourself.'; end if;
  if v_actor_role='admin' and v_member.role='admin' then raise exception 'Only the owner can remove another admin.'; end if;
  delete from public.business_memberships where id=p_membership_id;
end;
$function$;

commit;
