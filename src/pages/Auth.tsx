
import { useState, type FormEvent } from 'react'
import { supabase } from '../lib/Supabase'

export default function Auth() {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [resending, setResending] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setMessage('')

    if (!supabase) {
      setError('Authentication is not configured yet. Please try again later.')
      return
    }

    if (password.length < 8) {
      setError('Your password must contain at least 8 characters.')
      return
    }

    setLoading(true)

    try {
      if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { emailRedirectTo: window.location.href },
        })

        if (error) throw error

        if (data.session) {
          setMessage('Account created successfully. Welcome to Sena Krest Maven!')
        } else {
          setMessage('Account created. Check your email for the confirmation link.')
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        })

        if (error) throw error
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.')
    } finally {
      setLoading(false)
    }
  }

  async function resendConfirmation() {
    if (!supabase) {
      setError('Authentication is not configured yet. Please try again later.')
      return
    }
    if (!email.trim()) {
      setError('Enter your email address first.')
      return
    }

    setError('')
    setMessage('')
    setResending(true)
    try {
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: email.trim(),
        options: { emailRedirectTo: window.location.href },
      })
      if (error) throw error
      setMessage('If this account still needs email confirmation, a new confirmation link has been requested. Check your inbox and spam folder.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not request another confirmation email.')
    } finally {
      setResending(false)
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-card">
        <div className="auth-brand">
          <span className="auth-brand-mark">SKM</span>
          <span>SENA KREST MAVEN</span>
        </div>

        <p className="auth-eyebrow">BUSINESS, IN VIEW.</p>

        <h1>
          {mode === 'signin' ? 'Welcome back.' : 'Create your account.'}
        </h1>

        <p className="auth-description">
          {mode === 'signin'
            ? 'Sign in to access your business workspace.'
            : 'Start managing your business with Sena Krest Maven.'}
        </p>

        <form onSubmit={handleSubmit}>
          <label htmlFor="auth-email">Email address</label>
          <input
            id="auth-email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
          />

          <label htmlFor="auth-password">Password</label>
          <input
            id="auth-password"
            type="password"
            autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
            placeholder="At least 8 characters"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            minLength={8}
            required
          />

          {error && <p className="auth-error" role="alert">{error}</p>}
          {message && <p className="auth-message" role="status">{message}</p>}
          {mode === 'signup' && (
            <button type="button" onClick={resendConfirmation} disabled={loading || resending}>
              {resending ? 'Requesting...' : 'Resend confirmation email'}
            </button>
          )}

          <button type="submit" disabled={loading}>
            {loading
              ? 'Please wait...'
              : mode === 'signin'
                ? 'Sign in'
                : 'Create account'}
          </button>
        </form>

        <p className="auth-switch">
          {mode === 'signin' ? "Don't have an account?" : 'Already have an account?'}
          {' '}
          <button
            type="button"
            onClick={() => {
              setMode(mode === 'signin' ? 'signup' : 'signin')
              setError('')
              setMessage('')
            }}
          >
            {mode === 'signin' ? 'Create account' : 'Sign in'}
          </button>
        </p>

        <p className="auth-footer">SENA KREST MAVEN © 2026</p>
      </section>
    </main>
  )
}
