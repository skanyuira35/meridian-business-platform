import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Check, Copy, Mail, RefreshCw, Shield, UserMinus, Users, X } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { supabase } from '../lib/Supabase'

interface Business {
  id: string
  name: string
}

interface TeamMember {
  membership_id: string
  user_id: string
  email: string
  display_name: string | null
  role: 'owner' | 'admin' | 'manager' | 'accountant' | 'staff'
  joined_at: string
}

interface Invitation {
  invitation_id: string
  invited_email: string
  role: string
  status: string
  expires_at: string
  created_at: string
}

const roleLabels: Record<string, string> = {
  owner: 'Owner',
  admin: 'Admin',
  manager: 'Manager',
  accountant: 'Accountant',
  staff: 'Staff',
}

function formatDate(value: string) {
  return new Date(value).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

export default function TeamManagement({ business }: { business: Business }) {
  const { user } = useAuth()
  const [members, setMembers] = useState<TeamMember[]>([])
  const [invitations, setInvitations] = useState<Invitation[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState('staff')
  const [inviteLink, setInviteLink] = useState('')
  const [currentRole, setCurrentRole] = useState('')

  const canManage = currentRole === 'owner' || currentRole === 'admin'
  const isOwner = currentRole === 'owner'
  const pendingInvitations = useMemo(
    () => invitations.filter(invitation => invitation.status === 'pending' && new Date(invitation.expires_at).getTime() > Date.now()),
    [invitations],
  )

  const loadData = useCallback(async () => {
    if (!supabase || !user) {
      setError('Your account connection is unavailable.')
      setLoading(false)
      return
    }

    setLoading(true)
    setError('')

    const { data: teamData, error: teamError } = await supabase.rpc('list_business_team', {
      p_business_id: business.id,
    })

    if (teamError) {
      setError(teamError.message)
      setMembers([])
      setLoading(false)
      return
    }

    const team = (teamData ?? []) as TeamMember[]
    const actorRole = team.find(member => member.user_id === user.id)?.role ?? ''
    setMembers(team)
    setCurrentRole(actorRole)

    if (actorRole === 'owner' || actorRole === 'admin') {
      const { data: invitationData, error: invitationError } = await supabase.rpc('list_business_invitations', {
        p_business_id: business.id,
      })
      if (invitationError) setError(invitationError.message)
      else setInvitations((invitationData ?? []) as Invitation[])
    } else {
      setInvitations([])
    }

    setLoading(false)
  }, [business.id, user])

  useEffect(() => {
    void loadData()
  }, [loadData])

  async function handleInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) return

    setSaving(true)
    setError('')
    setNotice('')
    setInviteLink('')

    const { data, error: inviteError } = await supabase.rpc('create_business_invitation', {
      p_business_id: business.id,
      p_email: email.trim().toLowerCase(),
      p_role: role,
    })

    if (inviteError) {
      setError(inviteError.message)
    } else {
      const invitation = Array.isArray(data) ? data[0] : data
      const link = `${window.location.origin}/?invite=${encodeURIComponent(invitation.invitation_token)}`
      setInviteLink(link)
      setNotice(`Invitation created for ${email.trim()}.`)
      setEmail('')
      await loadData()
    }

    setSaving(false)
  }

  async function copyInviteLink() {
    try {
      await navigator.clipboard.writeText(inviteLink)
      setNotice('Invitation link copied. Send it to the invited person.')
    } catch {
      setError('Could not copy automatically. Select and copy the invitation link below.')
    }
  }

  async function changeRole(member: TeamMember, nextRole: string) {
    if (!supabase || nextRole === member.role) return
    setSaving(true)
    setError('')
    const { error: updateError } = await supabase.rpc('update_business_member_role', {
      p_membership_id: member.membership_id,
      p_new_role: nextRole,
    })
    if (updateError) setError(updateError.message)
    else setNotice(`${member.email}'s role was updated.`)
    await loadData()
    setSaving(false)
  }

  async function removeMember(member: TeamMember) {
    if (!supabase || !window.confirm(`Remove ${member.email} from this business? They will immediately lose access.`)) return
    setSaving(true)
    setError('')
    const { error: removeError } = await supabase.rpc('remove_business_member', {
      p_membership_id: member.membership_id,
    })
    if (removeError) setError(removeError.message)
    else setNotice(`${member.email} was removed from the team.`)
    await loadData()
    setSaving(false)
  }

  async function revokeInvitation(invitation: Invitation) {
    if (!supabase || !window.confirm(`Revoke the invitation for ${invitation.invited_email}?`)) return
    setSaving(true)
    setError('')
    const { error: revokeError } = await supabase.rpc('revoke_business_invitation', {
      p_invitation_id: invitation.invitation_id,
    })
    if (revokeError) setError(revokeError.message)
    else setNotice('Invitation revoked.')
    await loadData()
    setSaving(false)
  }

  return (
    <section className="team-page">
      <div className="team-page-heading">
        <div>
          <p className="team-eyebrow">BUSINESS ACCESS</p>
          <h1>Team management</h1>
          <p>Invite people, manage their roles and control who belongs to {business.name}.</p>
        </div>
        <button className="team-refresh" type="button" onClick={() => void loadData()} disabled={loading}>
          <RefreshCw size={16} /> Refresh
        </button>
      </div>

      {error && <div className="team-message team-error">{error}</div>}
      {notice && <div className="team-message team-notice"><Check size={16} />{notice}</div>}

      {canManage && (
        <section className="team-panel">
          <div className="team-panel-heading">
            <span className="team-icon"><Mail size={19} /></span>
            <div><h2>Invite a team member</h2><p>Invitations are tied to the invited email address and expire after 7 days.</p></div>
          </div>
          <form className="team-invite-form" onSubmit={handleInvite}>
            <label>
              Email address
              <input type="email" value={email} onChange={event => setEmail(event.target.value)} placeholder="name@example.com" required maxLength={254} />
            </label>
            <label>
              Role
              <select value={role} onChange={event => setRole(event.target.value)}>
                {isOwner && <option value="admin">Admin</option>}
                <option value="manager">Manager</option>
                <option value="accountant">Accountant</option>
                <option value="staff">Staff</option>
              </select>
            </label>
            <button className="primary-button" type="submit" disabled={saving || !email.trim()}>
              <Mail size={16} /> {saving ? 'Creating…' : 'Create invitation'}
            </button>
          </form>
          {inviteLink && (
            <div className="team-invite-link">
              <label htmlFor="team-invite-url">Share this secure invitation link</label>
              <div><input id="team-invite-url" value={inviteLink} readOnly /><button type="button" onClick={() => void copyInviteLink()}><Copy size={15} /> Copy</button></div>
              <small>The invited person must sign in or create an account using the exact email address above.</small>
            </div>
          )}
        </section>
      )}

      <section className="team-panel">
        <div className="team-panel-heading">
          <span className="team-icon"><Users size={19} /></span>
          <div><h2>Business team</h2><p>{members.length} {members.length === 1 ? 'member' : 'members'} in this workspace</p></div>
        </div>
        {loading ? <div className="team-empty">Loading team members…</div> : members.length === 0 ? (
          <div className="team-empty">No team members could be loaded.</div>
        ) : (
          <div className="team-table-wrap">
            <table className="team-table">
              <thead><tr><th>Member</th><th>Role</th><th>Joined</th>{canManage && <th>Actions</th>}</tr></thead>
              <tbody>
                {members.map(member => (
                  <tr key={member.membership_id}>
                    <td><strong>{member.display_name || member.email}</strong><small>{member.email}</small></td>
                    <td>
                      {canManage && member.role !== 'owner' && member.user_id !== user?.id && (isOwner || member.role !== 'admin') ? (
                        <select aria-label={`Role for ${member.email}`} value={member.role} disabled={saving} onChange={event => void changeRole(member, event.target.value)}>
                          {isOwner && <option value="admin">Admin</option>}
                          <option value="manager">Manager</option><option value="accountant">Accountant</option><option value="staff">Staff</option>
                        </select>
                      ) : <span className={`team-role role-${member.role}`}>{roleLabels[member.role] || member.role}</span>}
                    </td>
                    <td>{formatDate(member.joined_at)}</td>
                    {canManage && <td>{member.role !== 'owner' && member.user_id !== user?.id && (isOwner || member.role !== 'admin') ? (
                      <button className="team-remove" type="button" disabled={saving} onClick={() => void removeMember(member)} title="Remove team member"><UserMinus size={16} /><span>Remove</span></button>
                    ) : <span className="team-protected"><Shield size={14} /> Protected</span>}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {canManage && (
        <section className="team-panel">
          <div className="team-panel-heading">
            <span className="team-icon"><Mail size={19} /></span>
            <div><h2>Invitations</h2><p>{pendingInvitations.length} pending invitation{pendingInvitations.length === 1 ? '' : 's'}</p></div>
          </div>
          {pendingInvitations.length === 0 ? <div className="team-empty">No pending invitations.</div> : (
            <div className="team-invitation-list">
              {pendingInvitations.map(invitation => (
                <div className="team-invitation-row" key={invitation.invitation_id}>
                  <div><strong>{invitation.invited_email}</strong><small>{roleLabels[invitation.role] || invitation.role} · Expires {formatDate(invitation.expires_at)}</small></div>
                  <button type="button" className="team-remove" disabled={saving} onClick={() => void revokeInvitation(invitation)}><X size={15} /> Revoke</button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {!canManage && currentRole === 'manager' && (
        <p className="team-permission-note">You can view the team. Only the business owner and admins can invite or manage members.</p>
      )}
    </section>
  )
}
