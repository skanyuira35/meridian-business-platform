
import { useState, type FormEvent } from 'react'
import { Building2, Check, ChevronDown, Store } from 'lucide-react'
import { countries } from 'countries-list'
import { getTimeZones } from '@vvo/tzdb'
import { supabase } from '../lib/Supabase'
import { Link } from 'react-router-dom'
import type { BusinessType } from '../types/business'

interface Props {
  onBusinessCreated: (businessId?: string) => Promise<void>
  isAdditional?: boolean
}

const businessTypes: {
  value: BusinessType
  label: string
  description: string
}[] = [
  { value: 'retail', label: 'Retail', description: 'Shops, boutiques and stores' },
  { value: 'salon', label: 'Salon & beauty', description: 'Salons, barbershops and spas' },
  { value: 'restaurant', label: 'Restaurant & food', description: 'Restaurants, cafés and food businesses' },
  { value: 'services', label: 'Services', description: 'Professional and personal services' },
  { value: 'wholesale', label: 'Wholesale', description: 'Bulk supply and distribution' },
  { value: 'other', label: 'Other', description: 'Other types of business' },
]

const countryOptions = Object.entries(countries)
  .map(([code, country]) => ({
    code,
    name: country.name,
    currency: country.currency || '',
  }))
  .sort((a, b) => a.name.localeCompare(b.name))

const allTimeZones = getTimeZones()

function getCountryTimeZones(countryCode: string) {
  return allTimeZones
    .filter(zone => zone.countryCode === countryCode)
    .sort((a, b) => a.name.localeCompare(b.name))
}

function getInitialTimeZone() {
  const browserTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const kenyaZones = getCountryTimeZones('KE')

  return kenyaZones.some(zone => zone.name === browserTimeZone)
    ? browserTimeZone
    : kenyaZones[0]?.name || 'Africa/Nairobi'
}

export default function BusinessOnboarding({ onBusinessCreated, isAdditional = false }: Props) {
  const [name, setName] = useState('')
  const [businessType, setBusinessType] = useState<BusinessType | ''>('')
  const [customBusinessType, setCustomBusinessType] = useState('')
  const [countryCode, setCountryCode] = useState('KE')
  const [currencyCode, setCurrencyCode] = useState('KES')
  const [timezone, setTimezone] = useState(getInitialTimeZone)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const countryTimeZones = getCountryTimeZones(countryCode)

  function handleCountryChange(code: string) {
    const country = countryOptions.find(item => item.code === code)
    const zones = getCountryTimeZones(code)

    setCountryCode(code)

    if (country?.currency.length) {
      setCurrencyCode(country.currency[0].trim().toUpperCase())
    }

    if (zones.length > 0) {
      const browserTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
      const matchingZone = zones.find(zone => zone.name === browserTimeZone)

      setTimezone(matchingZone?.name || zones[0].name)
    } else {
      setTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC')
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')

    if (!supabase || !businessType) {
      setError('Please choose a business type and try again.')
      return
    }

    if (businessType === 'other' && !customBusinessType.trim()) {
      setError('Please specify your business type.')
      return
    }

    setLoading(true)

    try {
      const { data: createdBusinessId, error } = await supabase.rpc('create_business', {
        p_name: name.trim(),
        p_business_type: businessType,
        p_country_code: countryCode,
        p_currency_code: currencyCode.trim().toUpperCase(),
        p_timezone: timezone,
        p_custom_business_type:
          businessType === 'other' ? customBusinessType.trim() : null,
      })

      if (error) throw error
      await onBusinessCreated(typeof createdBusinessId === 'string' ? createdBusinessId : undefined)
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not create your business. Please try again.'
      )
    } finally {
      setLoading(false)
    }
  }

  return (
    <main className="onboarding-page">
      <section className="onboarding-card">
        <div className="onboarding-brand">
          <span className="onboarding-brand-mark">
            <Building2 size={21} />
          </span>
          <span>SENA KREST MAVEN</span>
        </div>

        <p className="onboarding-eyebrow">BUSINESS, IN VIEW.</p>

        <div className="onboarding-heading">
          <span className="onboarding-step">{isAdditional ? 'NEW WORKSPACE' : 'STEP 1 OF 1'}</span>
          <h1>{isAdditional ? 'Add another business.' : "Let's set up your business."}</h1>
          <p>
            {isAdditional ? 'Create a separate workspace for another business. Each business keeps its own records and settings.' : 'Tell us a little about your business. You can update these details later.'}
          </p>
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
                <span className="business-type-icon">
                  <Store size={17} />
                </span>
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

          {businessType === 'other' && (
            <div>
              <label htmlFor="custom-business-type">
                Specify your business type
              </label>
              <input
                id="custom-business-type"
                type="text"
                placeholder="e.g. Agriculture, transport, education..."
                value={customBusinessType}
                onChange={event => setCustomBusinessType(event.target.value)}
                maxLength={100}
                required
              />
            </div>
          )}

          <div className="onboarding-two-columns">
            <div>
              <label htmlFor="business-country">Country</label>
              <div className="onboarding-select-wrap">
                <select
                  id="business-country"
                  value={countryCode}
                  onChange={event => handleCountryChange(event.target.value)}
                  required
                >
                  {countryOptions.map(country => (
                    <option key={country.code} value={country.code}>
                      {country.name}
                    </option>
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
                onChange={event =>
                  setCurrencyCode(event.target.value.toUpperCase())
                }
                pattern="[A-Z]{3}"
                maxLength={3}
                placeholder="e.g. KES"
                required
              />
            </div>
          </div>

          <div>
            <label htmlFor="business-timezone">Business time zone</label>
            <div className="onboarding-select-wrap">
              <select
                id="business-timezone"
                value={timezone}
                onChange={event => setTimezone(event.target.value)}
                required
              >
                {countryTimeZones.length > 0 ? (
                  countryTimeZones.map(zone => (
                    <option key={zone.name} value={zone.name}>
                      {zone.name}
                    </option>
                  ))
                ) : (
                  <option value={timezone}>{timezone}</option>
                )}
              </select>
              <ChevronDown size={16} />
            </div>
            <p className="onboarding-timezone">
              Timezone suggestions are based on your selected country.
              You can choose the correct local timezone above.
            </p>
          </div>

          {error && (
            <p className="onboarding-error" role="alert">
              {error}
            </p>
          )}

          <button
            className="onboarding-submit"
            type="submit"
            disabled={
              loading ||
              !name.trim() ||
              !businessType ||
              (businessType === 'other' && !customBusinessType.trim())
            }
          >
            {loading ? 'Setting up your business...' : 'Create business workspace'}
          </button>
        </form>

        <p className="onboarding-secure">
          Your business data is private to you and the members you authorize.
        </p>
        <nav className="onboarding-utility-links" aria-label="Account resources">
          <Link to="/settings">Account settings</Link>
          <Link to="/settings/help">Help & User Guide</Link>
        </nav>
      </section>
    </main>
  )
}
