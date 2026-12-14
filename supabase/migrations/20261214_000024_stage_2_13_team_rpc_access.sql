-- Stage 2.13: Expose controlled team-management RPCs to authenticated clients.
begin;
create or replace function public.create_business_invitation(p_business_id uuid,p_email text,p_role text)
returns table(invitation_id uuid,invitation_token text,expires_at timestamptz)
language sql security invoker set search_path='' as $$ select * from private.create_business_invitation(p_business_id,p_email,p_role); $$;
create or replace function public.list_business_team(p_business_id uuid)
returns table(membership_id uuid,user_id uuid,email text,display_name text,role text,joined_at timestamptz)
language sql stable security invoker set search_path='' as $$ select * from private.list_business_team(p_business_id); $$;
create or replace function public.list_business_invitations(p_business_id uuid)
returns table(invitation_id uuid,invited_email text,role text,status text,expires_at timestamptz,created_at timestamptz)
language sql stable security invoker set search_path='' as $$ select * from private.list_business_invitations(p_business_id); $$;
create or replace function public.accept_business_invitation(p_token text)
returns uuid language sql security invoker set search_path='' as $$ select private.accept_business_invitation(p_token); $$;
create or replace function public.revoke_business_invitation(p_invitation_id uuid)
returns void language sql security invoker set search_path='' as $$ select private.revoke_business_invitation(p_invitation_id); $$;
create or replace function public.update_business_member_role(p_membership_id uuid,p_new_role text)
returns void language sql security invoker set search_path='' as $$ select private.update_business_member_role(p_membership_id,p_new_role); $$;
create or replace function public.remove_business_member(p_membership_id uuid)
returns void language sql security invoker set search_path='' as $$ select private.remove_business_member(p_membership_id); $$;
revoke all on function public.create_business_invitation(uuid,text,text) from public,anon,authenticated;
revoke all on function public.list_business_team(uuid) from public,anon,authenticated;
revoke all on function public.list_business_invitations(uuid) from public,anon,authenticated;
revoke all on function public.accept_business_invitation(text) from public,anon,authenticated;
revoke all on function public.revoke_business_invitation(uuid) from public,anon,authenticated;
revoke all on function public.update_business_member_role(uuid,text) from public,anon,authenticated;
revoke all on function public.remove_business_member(uuid) from public,anon,authenticated;
grant execute on function public.create_business_invitation(uuid,text,text) to authenticated;
grant execute on function public.list_business_team(uuid) to authenticated;
grant execute on function public.list_business_invitations(uuid) to authenticated;
grant execute on function public.accept_business_invitation(text) to authenticated;
grant execute on function public.revoke_business_invitation(uuid) to authenticated;
grant execute on function public.update_business_member_role(uuid,text) to authenticated;
grant execute on function public.remove_business_member(uuid) to authenticated;
commit;
