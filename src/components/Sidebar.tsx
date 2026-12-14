
import { NavLink } from 'react-router-dom'
import {
  BarChart3,
  Banknote,
  Boxes,
  ClipboardList,
  CreditCard,
  LayoutDashboard,
  Landmark,
  Package,
  ReceiptText,
  Settings,
  ShoppingBasket,
  ShoppingCart,
  Store,
  Users,
  Wallet,
} from 'lucide-react'

const links = [
  { to: '/', label: 'Overview', icon: LayoutDashboard },
  { to: '/catalogue', label: 'Products & Services', icon: Package },
  { to: '/customers-suppliers', label: 'Customers & Suppliers', icon: Users },
  { to: '/inventory', label: 'Inventory', icon: Boxes },
  { to: '/purchases', label: 'Purchases & Plans', icon: ShoppingBasket },
  { to: '/purchase-orders', label: 'Purchase Orders', icon: ClipboardList },
  { to: '/sales', label: 'Sales', icon: ShoppingCart },
  { to: '/customer-accounts', label: 'Customer Accounts', icon: Wallet },
  { to: '/supplier-accounts', label: 'Supplier Accounts', icon: Landmark },
  { to: '/cash-management', label: 'Bank & Cash', icon: Banknote },
  { to: '/expenses', label: 'Expenses', icon: ReceiptText },
  { to: '/reports', label: 'Reports', icon: BarChart3 },
  { to: '/team', label: 'Team', icon: Users },
  { to: '/subscriptions', label: 'Subscriptions', icon: CreditCard },
  { to: '/settings', label: 'Settings', icon: Settings },
]

export default function Sidebar({ mobileOpen, onNavigate, businessName }: { mobileOpen: boolean; onNavigate: () => void; businessName?: string }) {
  return (
    <aside className={`sidebar${mobileOpen ? " is-open" : ""}`}>
      <div className="brand">
        <span className="brand-mark">
          <Store size={19} />
        </span>
        <span>SKM</span>
      </div>

      <div className="workspace-label">WORKSPACE</div>

      <div className="business-switcher">
        <span className="business-avatar">N</span>
        <span>
          <strong>{businessName || 'Workspace setup'}</strong>
          <small>{businessName ? 'Business workspace' : 'No business selected'}</small>
        </span>
        <span className="switcher-caret">⌄</span>
      </div>

      <nav className="nav-list" aria-label="Main navigation">
        {links.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            onClick={onNavigate}
            className={({ isActive }) =>
              `nav-link${isActive ? ' active' : ''}`
            }
          >
            <Icon size={18} strokeWidth={1.8} />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>

      <div className="sidebar-bottom">
        <div className="help-card">
          <strong>Make better business decisions.</strong>
          <p>Your numbers, organized in one place.</p>
        </div>

        <div className="profile-row">
          <span className="profile-avatar">U</span>
          <span>
            <strong>Business owner</strong>
            <small>Free workspace</small>
          </span>
        </div>
      </div>
    </aside>
  )
          }
