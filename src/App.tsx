
import { useCallback, useEffect, useState } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import {
  BarChart3,
  Boxes,
  CreditCard,
  Landmark,
  ReceiptText,
  Menu,
  X,
  ShoppingCart,
  Users,
  Store,
} from 'lucide-react'

import Sidebar from './components/Sidebar'
import Dashboard from './pages/Dashboard'
import Catalogue from './pages/Catalogue'
import CustomersSuppliers from './pages/CustomersSuppliers'
import CustomerAccounts from './pages/CustomerAccounts'
import SupplierAccounts from './pages/SupplierAccounts'
import CashManagement from './pages/CashManagement'
import Inventory from './pages/Inventory'
import Purchases from './pages/Purchases'
import PurchaseOrders from './pages/PurchaseOrders'
import Placeholder from './pages/Placeholder'
import Sales from './pages/Sales'
import Returns from './pages/Returns'
import Reports from './pages/Reports'
import Expenses from './pages/Expenses'
import TeamManagement from './pages/TeamManagement'
import Subscriptions from './pages/Subscriptions'
import HelpGuide from './pages/HelpGuide'
import SettingsPage from './pages/Settings'
import Locations from './pages/Locations'
import StockTransfers from './pages/StockTransfers'
import AuditHistory from './pages/AuditHistory'
import { LocationProvider } from './contexts/LocationContext'
import LocationSwitcher from './components/LocationSwitcher'
import Auth from './pages/Auth'
import BusinessOnboarding from './pages/BusinessOnboarding'
import { useAuth } from './contexts/AuthContext'
import { isSupabaseConfigured, supabase } from './lib/Supabase'

interface CurrentBusiness {
  id: string
  name: string
  business_type: string
  country_code: string
  currency_code: string
  timezone: string
}

const modules = [
  {
    path: '/sales',
    title: 'Sales',
    description: 'Record customer purchases and keep sales activity organized.',
    icon: <ShoppingCart size={25} />,
  },
  {
    path: '/expenses',
    title: 'Expenses',
    description: 'Record operating costs and understand where business money goes.',
    icon: <ReceiptText size={25} />,
  },
  {
    path: '/reports',
    title: 'Reports',
    description: 'Understand sales, stock movement and business performance.',
    icon: <BarChart3 size={25} />,
  },
]

export default function App() {
  const { user, loading } = useAuth()
  const location = useLocation()
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)

  useEffect(() => {
    setMobileMenuOpen(false)
  }, [location.pathname])

  useEffect(() => {
    if (!mobileMenuOpen) return
    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') setMobileMenuOpen(false)
    }
    window.addEventListener('keydown', handleEscape)
    return () => window.removeEventListener('keydown', handleEscape)
  }, [mobileMenuOpen])

  const [business, setBusiness] = useState<CurrentBusiness | null>(null)
  const [businesses, setBusinesses] = useState<CurrentBusiness[]>([])
  const [businessLimit, setBusinessLimit] = useState<number | null>(null)
  const [isAddingBusiness, setIsAddingBusiness] = useState(false)
  const [businessLoading, setBusinessLoading] = useState(false)
  const [businessError, setBusinessError] = useState('')
  const [invitationToken, setInvitationToken] = useState(() => {
    const urlToken = new URLSearchParams(window.location.search).get('invite')
    if (urlToken) {
      window.sessionStorage.setItem('skm_pending_invitation_token', urlToken)
      return urlToken
    }
    return window.sessionStorage.getItem('skm_pending_invitation_token') ?? ''
  })
  const [invitationLoading, setInvitationLoading] = useState(false)
  const [invitationError, setInvitationError] = useState('')

  const loadBusiness = useCallback(async (preferredBusinessId?: string) => {
    if (!supabase || !user) return

    setBusinessLoading(true)
    setBusinessError('')

    const { data, error } = await supabase
      .from('businesses')
      .select('id, name, business_type, country_code, currency_code, timezone')
      .order('created_at', { ascending: true })

    if (error) {
      setBusinessError(error.message)
      setBusiness(null)
      setBusinesses([])
      setBusinessLoading(false)
      return
    }

    const availableBusinesses = (data ?? []) as CurrentBusiness[]
    setBusinesses(availableBusinesses)
    const savedBusinessId = window.localStorage.getItem('skm_selected_business_' + user.id)
    const selectedBusiness = availableBusinesses.find(item => item.id === preferredBusinessId)
      ?? availableBusinesses.find(item => item.id === savedBusinessId)
      ?? availableBusinesses[0]
      ?? null
    setBusiness(selectedBusiness)
    if (selectedBusiness) window.localStorage.setItem('skm_selected_business_' + user.id, selectedBusiness.id)

    // Read the active plan's hard business capacity for clear workspace guidance.
    const { data: accountId } = await supabase.rpc('ensure_billing_account')
    if (accountId) {
      const { data: activeSubscription } = await supabase
        .from('subscriptions').select('plan_id')
        .eq('billing_account_id', String(accountId))
        .in('status', ['trialing', 'active', 'past_due', 'suspended'])
        .order('created_at', { ascending: false }).limit(1).maybeSingle()
      if (activeSubscription?.plan_id) {
        const { data: capacity } = await supabase
          .from('plan_entitlements').select('value_type,numeric_value,enforcement_mode')
          .eq('plan_id', activeSubscription.plan_id)
          .eq('entitlement_key', 'businesses.max').maybeSingle()
        setBusinessLimit(capacity?.value_type === 'number' && capacity.enforcement_mode === 'hard' && capacity.numeric_value !== null ? Number(capacity.numeric_value) : null)
      } else setBusinessLimit(null)
    } else setBusinessLimit(null)

    setBusinessLoading(false)
  }, [user])

  useEffect(() => {
    if (!isSupabaseConfigured || !user || invitationToken) {
      if (!user) setBusiness(null)
      setBusinessLoading(false)
      setBusinessError('')
      return
    }

    void loadBusiness()
  }, [user, loadBusiness, invitationToken])

  useEffect(() => {
    if (!isSupabaseConfigured || !user || !invitationToken || !supabase) return
    const client = supabase as NonNullable<typeof supabase>

    let active = true

    async function acceptInvitation() {
      setInvitationLoading(true)
      setInvitationError('')

      const { data: acceptedBusinessId, error } = await client.rpc('accept_business_invitation', {
        p_token: invitationToken,
      })

      if (!active) return

      if (error) {
        setInvitationError(error.message)
      } else {
        window.history.replaceState({}, '', window.location.pathname)
        window.sessionStorage.removeItem('skm_pending_invitation_token')
        setInvitationToken('')
        await loadBusiness(typeof acceptedBusinessId === 'string' ? acceptedBusinessId : undefined)
      }

      if (active) setInvitationLoading(false)
    }

    void acceptInvitation()

    return () => {
      active = false
    }
  }, [user, invitationToken, loadBusiness])

  function handleBusinessSelect(businessId: string) {
    const selected = businesses.find(item => item.id === businessId)
    if (!selected || !user) return
    setBusiness(selected)
    window.localStorage.setItem('skm_selected_business_' + user.id, selected.id)
  }

  async function handleSignOut() {
    if (!supabase) return

    const { error } = await supabase.auth.signOut()

    if (error) {
      console.error('Sign-out failed:', error.message)
    }
  }

  if (isSupabaseConfigured && loading) {
    return <div className="auth-loading">Loading Sena Krest Maven...</div>
  }

  if (isSupabaseConfigured && !user) {
    return <Auth />
  }

  if (isSupabaseConfigured && user && invitationLoading) {
    return <div className="auth-loading">Accepting your business invitation...</div>
  }

  if (isSupabaseConfigured && user && invitationError) {
    return (
      <main className="business-check-error">
        <h1>We couldn't accept this invitation.</h1>
        <p>{invitationError}</p>
        <p>Check that you are signed in with the email address the invitation was sent to. If it has expired, ask the business owner for a new link.</p>
        <button type="button" onClick={handleSignOut}>Sign out and switch account</button>
      </main>
    )
  }

  if (isSupabaseConfigured && user && businessLoading) {
    return (
      <div className="auth-loading">
        Preparing your business workspace...
      </div>
    )
  }

  if (isSupabaseConfigured && user && businessError) {
    return (
      <main className="business-check-error">
        <h1>We couldn't load your workspace.</h1>
        <p>{businessError}</p>
        <button type="button" onClick={() => void loadBusiness()}>
          Try again
        </button>
      </main>
    )
  }

  if (isSupabaseConfigured && user && (isAddingBusiness || (!business && !['/settings', '/settings/help', '/help'].includes(location.pathname)))) {
    return (
      <BusinessOnboarding isAdditional={isAddingBusiness} onBusinessCreated={async (createdBusinessId) => { await loadBusiness(createdBusinessId); setIsAddingBusiness(false) }} />
    )
  }

  return (
    <div className="app-shell">
      <Sidebar mobileOpen={mobileMenuOpen} onNavigate={() => setMobileMenuOpen(false)} businesses={businesses} currentBusinessId={business?.id} businessLimit={businessLimit} onBusinessSelect={handleBusinessSelect} onAddBusiness={() => { setIsAddingBusiness(true); setMobileMenuOpen(false) }} />
      {mobileMenuOpen && <button className="mobile-drawer-backdrop" type="button" aria-label="Close navigation" onClick={() => setMobileMenuOpen(false)} />}

      <main className="main-area">
        <header className="mobile-appbar">
          <button className="mobile-menu-button" type="button" aria-label={mobileMenuOpen ? 'Close navigation' : 'Open navigation'} aria-expanded={mobileMenuOpen} onClick={() => setMobileMenuOpen(value => !value)}>
            {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
          <span className="mobile-appbar-mark"><Store size={18} /></span>
          <span className="mobile-appbar-brand">SKM</span>
          <span className="mobile-appbar-context">{business?.name ?? 'Business workspace'}</span>
        </header>

        <div className="page-content">
          <LocationProvider businessId={business?.id ?? null} userId={user?.id}>
          {business && <LocationSwitcher businessName={business.name} />}
          <Routes>
            <Route path="/" element={<Dashboard business={business} />} />

            <Route path="/team" element={business ? <TeamManagement business={business} /> : <Placeholder title="Team Management" description="Invite staff and manage business access." icon={<Users size={25} />} />} />
            <Route path="/activity-history" element={business ? <AuditHistory business={business} userId={user?.id ?? ''} /> : <Placeholder title="Activity History" description="Review important business changes and team activity." icon={<ReceiptText size={25} />} />} />

            <Route path="/subscriptions" element={business ? <Subscriptions /> : <Placeholder title="Subscriptions & Add-ons" description="Manage your SKM plan, capacity and optional features." icon={<CreditCard size={25} />} />} />

            <Route path="/settings" element={<SettingsPage business={business} user={user} onSignOut={handleSignOut} />} />
            <Route path="/locations" element={business ? <Locations business={business} /> : <Placeholder title="Business Locations" description="Manage branches, stores and warehouses." icon={<Store size={25} />} />} />
            <Route path="/stock-transfers" element={business ? <StockTransfers business={business} /> : <Placeholder title="Stock Transfers" description="Move stock between business locations." icon={<Boxes size={25} />} />} />
            <Route path="/settings/help" element={<HelpGuide />} />
            <Route path="/help" element={<Navigate to="/settings/help" replace />} />

            <Route
              path="/inventory"
              element={
                business ? (
                  <Inventory business={business} />
                ) : (
                  <Placeholder
                    title="Inventory"
                    description="Track stock levels, movements and reorder levels."
                    icon={<Boxes size={25} />}
                  />
                )
              }
            />

            <Route
              path="/purchases"
              element={
                business ? (
                  <Purchases business={business} />
                ) : (
                  <Placeholder
                    title="Purchases & Plans"
                    description="Plan purchases, manage supplier orders and track incoming stock."
                    icon={<ShoppingCart size={25} />}
                  />
                )
              }
            />

            <Route
              path="/purchase-orders"
              element={
                business ? (
                  <PurchaseOrders business={business} />
                ) : (
                  <Placeholder
                    title="Purchase Orders"
                    description="Create supplier orders, manage approvals and receive delivered products into inventory."
                    icon={<ShoppingCart size={25} />}
                  />
                )
              }
            />

            <Route
              path="/catalogue"
              element={
                business ? (
                  <Catalogue business={business} />
                ) : (
                  <Placeholder
                    title="Products & Services"
                    description="Manage your business products, services, categories and prices."
                    icon={<Boxes size={25} />}
                  />
                )
              }
            />

            <Route
              path="/customers-suppliers"
              element={
                business ? (
                  <CustomersSuppliers business={business} />
                ) : (
                  <Placeholder
                    title="Customers & Suppliers"
                    description="Manage your customers, suppliers and business contacts."
                    icon={<Boxes size={25} />}
                  />
                )
              }
            />
                          <Route
              path="/customer-accounts"
              element={
                business ? (
                  <CustomerAccounts business={business} />
                ) : (
                  <Placeholder
                    title="Customer Accounts"
                    description="Track customer credit, repayments and account statements."
                    icon={<CreditCard size={25} />}
                  />
                )
              }
            />

<Route
              path="/cash-management"
              element={
                business ? (
                  <CashManagement business={business} />
                ) : (
                  <Placeholder
                    title="Bank & Cash Management"
                    description="Manage cash, bank and mobile money accounts, record transactions and transfer funds."
                    icon={<Landmark size={25} />}
                  />
                )
              }
            />

            <Route
              path="/supplier-accounts"
              element={
                business ? (
                  <SupplierAccounts business={business} />
                ) : (
                  <Placeholder
                    title="Supplier Accounts & Payables"
                    description="Track supplier invoices, outstanding bills, repayments and account statements."
                    icon={<Landmark size={25} />}
                  />
                )
              }
            />

<Route
              path="/sales"
              element={
                business ? (
                  <Sales business={business} />
                ) : (
                  <Placeholder
                    title="Sales"
                    description="Record customer purchases and keep sales activity organized."
                    icon={<ShoppingCart size={25} />}
                  />
                )
              }
            />


            <Route
              path="/returns"
              element={
                business ? (
                  <Returns business={business} />
                ) : (
                  <Placeholder
                    title="Returns, Refunds & Credit Notes"
                    description="Process returned sales, refunds and customer credit."
                    icon={<ReceiptText size={25} />}
                  />
                )
              }
            />

          {modules.map((module) => (
  module.path === '/reports' ? (
    <Route
      key={module.path}
      path={module.path}
      element={business ? <Reports business={business} /> : (
        <Placeholder
          title={module.title}
          description={module.description}
          icon={module.icon}
        />
      )}
    />
  ) : module.path === '/expenses' ? (
    <Route
      key={module.path}
      path={module.path}
      element={business ? <Expenses business={business} /> : (
        <Placeholder
          title={module.title}
          description={module.description}
          icon={module.icon}
        />
      )}
    />
  ) : (
    <Route
      key={module.path}
      path={module.path}
      element={
        <Placeholder
          title={module.title}
          description={module.description}
          icon={module.icon}
        />
      }
    />
  )
))}
          </Routes>
          </LocationProvider>
        </div>

        <footer className="app-footer">
          <span>SENA KREST MAVEN © 2026</span>
          <span>Business, in view.</span>
        </footer>
      </main>
    </div>
  )
      }
