import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Building2, BookOpen, LockKeyhole, ShieldCheck, UserRound, ArrowRight, Eye, EyeOff } from 'lucide-react'
import { supabase } from '../lib/Supabase'

interface Business {
  id: string
  name: string
  business_type: string
  country_code: string
  currency_code: string
  timezone: string
}

export default function SettingsPage({ business, email }: { business: Business | null; email?: string }) {
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  async function updatePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setMessage('')
    setError('')
    if (password.length < 8) {
      setError('Your new password must contain at least 8 characters.')
      return
    }
    if (password !== confirmPassword) {
      setError('The passwords do not match.')
      return
    }
    if (!supabase) {
      setError('Account security is unavailable because authentication is not configured.')
      return
    }
    setSaving(true)
    const { error: updateError } = await supabase.auth.updateUser({ password })
    setSaving(false)
    if (updateError) setError(updateError.message)
    else {
      setMessage('Your password has been updated successfully.')
      setPassword('')
      setConfirmPassword('')
    }
  }

  return (
    <section className="settings-page">
      <div className="settings-heading">
        <div>
          <p className="eyebrow">PREFERENCES & ACCOUNT</p>
          <h1>Settings</h1>
          <p>Manage your SKM account, workspace information and security.</p>
        </div>
      </div>

      <div className="settings-section">
        <div className="settings-section-heading">
          <span className="settings-section-icon"><UserRound size={19} /></span>
          <div><h2>Account settings</h2><p>Your personal sign-in details.</p></div>
        </div>
        <div className="settings-info-row">
          <div><strong>Email address</strong><small>Your account sign-in email</small></div>
          <span>{email || 'Not available'}</span>
        </div>
        <div className="settings-info-row">
          <div><strong>Account status</strong><small>Authentication status for this session</small></div>
          <span className="settings-status"><i /> Connected</span>
        </div>
      </div>

      <div className="settings-section">
        <div className="settings-section-heading">
          <span className="settings-section-icon"><Building2 size={19} /></span>
          <div><h2>Business profile & preferences</h2><p>Workspace details used across SKM.</p></div>
        </div>
        {business ? (
          <div className="settings-details-grid">
            <div><small>Business name</small><strong>{business.name}</strong></div>
            <div><small>Business type</small><strong>{business.business_type.replace(/_/g, ' ')}</strong></div>
            <div><small>Country</small><strong>{business.country_code}</strong></div>
            <div><small>Currency</small><strong>{business.currency_code}</strong></div>
            <div><small>Time zone</small><strong>{business.timezone}</strong></div>
          </div>
        ) : (
          <div className="settings-empty">
            <strong>No business workspace yet</strong>
            <p>You can still manage your account and security. Create or join a workspace to see business profile and preference details here.</p>
          </div>
        )}
      </div>

      <div className="settings-section">
        <div className="settings-section-heading">
          <span className="settings-section-icon"><LockKeyhole size={19} /></span>
          <div><h2>Security</h2><p>Keep your account protected.</p></div>
        </div>
        <form className="settings-password-form" onSubmit={updatePassword}>
          <label>New password
            <span className="settings-password-input">
              <input type={showPassword ? 'text' : 'password'} autoComplete="new-password" value={password} onChange={event => setPassword(event.target.value)} placeholder="At least 8 characters" minLength={8} required />
              <button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword(value => !value)}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button>
            </span>
          </label>
          <label>Confirm new password
            <input type="password" autoComplete="new-password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} placeholder="Enter the new password again" minLength={8} required />
          </label>
          {error && <p className="settings-feedback settings-error">{error}</p>}
          {message && <p className="settings-feedback settings-success">{message}</p>}
          <button className="settings-primary-button" type="submit" disabled={saving}>{saving ? 'Updating password…' : 'Update password'}</button>
        </form>
        <p className="settings-security-note"><ShieldCheck size={15} /> Never share your password or verification codes with anyone.</p>
      </div>

      <Link className="settings-help-link" to="/settings/help">
        <span className="settings-section-icon"><BookOpen size={19} /></span>
        <span><strong>User Guide & Help</strong><small>Browse step-by-step instructions and troubleshooting.</small></span>
        <ArrowRight size={18} />
      </Link>
      <p className="settings-footnote">More workspace controls will be added here as they become available.</p>
    </section>
  )
}
