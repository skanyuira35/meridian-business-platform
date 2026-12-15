import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import type { User } from '@supabase/supabase-js'
import { Link } from 'react-router-dom'
import {
  ArrowRight, BadgeCheck, BookOpen, Building2, Camera, CreditCard,
  Eye, EyeOff, LockKeyhole, LogOut, ShieldCheck, UserRound,
} from 'lucide-react'
import { supabase } from '../lib/Supabase'

interface Business {
  id: string
  name: string
  business_type: string
  country_code: string
  currency_code: string
  timezone: string
}

interface CurrentPlan {
  name: string
  status: string
  is_simulated: boolean
}

const AVATAR_BUCKET = 'profile-avatars'
const MAX_AVATAR_SIZE = 2 * 1024 * 1024

export default function SettingsPage({
  business,
  user,
  onSignOut,
}: {
  business: Business | null
  user: User | null
  onSignOut: () => void
}) {
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [savingPassword, setSavingPassword] = useState(false)
  const [passwordMessage, setPasswordMessage] = useState('')
  const [passwordError, setPasswordError] = useState('')
  const [avatarUrl, setAvatarUrl] = useState('')
  const [avatarBusy, setAvatarBusy] = useState(false)
  const [avatarMessage, setAvatarMessage] = useState('')
  const [avatarError, setAvatarError] = useState('')
  const [currentPlan, setCurrentPlan] = useState<CurrentPlan | null>(null)
  const [planMessage, setPlanMessage] = useState('Loading subscription details…')
  const [planLoading, setPlanLoading] = useState(true)
  const avatarInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let active = true
    const avatarPath = user?.user_metadata?.avatar_path
    if (!supabase || typeof avatarPath !== 'string' || !avatarPath) {
      setAvatarUrl('')
      return
    }
    supabase.storage.from(AVATAR_BUCKET).createSignedUrl(avatarPath, 3600).then(({ data, error }) => {
      if (!active) return
      setAvatarUrl(error ? '' : data.signedUrl)
    })
    return () => { active = false }
  }, [user?.id, user?.user_metadata?.avatar_path])

  useEffect(() => {
    let active = true
    async function loadCurrentPlan() {
      if (!business || !supabase) {
        setPlanMessage('Create or join a business workspace to view its subscription.')
        setPlanLoading(false)
        return
      }
      setPlanLoading(true)
      const { data: billingAccountId, error: accountError } = await supabase.rpc('ensure_billing_account')
      if (accountError || !billingAccountId) {
        if (active) {
          setPlanMessage('Subscription details are available to the billing account owner.')
          setPlanLoading(false)
        }
        return
      }
      const { data: subscription, error: subscriptionError } = await supabase
        .from('subscriptions')
        .select('plan_id,status,is_simulated')
        .eq('billing_account_id', String(billingAccountId))
        .in('status', ['trialing', 'active', 'past_due', 'suspended'])
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (subscriptionError || !subscription) {
        if (active) {
          setPlanMessage(subscriptionError?.message || 'No active subscription was found.')
          setPlanLoading(false)
        }
        return
      }
      const { data: plan } = await supabase
        .from('subscription_plans')
        .select('name')
        .eq('id', subscription.plan_id)
        .maybeSingle()
      if (active) {
        setCurrentPlan({
          name: plan?.name ?? subscription.plan_id,
          status: subscription.status,
          is_simulated: subscription.is_simulated,
        })
        setPlanMessage('')
        setPlanLoading(false)
      }
    }
    void loadCurrentPlan()
    return () => { active = false }
  }, [business?.id])

  async function updatePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPasswordMessage('')
    setPasswordError('')
    if (password.length < 8) {
      setPasswordError('Your new password must contain at least 8 characters.')
      return
    }
    if (password !== confirmPassword) {
      setPasswordError('The passwords do not match.')
      return
    }
    if (!supabase) {
      setPasswordError('Account security is unavailable because authentication is not configured.')
      return
    }
    setSavingPassword(true)
    const { error } = await supabase.auth.updateUser({ password })
    setSavingPassword(false)
    if (error) setPasswordError(error.message)
    else {
      setPasswordMessage('Your password has been updated successfully.')
      setPassword('')
      setConfirmPassword('')
    }
  }

  async function updateAvatar(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    setAvatarMessage('')
    setAvatarError('')
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setAvatarError('Choose an image file.')
      return
    }
    if (file.size > MAX_AVATAR_SIZE) {
      setAvatarError('Choose an image smaller than 2 MB.')
      return
    }
    if (!supabase || !user) {
      setAvatarError('Sign in again before changing your profile picture.')
      return
    }

    setAvatarBusy(true)
    const extension = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg'
    const newPath = user.id + '/avatar-' + Date.now() + '.' + extension
    const oldPath = user.user_metadata?.avatar_path
    const { error: uploadError } = await supabase.storage
      .from(AVATAR_BUCKET)
      .upload(newPath, file, { upsert: false, contentType: file.type, cacheControl: '3600' })

    if (uploadError) {
      setAvatarError(uploadError.message)
      setAvatarBusy(false)
      return
    }

    const { error: metadataError } = await supabase.auth.updateUser({
      data: { avatar_path: newPath },
    })
    if (metadataError) {
      await supabase.storage.from(AVATAR_BUCKET).remove([newPath])
      setAvatarError(metadataError.message)
      setAvatarBusy(false)
      return
    }

    const { data: signedUrl, error: signedUrlError } = await supabase.storage
      .from(AVATAR_BUCKET)
      .createSignedUrl(newPath, 3600)
    if (!signedUrlError && signedUrl) setAvatarUrl(signedUrl.signedUrl)
    if (typeof oldPath === 'string' && oldPath && oldPath !== newPath && oldPath.startsWith(user.id + '/')) {
      await supabase.storage.from(AVATAR_BUCKET).remove([oldPath])
    }
    setAvatarMessage('Your profile picture has been updated.')
    setAvatarBusy(false)
  }

  const initials = (user?.email || 'U').trim().charAt(0).toUpperCase()
  const planStatus = currentPlan?.status.replace(/_/g, ' ') ?? ''

  return (
    <section className="settings-page">
      <div className="settings-heading">
        <div>
          <p className="eyebrow">PREFERENCES & ACCOUNT</p>
          <h1>Settings</h1>
          <p>Manage your profile, subscription, workspace and account security.</p>
        </div>
      </div>

      <div className="settings-section settings-profile-section">
        <div className="settings-section-heading">
          <span className="settings-section-icon"><UserRound size={19} /></span>
          <div><h2>Profile & account</h2><p>Your personal profile and sign-in status.</p></div>
        </div>
        <div className="settings-profile-content">
          <div className="settings-profile-avatar">
            {avatarUrl ? <img src={avatarUrl} alt="Profile" /> : <span>{initials}</span>}
          </div>
          <div className="settings-profile-copy">
            <strong>{user?.email ?? 'Preview account'}</strong>
            <small>Profile picture · JPG, PNG or WebP · Maximum 2 MB</small>
            <input ref={avatarInput} className="settings-avatar-input" type="file" accept="image/png,image/jpeg,image/webp" onChange={updateAvatar} />
            <button className="settings-secondary-button" type="button" onClick={() => avatarInput.current?.click()} disabled={avatarBusy || !user}>
              <Camera size={15} /> {avatarBusy ? 'Uploading picture…' : 'Change profile picture'}
            </button>
            {avatarError && <p className="settings-feedback settings-error">{avatarError}</p>}
            {avatarMessage && <p className="settings-feedback settings-success">{avatarMessage}</p>}
          </div>
        </div>
        <div className="settings-info-row">
          <div><strong>Email address</strong><small>Your account sign-in email</small></div>
          <span>{user?.email || 'Not available'}</span>
        </div>
        <div className="settings-info-row">
          <div><strong>Account connection</strong><small>Authentication status for this session</small></div>
          <span className="settings-status"><i /> {user ? 'Account connected' : 'Preview workspace'}</span>
        </div>
        <div className="settings-account-actions">
          <button className="settings-signout-button" type="button" onClick={onSignOut} disabled={!user}>
            <LogOut size={15} /> Sign out
          </button>
        </div>
      </div>

      <div className="settings-section settings-subscription-section">
        <div className="settings-section-heading">
          <span className="settings-section-icon"><CreditCard size={19} /></span>
          <div><h2>Current subscription</h2><p>Your active SKM plan and billing status.</p></div>
        </div>
        {currentPlan ? (
          <div className="settings-current-plan">
            <div><span>CURRENT PLAN</span><strong>{currentPlan.name}</strong><small>{currentPlan.is_simulated ? 'Simulated subscription · No payment collected' : 'Payment-linked subscription'}</small></div>
            <span className={currentPlan.status === 'active' ? 'settings-plan-status active' : 'settings-plan-status'}>{planStatus}</span>
          </div>
        ) : (
          <p className="settings-plan-message">{planLoading ? 'Loading subscription details…' : planMessage}</p>
        )}
        <Link className="settings-help-link" to="/subscriptions">
          <span className="settings-section-icon"><CreditCard size={18} /></span>
          <span><strong>Manage subscription & add-ons</strong><small>View plan limits, add-ons and subscription request history.</small></span>
          <ArrowRight size={18} />
        </Link>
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
          {passwordError && <p className="settings-feedback settings-error">{passwordError}</p>}
          {passwordMessage && <p className="settings-feedback settings-success">{passwordMessage}</p>}
          <button className="settings-primary-button" type="submit" disabled={savingPassword}>{savingPassword ? 'Updating password…' : 'Update password'}</button>
        </form>
        <p className="settings-security-note"><ShieldCheck size={15} /> Never share your password or verification codes with anyone.</p>
      </div>

      <Link className="settings-help-link" to="/settings/help">
        <span className="settings-section-icon"><BookOpen size={19} /></span>
        <span><strong>User Guide & Help</strong><small>Browse step-by-step instructions and troubleshooting.</small></span>
        <ArrowRight size={18} />
      </Link>

      <div className="settings-app-version">
        <span>Sena Krest Maven</span>
        <span>Version 0.1.0</span>
        <span>Business, in view.</span>
      </div>
    </section>
  )
}
