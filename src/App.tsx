
import { Route, Routes } from 'react-router-dom'
import { BarChart3, Boxes, ReceiptText, Settings, ShoppingCart } from 'lucide-react'
import Sidebar from './components/Sidebar'
import Dashboard from './pages/Dashboard'
import Placeholder from './pages/Placeholder'
import Auth from './pages/Auth'
import { useAuth } from './contexts/AuthContext'
import { isSupabaseConfigured, supabase } from './lib/Supabase'

const modules = [
  { path: '/inventory', title: 'Inventory', description: 'Add products, track stock levels and monitor purchase and selling prices.', icon: <Boxes size={25} /> },
  { path: '/sales', title: 'Sales', description: 'Record customer purchases and keep sales activity organized.', icon: <ShoppingCart size={25} /> },
  { path: '/expenses', title: 'Expenses', description: 'Record operating costs and understand where business money goes.', icon: <ReceiptText size={25} /> },
  { path: '/reports', title: 'Reports', description: 'Understand sales, stock movement and business performance.', icon: <BarChart3 size={25} /> },
  { path: '/settings', title: 'Settings', description: 'Configure your business profile, country, currency and preferences.', icon: <Settings size={25} /> },
]

export default function App() {
  const { user, loading } = useAuth()

  async function handleSignOut() {
    if (!supabase) return

    const { error } = await supabase.auth.signOut()

    if (error) {
      console.error('Sign-out failed:', error.message)
    }
  }

  if (isSupabaseConfigured && loading) {
    return <div className="auth-loading">Loading MERIDIAN...</div>
  }

  if (isSupabaseConfigured && !user) {
    return <Auth />
  }

  return (
    <div className="app-shell">
      <Sidebar />
      <main className="main-area">
        <header className="topbar">
          <span className="mobile-brand">MERIDIAN</span>
          <span className="topbar-label">Business workspace</span>
          <div className="topbar-right">
            <span className="status-pill">
              <span />
              {user ? 'Account connected' : 'Preview workspace'}
            </span>
            <span className="topbar-avatar" title={user?.email ?? 'Preview user'}>
              {user?.email?.charAt(0).toUpperCase() ?? 'U'}
            </span>
            {user && (
              <button
                className="signout-button"
                type="button"
                onClick={handleSignOut}
              >
                Sign out
              </button>
            )}
          </div>
        </header>
        <div className="page-content">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            {modules.map((module) => (
              <Route
                key={module.path}
                path={module.path}
                element={<Placeholder title={module.title} description={module.description} icon={module.icon} />}
              />
            ))}
          </Routes>
        </div>
        <footer className="app-footer">
          <span>MERIDIAN © 2026</span>
          <span>Business, in view.</span>
        </footer>
      </main>
    </div>
  )
}
