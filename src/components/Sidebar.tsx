
import { NavLink } from 'react-router-dom'
import { Plus } from 'lucide-react'
import {
  BarChart3,
  ArrowLeftRight,
  Activity,
  BookOpen,
  Banknote,
  Boxes,
  ClipboardList,
  CreditCard,
  LayoutDashboard,
  Landmark,
  MapPin,
  Package,
  ReceiptText,
  RotateCcw,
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
  { to: '/returns', label: 'Returns & Credit Notes', icon: RotateCcw },
  { to: '/customer-accounts', label: 'Customer Accounts', icon: Wallet },
  { to: '/supplier-accounts', label: 'Supplier Accounts', icon: Landmark },
  { to: '/cash-management', label: 'Bank & Cash', icon: Banknote },
  { to: '/expenses', label: 'Expenses', icon: ReceiptText },
  { to: '/reports', label: 'Reports', icon: BarChart3 },
  { to: '/locations', label: 'Locations', icon: MapPin },
  { to: '/stock-transfers', label: 'Stock Transfers', icon: ArrowLeftRight },
  { to: '/team', label: 'Team', icon: Users },
  { to: '/activity-history', label: 'Activity history', icon: Activity },
  { to: '/subscriptions', label: 'Subscriptions', icon: CreditCard },
  { to: '/settings', label: 'Settings', icon: Settings },
  { to: '/settings/help', label: 'Help & User Guide', icon: BookOpen },
]

interface BusinessOption { id: string; name: string }
interface SidebarProps {
  mobileOpen: boolean; onNavigate: () => void
  businesses: BusinessOption[]; currentBusinessId?: string; businessLimit: number | null
  onBusinessSelect: (businessId: string) => void; onAddBusiness: () => void
}

export default function Sidebar({ mobileOpen, onNavigate, businesses, currentBusinessId, businessLimit, onBusinessSelect, onAddBusiness }: SidebarProps) {
  const limitReached = businessLimit !== null && businesses.length >= businessLimit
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
        <span className="business-avatar"><Store size={16} /></span>
        <span className="business-switcher-select-wrap">
          <strong>ACTIVE BUSINESS</strong>
          <select aria-label="Switch business" value={currentBusinessId ?? ''} onChange={event => onBusinessSelect(event.target.value)} disabled={businesses.length < 2}>
            {businesses.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            {businesses.length === 0 && <option value="">No business selected</option>}
          </select>
          <small>{businesses.length} {businesses.length === 1 ? 'business' : 'businesses'} · {businessLimit === null ? 'Capacity managed by plan' : 'limit ' + businessLimit}</small>
        </span>
      </div>
      <button className="business-add-button" type="button" onClick={onAddBusiness} disabled={limitReached}>
        <Plus size={15} /><span>{limitReached ? 'Business limit reached' : 'Add another business'}</span>
      </button>
      {limitReached && <p className="business-capacity-note">Your current plan includes {businessLimit} {businessLimit === 1 ? 'business' : 'businesses'}. Review your plan under Subscriptions to increase capacity.</p>}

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
        <p className="sidebar-brand-note">Business, in view.</p>
      </div>
    </aside>
  )
          }
