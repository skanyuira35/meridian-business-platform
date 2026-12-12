
import { useState, type FormEvent } from 'react'
import { Building2, Check, ChevronDown, Store } from 'lucide-react'
import { supabase } from '../lib/Supabase'
import type { BusinessType } from '../types/business'

interface Props {
  onBusinessCreated: () => Promise<void>
}

const businessTypes: { value: BusinessType; label: string; description: string }[] = [
  { value: 'retail', label: 'Retail', description: 'Shops, boutiques and stores' },
  { value: 'salon', label: 'Salon & beauty', description: 'Salons, barbershops and spas' },
  { value: 'restaurant', label: 'Restaurant & food', description: 'Restaurants, cafés and food businesses' },
  { value: 'services', label: 'Services', description: 'Professional and personal services' },
  { value: 'wholesale', label: 'Wholesale', description: 'Bulk supply and distribution' },
  { value: 'other', label: 'Other', description: 'Other types of business' },
]

const countries = [
  { name: 'Kenya', code: 'KE', currency: 'KES', timezone: 'Africa/Nairobi' },
  { name: 'Uganda', code: 'UG', currency: 'UGX', timezone: 'Africa/Kampala' },
  { name: 'Tanzania', code: 'TZ', currency: 'TZS', timezone: 'Africa/Dar_es_Salaam' },
  { name: 'Rwanda', code: 'RW', currency: 'RWF', timezone: 'Africa/Kigali' },
  { name: 'Nigeria', code: 'NG', currency: 'NGN', timezone: 'Africa/Lagos' },
  { name: 'Ghana', code: 'GH', currency: 'GHS', timezone: 'Africa/Accra' },
  { name: 'South Africa', code: 'ZA', currency: 'ZAR', timezone: 'Africa/Johannesburg' },
  { name: 'United Kingdom', code: 'GB', currency: 'GBP', timezone: 'Europe/London' },
  { name: 'United States', code: 'US', currency: 'USD', timezone: 'America/New_York' },
  { name: 'Canada', code: 'CA', currency: 'CAD', timezone: 'America/Toronto' },
  { name: 'India', code: 'IN', currency: 'INR', timezone: 'Asia/Kolkata' },
  { name: 'United Arab Emirates', code: 'AE', currency: 'AED', timezone: 'Asia/Dubai' },
  { name: 'Australia', code: 'AU', currency: 'AUD', timezone: 'Australia/Sydney' },
]

export default function BusinessOnboarding({ onBusinessCreated }: Props) {
  const [name, setName] = useState('')
  const [businessType, setBusinessType] = useState<BusinessType | ''>('')
  const [countryCode, setCountryCode] = useState('KE')
  const [currencyCode, setCurrencyCode] = useState('KES')
  const [timezone, setTimezone] = useState('Africa/Nairobi')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  function handleCountryChange(code: string) {
    const country = countries.find(item => item.code === code)
    setCountryCode(code)
    if (country) {
      setCurrencyCode(country.currency)
      setTimezone(country.timezone)
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')

    if (!supabase || !businessType) {
      setError('Please choose a business type and try again.')
      return
    }

    setLoading(true)

    try {
      const { error } = await supabase.rpc('create_business', {
        p_name: name.trim(),
        p_business_type: businessType,
        p_country_code: countryCode,
        p_currency_code: currencyCode,
        p_timezone: timezone,
      })

      if (error) throw error
      await onBusinessCreated()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create your business. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="onboarding-page">
      <section className="onboarding-card">
        <div className="onboarding-brand">
          <span className="onboarding-brand-mark"><Building2 size={21} /></span>
          <span>MERIDIAN</span>
        </div>

        <p className="onboarding-eyebrow">BUSINESS, IN VIEW.</p>

        <div className="onboarding-heading">
          <span className="onboarding-step">STEP 1 OF 1</span>
          <h1>Let's set up your business.</h1>
          <p>Tell us a little about your business. You can update these details later.</p>
        </div>

        <form className="onboarding-form" onSubmit={handleSubmit}>
          <label htmlFor="business-name">Business name</label>
          <input
            id="business-name"
            type="text"
            placeholder="e.g. Acme Stores"
            value={name}
            onChange={event => setName(event.target.value)}
            maxLength={160}
            autoComplete="organization"
            required
          />

          <div className="onboarding-field-heading">
            <label>What kind of business do you run?</label>
            <span>Choose one</span>
          </div>

          <div className="business-type-grid">
            {businessTypes.map(type => (
              <button
                className={`business-type-option${businessType === type.value ? ' selected' : ''}`}
                type="button"
                key={type.value}
                onClick={() => setBusinessType(type.value)}
                aria-pressed={businessType === type.value}
              >
                <span className="business-type-icon"><Store size={17} /></span>
                <span className="business-type-copy">
                  <strong>{type.label}</strong>
                  <small>{type.description}</small>
                </span>
                <span className="business-type-check">
                  {businessType === type.value && <Check size={15} />}
                </span>
              </button>
            ))}
          </div>

          <div className="onboarding-two-columns">
            <div>
              <label htmlFor="business-country">Country</label>
              <div className="onboarding-select-wrap">
                <select
                  id="business-country"
                  value={countryCode}
                  onChange={event => handleCountryChange(event.target.value)}
                >
                  {countries.map(country => (
                    <option key={country.code} value={country.code}>{country.name}</option>
                  ))}
                </select>
                <ChevronDown size={16} />
              </div>
            </div>

            <div>
              <label htmlFor="business-currency">Currency</label>
              <input
                id="business-currency"
                value={currencyCode}
                onChange={event => setCurrencyCode(event.target.value.toUpperCase())}
                pattern="[A-Z]{3}"
                maxLength={3}
                required
              />
            </div>
          </div>

          <p className="onboarding-timezone">
            Time zone: <strong>{timezone}</strong>
          </p>

          {error && <p className="onboarding-error" role="alert">{error}</p>}

          <button
            className="onboarding-submit"
            type="submit"
            disabled={loading || !name.trim() || !businessType}
          >
            {loading ? 'Setting up your business...' : 'Create business workspace'}
          </button>
        </form>

        <p className="onboarding-secure">
          Your business data is private to you and the members you authorize.
        </p>
      </section>
    </main>
  )
}
