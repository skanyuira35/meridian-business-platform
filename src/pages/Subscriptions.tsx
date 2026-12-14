import { useCallback, useEffect, useState } from 'react'
import { BadgeCheck, Building2, Clock3, CreditCard, Layers3, RefreshCw, ShieldCheck, Users } from 'lucide-react'
import { supabase } from '../lib/Supabase'

interface Plan {
  id: string
  name: string
  description: string
  sort_order: number
  is_custom: boolean
}

interface Entitlement {
  plan_id: string
  entitlement_key: string
  value_type: 'number' | 'boolean' | 'text'
  numeric_value: number | null
  boolean_value: boolean | null
  text_value: string | null
  enforcement_mode: 'hard' | 'soft' | 'informational'
}

interface Addon {
  id: string
  name: string
  description: string
  category: string
  minimum_plan_id: string
  configuration: Record<string, unknown>
}

interface Subscription {
  id: string
  plan_id: string
  status: string
  is_simulated: boolean
  billing_interval: string | null
  starts_at: string
}

interface AddonRequest {
  id: string
  addon_id: string
  quantity: number
  status: string
  created_at: string
}

interface PlanRequest {
  id: string
  requested_plan_id: string
  status: string
  created_at: string
  review_note: string | null
}

interface SubscriptionEvent {
  id: string
  event_type: string
  description: string
  created_at: string
}

const entitlementLabels: Record<string, string> = {
  'businesses.max': 'Businesses',
  'team.seats_per_business': 'Staff seats per business',
  'locations.per_business': 'Locations per business',
  'transactions.monthly_per_business': 'Monthly transactions per business',
  'catalogue.active_items_per_business': 'Active catalogue items',
  'customers.per_business': 'Customers per business',
  'suppliers.per_business': 'Suppliers per business',
}

const primaryEntitlements = [
  'businesses.max',
  'team.seats_per_business',
  'locations.per_business',
  'transactions.monthly_per_business',
  'catalogue.active_items_per_business',
  'customers.per_business',
  'suppliers.per_business',
]

function displayEntitlement(item: Entitlement | undefined) {
  if (!item) return '—'
  if (item.value_type === 'number') {
    const value = Number(item.numeric_value ?? 0).toLocaleString()
    return item.enforcement_mode === 'soft' ? `${value} (soft limit)` : value
  }
  if (item.value_type === 'boolean') return item.boolean_value ? 'Included' : 'Not included'
  if (item.text_value === 'unlimited') return 'Unlimited'
  if (item.text_value === 'custom') return 'Custom'
  return item.text_value ?? '—'
}

function formatDate(value: string) {
  return new Date(value).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}

function statusLabel(value: string) {
  return value.replaceAll('_', ' ').replace(/\b\w/g, letter => letter.toUpperCase())
}

export default function Subscriptions() {
  const [billingAccountId, setBillingAccountId] = useState('')
  const [subscription, setSubscription] = useState<Subscription | null>(null)
  const [plans, setPlans] = useState<Plan[]>([])
  const [entitlements, setEntitlements] = useState<Entitlement[]>([])
  const [addons, setAddons] = useState<Addon[]>([])
  const [addonRequests, setAddonRequests] = useState<AddonRequest[]>([])
  const [planRequests, setPlanRequests] = useState<PlanRequest[]>([])
  const [events, setEvents] = useState<SubscriptionEvent[]>([])
  const [businessCount, setBusinessCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadData = useCallback(async () => {
    if (!supabase) {
      setError('The SKM database connection is unavailable.')
      setLoading(false)
      return
    }

    setLoading(true)
    setError('')

    const { data: accountId, error: accountError } = await supabase.rpc('ensure_billing_account')
    if (accountError || !accountId) {
      setError(accountError?.message || 'Could not prepare your billing account.')
      setLoading(false)
      return
    }

    const id = String(accountId)
    setBillingAccountId(id)

    const [businessResult, subscriptionResult, plansResult, entitlementResult, addonResult] = await Promise.all([
      supabase.from('billing_account_businesses').select('business_id').eq('billing_account_id', id),
      supabase.from('subscriptions').select('id,plan_id,status,is_simulated,billing_interval,starts_at')
        .eq('billing_account_id', id).in('status', ['trialing', 'active', 'past_due', 'suspended'])
        .order('created_at', { ascending: false }).limit(1).maybeSingle(),
      supabase.from('subscription_plans').select('id,name,description,sort_order,is_custom').eq('is_active', true).order('sort_order'),
      supabase.from('plan_entitlements').select('plan_id,entitlement_key,value_type,numeric_value,boolean_value,text_value,enforcement_mode'),
      supabase.from('addon_catalog').select('id,name,description,category,minimum_plan_id,configuration').eq('is_active', true),
    ])

    const failed = [businessResult.error, subscriptionResult.error, plansResult.error, entitlementResult.error, addonResult.error].find(Boolean)
    if (failed) {
      setError(failed.message)
      setLoading(false)
      return
    }

    const currentSubscription = subscriptionResult.data as Subscription | null
    setBusinessCount(businessResult.data?.length ?? 0)
    setSubscription(currentSubscription)
    setPlans((plansResult.data ?? []) as Plan[])
    setEntitlements((entitlementResult.data ?? []) as Entitlement[])
    setAddons((addonResult.data ?? []) as Addon[])

    if (currentSubscription) {
      const [addonRequestResult, planRequestResult, eventResult] = await Promise.all([
        supabase.from('subscription_addons').select('id,addon_id,quantity,status,created_at')
          .eq('subscription_id', currentSubscription.id).order('created_at', { ascending: false }),
        supabase.from('subscription_change_requests').select('id,requested_plan_id,status,created_at,review_note')
          .eq('billing_account_id', id).order('created_at', { ascending: false }),
        supabase.from('subscription_events').select('id,event_type,description,created_at')
          .eq('billing_account_id', id).order('created_at', { ascending: false }).limit(8),
      ])
      const secondaryError = addonRequestResult.error || planRequestResult.error || eventResult.error
      if (secondaryError) setError(secondaryError.message)
      setAddonRequests((addonRequestResult.data ?? []) as AddonRequest[])
      setPlanRequests((planRequestResult.data ?? []) as PlanRequest[])
      setEvents((eventResult.data ?? []) as SubscriptionEvent[])
    } else {
      setAddonRequests([])
      setPlanRequests([])
      setEvents([])
    }

    setLoading(false)
  }, [])

  useEffect(() => {
    void loadData()
  }, [loadData])

  const currentPlan = plans.find(plan => plan.id === subscription?.plan_id)
  const currentRank = currentPlan?.sort_order ?? 0
  const currentEntitlements = entitlements.filter(item => item.plan_id === subscription?.plan_id)
  const currentEntitlementMap = new Map(currentEntitlements.map(item => [item.entitlement_key, item]))
  const pendingPlanRequest = planRequests.find(request => request.status === 'pending_approval')

  async function requestPlanChange(planId: string) {
    if (!supabase || !billingAccountId) return
    setSaving(true)
    setError('')
    setNotice('')
    const { error: requestError } = await supabase.rpc('request_subscription_plan_change', {
      p_billing_account_id: billingAccountId,
      p_requested_plan_id: planId,
    })
    if (requestError) setError(requestError.message)
    else setNotice('Your plan change request has been submitted for approval. Your current plan remains active until it is approved.')
    await loadData()
    setSaving(false)
  }

  async function requestAddon(addonId: string) {
    if (!supabase || !billingAccountId) return
    setSaving(true)
    setError('')
    setNotice('')
    const { error: requestError } = await supabase.rpc('request_subscription_addon', {
      p_billing_account_id: billingAccountId,
      p_addon_id: addonId,
      p_quantity: 1,
    })
    if (requestError) setError(requestError.message)
    else setNotice('Your add-on request has been submitted for approval. It will not activate until approved.')
    await loadData()
    setSaving(false)
  }

  if (loading) {
    return <div className="subscription-loading"><RefreshCw size={18} /> Loading subscription details…</div>
  }

  if (error && !subscription && !currentPlan) {
    return (
      <section className="subscriptions-page">
        <div className="subscription-heading"><div><p className="eyebrow">ACCOUNT & BILLING</p><h1>Subscriptions & add-ons</h1><p>Manage your plan, capacity and optional features.</p></div></div>
        <div className="subscription-message subscription-error">{error}</div>
        <button className="subscription-secondary-button" type="button" onClick={() => void loadData()}><RefreshCw size={15} /> Try again</button>
      </section>
    )
  }

  return (
    <section className="subscriptions-page">
      <div className="subscription-heading">
        <div>
          <p className="eyebrow">ACCOUNT & BILLING</p>
          <h1>Subscriptions & add-ons</h1>
          <p>Manage your SKM plan, business coverage and optional capacity.</p>
        </div>
        <button className="subscription-secondary-button" type="button" onClick={() => void loadData()} disabled={saving}>
          <RefreshCw size={15} /> Refresh
        </button>
      </div>

      {error && <div className="subscription-message subscription-error">{error}</div>}
      {notice && <div className="subscription-message subscription-notice"><BadgeCheck size={16} /> {notice}</div>}

      <div className="subscription-current">
        <div className="subscription-current-icon"><CreditCard size={22} /></div>
        <div className="subscription-current-copy">
          <span>CURRENT PLAN</span>
          <h2>{currentPlan?.name ?? 'No active plan'}</h2>
          <p>{currentPlan?.description ?? 'A subscription plan has not been assigned.'}</p>
        </div>
        <div className="subscription-current-status">
          <span className={subscription?.status === 'active' ? 'subscription-status-active' : 'subscription-status-neutral'}>{statusLabel(subscription?.status ?? 'not active')}</span>
          <small>{subscription?.is_simulated ? 'Simulated subscription · No payment collected' : 'Payment-linked subscription'}</small>
        </div>
      </div>

      <div className="subscription-stats">
        <div><Building2 size={18} /><span>Covered businesses</span><strong>{businessCount}</strong></div>
        <div><Users size={18} /><span>Included staff seats</span><strong>{displayEntitlement(currentEntitlementMap.get('team.seats_per_business'))}</strong></div>
        <div><Layers3 size={18} /><span>Active catalogue limit</span><strong>{displayEntitlement(currentEntitlementMap.get('catalogue.active_items_per_business'))}</strong></div>
        <div><ShieldCheck size={18} /><span>Billing mode</span><strong>Approval required</strong></div>
      </div>

      <section className="subscription-section">
        <div className="subscription-section-heading">
          <div><h2>Choose a plan</h2><p>Plan changes are requests only. Your current plan stays active until approval.</p></div>
        </div>
        <div className="subscription-plan-grid">
          {plans.map(plan => {
            const planEntitlements = entitlements.filter(item => item.plan_id === plan.id)
            const entitlementMap = new Map(planEntitlements.map(item => [item.entitlement_key, item]))
            const isCurrent = plan.id === subscription?.plan_id
            return (
              <article className={`subscription-plan-card${isCurrent ? ' is-current' : ''}`} key={plan.id}>
                <div className="subscription-plan-top">
                  <div><h3>{plan.name}</h3><p>{plan.description}</p></div>
                  {isCurrent && <span className="subscription-current-tag">Current</span>}
                </div>
                <div className="subscription-plan-limits">
                  {primaryEntitlements.map(key => (
                    <div key={key}><span>{entitlementLabels[key]}</span><strong>{displayEntitlement(entitlementMap.get(key))}</strong></div>
                  ))}
                </div>
                {isCurrent ? (
                  <button className="subscription-plan-button current" type="button" disabled>Current plan</button>
                ) : (
                  <button className="subscription-plan-button" type="button" disabled={saving || Boolean(pendingPlanRequest)} onClick={() => void requestPlanChange(plan.id)}>
                    {pendingPlanRequest ? 'Request pending approval' : `Request ${plan.name}`}
                  </button>
                )}
              </article>
            )
          })}
        </div>
        {pendingPlanRequest && (
          <p className="subscription-pending-note"><Clock3 size={15} /> A request to move to {plans.find(plan => plan.id === pendingPlanRequest.requested_plan_id)?.name ?? pendingPlanRequest.requested_plan_id} is awaiting approval.</p>
        )}
      </section>

      <section className="subscription-section">
        <div className="subscription-section-heading">
          <div><h2>Available add-ons</h2><p>Optional capacity and features. Every request requires approval before activation.</p></div>
        </div>
        <div className="subscription-addon-grid">
          {addons.map(addon => {
            const minimumPlan = plans.find(plan => plan.id === addon.minimum_plan_id)
            const eligible = currentRank >= (minimumPlan?.sort_order ?? 99)
            const included = (addon.id === 'advanced_analytics' || addon.id === 'premium_support') && currentRank >= 3
            const existingRequest = addonRequests.find(request => request.addon_id === addon.id && ['pending_approval','active'].includes(request.status))
            return (
              <article className="subscription-addon-card" key={addon.id}>
                <div className="subscription-addon-icon"><Layers3 size={18} /></div>
                <div className="subscription-addon-copy"><h3>{addon.name}</h3><p>{addon.description}</p><small>{included ? 'Included with your current plan' : `Available from ${minimumPlan?.name ?? 'eligible plans'}`}</small></div>
                {included ? (
                  <span className="subscription-addon-included"><BadgeCheck size={14} /> Included</span>
                ) : existingRequest ? (
                  <span className="subscription-addon-status">{statusLabel(existingRequest.status)}</span>
                ) : (
                  <button className="subscription-addon-button" type="button" disabled={saving || !eligible} onClick={() => void requestAddon(addon.id)}>
                    {eligible ? 'Request add-on' : `Requires ${minimumPlan?.name ?? 'higher plan'}`}
                  </button>
                )}
              </article>
            )
          })}
        </div>
      </section>

      <section className="subscription-section">
        <div className="subscription-section-heading"><div><h2>Request history</h2><p>Recent plan and add-on activity for this billing account.</p></div></div>
        <div className="subscription-history">
          {planRequests.length === 0 && addonRequests.length === 0 && events.length === 0 ? (
            <div className="subscription-empty">No subscription requests or activity yet.</div>
          ) : (
            <>
              {planRequests.map(request => (
                <div className="subscription-history-row" key={request.id}>
                  <span className="subscription-history-icon"><CreditCard size={15} /></span>
                  <div><strong>Plan change to {plans.find(plan => plan.id === request.requested_plan_id)?.name ?? request.requested_plan_id}</strong><small>{formatDate(request.created_at)}</small></div>
                  <span className="subscription-history-status">{statusLabel(request.status)}</span>
                </div>
              ))}
              {addonRequests.map(request => (
                <div className="subscription-history-row" key={request.id}>
                  <span className="subscription-history-icon"><Layers3 size={15} /></span>
                  <div><strong>{addons.find(addon => addon.id === request.addon_id)?.name ?? request.addon_id} · Qty {request.quantity}</strong><small>{formatDate(request.created_at)}</small></div>
                  <span className="subscription-history-status">{statusLabel(request.status)}</span>
                </div>
              ))}
              {events.slice(0, 5).map(event => (
                <div className="subscription-history-row" key={event.id}>
                  <span className="subscription-history-icon"><Clock3 size={15} /></span>
                  <div><strong>{event.description}</strong><small>{formatDate(event.created_at)}</small></div>
                  <span className="subscription-history-status">{statusLabel(event.event_type)}</span>
                </div>
              ))}
            </>
          )}
        </div>
      </section>
      <p className="subscription-footnote">SKM is currently using simulated subscription management. No card details are collected and no payment is taken. Payment integrations and final pricing will be added in a later stage.</p>
    </section>
  )
}
