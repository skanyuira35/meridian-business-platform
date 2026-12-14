-- Stage 2.13: Team management and secure business invitations
begin;
create table public.business_invitations (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.businesses(id) on delete cascade,
 invited_email text not null check (invited_email=lower(btrim(invited_email)) and length(invited_email) between 3 and 254),
 role text not null check (role in ('admin','manager','accountant','staff')),
 token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
 status text not null default 'pending' check (status in ('pending','accepted','revoked','expired')),
 invited_by uuid not null references auth.users(id) on delete restrict,
 accepted_user_id uuid references auth.users(id) on delete set null,
 expires_at timestamptz not null,
 accepted_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create unique index business_invitations_one_pending_email on public.business_invitations(business_id,invited_email) where status='pending';
create index business_invitations_business_status_idx on public.business_invitations(business_id,status,created_at desc);
alter table public.business_invitations enable row level security;
revoke all on public.business_invitations from public,anon,authenticated;
CREATE OR REPLACE FUNCTION private.accept_business_invitation(p_token text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := auth.uid();
  v_email text;
  v_invitation public.business_invitations%rowtype;
begin
  if v_user is null then raise exception 'Sign in or create an account before accepting this invitation.'; end if;
  v_email := lower(coalesce(auth.jwt() ->> 'email', ''));

  select * into v_invitation
  from public.business_invitations bi
  where bi.token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
  for update;

  if not found then raise exception 'This invitation link is invalid.'; end if;
  if v_invitation.status <> 'pending' then raise exception 'This invitation is no longer active.'; end if;
  if v_invitation.expires_at <= now() then
    update public.business_invitations set status='expired', updated_at=now() where id=v_invitation.id;
    raise exception 'This invitation has expired. Ask the business owner to send a new one.';
  end if;
  if v_email = '' or v_email <> v_invitation.invited_email then
    raise exception 'Sign in with the email address this invitation was sent to.';
  end if;
  if exists (
    select 1 from public.business_memberships bm
    where bm.business_id=v_invitation.business_id and bm.user_id=v_user
  ) then raise exception 'You are already a member of this business.'; end if;

  insert into public.profiles(id) values(v_user) on conflict(id) do nothing;
  insert into public.business_memberships(business_id,user_id,role,invited_by)
  values(v_invitation.business_id,v_user,v_invitation.role,v_invitation.invited_by);

  update public.business_invitations
  set status='accepted', accepted_user_id=v_user, accepted_at=now(), updated_at=now()
  where id=v_invitation.id;

  return v_invitation.business_id;
end;
$function$;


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


CREATE OR REPLACE FUNCTION private.list_business_invitations(p_business_id uuid)
 RETURNS TABLE(invitation_id uuid, invited_email text, role text, status text, expires_at timestamp with time zone, created_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.has_business_role(p_business_id, array['owner','admin']::text[]) then
    raise exception 'Only the business owner or an admin can view invitations.';
  end if;

  return query
  select bi.id, bi.invited_email, bi.role, bi.status, bi.expires_at, bi.created_at
  from public.business_invitations bi
  where bi.business_id = p_business_id
    and bi.status in ('pending','accepted','revoked','expired')
  order by bi.created_at desc;
end;
$function$;


CREATE OR REPLACE FUNCTION private.list_business_team(p_business_id uuid)
 RETURNS TABLE(membership_id uuid, user_id uuid, email text, display_name text, role text, joined_at timestamp with time zone)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.has_business_role(p_business_id, array['owner','admin','manager']::text[]) then
    raise exception 'You do not have permission to view the team.';
  end if;

  return query
  select bm.id, bm.user_id, u.email::text, p.display_name, bm.role, bm.created_at
  from public.business_memberships bm
  join auth.users u on u.id = bm.user_id
  left join public.profiles p on p.id = bm.user_id
  where bm.business_id = p_business_id
  order by case bm.role when 'owner' then 0 when 'admin' then 1 when 'manager' then 2 when 'accountant' then 3 else 4 end,
    bm.created_at;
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

revoke all on function private.create_business_invitation(uuid,text,text) from public,anon,authenticated;
revoke all on function private.list_business_team(uuid) from public,anon,authenticated;
revoke all on function private.list_business_invitations(uuid) from public,anon,authenticated;
revoke all on function private.accept_business_invitation(text) from public,anon,authenticated;
revoke all on function private.revoke_business_invitation(uuid) from public,anon,authenticated;
revoke all on function private.update_business_member_role(uuid,text) from public,anon,authenticated;
revoke all on function private.remove_business_member(uuid) from public,anon,authenticated;
grant execute on function private.create_business_invitation(uuid,text,text) to authenticated;
grant execute on function private.list_business_team(uuid) to authenticated;
grant execute on function private.list_business_invitations(uuid) to authenticated;
grant execute on function private.accept_business_invitation(text) to authenticated;
grant execute on function private.revoke_business_invitation(uuid) to authenticated;
grant execute on function private.update_business_member_role(uuid,text) to authenticated;
grant execute on function private.remove_business_member(uuid) to authenticated;
commit;
