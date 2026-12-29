import { useCallback, useEffect, useState } from 'react'
import {
  ArrowUpRight,
  Boxes,
  ClipboardList,
  CreditCard,
  PackagePlus,
  RefreshCw,
  ShoppingBag,
  ShoppingCart,
  Wallet,
  Users,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import StatCard from '../components/StatCard'
import { supabase } from '../lib/Supabase'

interface Business {
  id: string
  name: string
  currency_code: string
  timezone: string
}

interface Sale {
  id: string
  sale_number: string
  sale_date: string
  total_minor: number | string
  subtotal_minor?: number | string
  discount_minor?: number | string
  status: string
}

interface Expense {
  amount_minor: number | string
}

interface DashboardReturn {
  subtotal_minor: number | string
  discount_minor: number | string
}

interface StockRow {
  catalog_item_id: string
  quantity_on_hand: number | string
}

function dateKeyInTimezone(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone || 'UTC',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date)
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]))
  return `${values.year}-${values.month}-${values.day}`
}

function addDays(dateKey: string, days: number) {
  const date = new Date(dateKey + 'T00:00:00Z')
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

function formatMoney(value: number, currency: string) {
  try {
    const digits = new Intl.NumberFormat('en', {
      style: 'currency',
      currency,
    }).resolvedOptions().maximumFractionDigits ?? 2
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(value / 10 ** digits)
  } catch {
    return `${currency} ${(value / 100).toFixed(2)}`
  }
}

function formatSaleDate(value: string, timezone: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: timezone || 'UTC',
  }).format(date)
}

export default function Dashboard({ business }: { business?: Business | null }) {
  const [todaySales, setTodaySales] = useState<Sale[]>([])
  const [todayReturns, setTodayReturns] = useState(0)
  const [todayReturnCount, setTodayReturnCount] = useState(0)
  const [recentSales, setRecentSales] = useState<Sale[]>([])
  const [monthlyExpenses, setMonthlyExpenses] = useState(0)
  const [stockRows, setStockRows] = useState<StockRow[]>([])
  const [loading, setLoading] = useState(Boolean(business))
  const [error, setError] = useState('')

  const currency = business?.currency_code || 'KES'
  const timezone = business?.timezone || 'Africa/Nairobi'

  const loadDashboard = useCallback(async () => {
    if (!supabase || !business) {
      setLoading(false)
      return
    }

    setLoading(true)
    setError('')

    const today = dateKeyInTimezone(new Date(), timezone)
    const tomorrow = addDays(today, 1)
    const monthStart = today.slice(0, 7) + '-01'

    const [todayResult, recentResult, expensesResult, stockResult, returnsResult] = await Promise.all([
      supabase
        .from('sales')
        .select('id, sale_number, sale_date, total_minor, subtotal_minor, discount_minor, status')
        .eq('business_id', business.id)
        .eq('status', 'completed')
        .gte('sale_date', today + 'T00:00:00')
        .lt('sale_date', tomorrow + 'T00:00:00')
        .order('sale_date', { ascending: false }),

      supabase
        .from('sales')
        .select('id, sale_number, sale_date, total_minor, status')
        .eq('business_id', business.id)
        .eq('status', 'completed')
        .order('created_at', { ascending: false })
        .limit(5),

      supabase
        .from('business_expenses')
        .select('amount_minor')
        .eq('business_id', business.id)
        .gte('expense_date', monthStart),

      supabase
        .from('business_inventory_summary')
        .select('catalog_item_id, quantity_on_hand')
        .eq('business_id', business.id),

      supabase
        .from('sales_returns')
        .select('subtotal_minor, discount_minor')
        .eq('business_id', business.id)
        .eq('status', 'completed')
        .gte('processed_at', today + 'T00:00:00')
        .lt('processed_at', tomorrow + 'T00:00:00'),
    ])

    const firstError =
      todayResult.error ||
      recentResult.error ||
      expensesResult.error ||
      stockResult.error ||
      returnsResult.error

    if (firstError) {
      setError(firstError.message)
    } else {
      setTodaySales((todayResult.data ?? []) as Sale[])
      const todayReturnRows = (returnsResult.data ?? []) as DashboardReturn[]
      setTodayReturns(todayReturnRows.reduce((sum, item) => sum + Number(item.subtotal_minor) - Number(item.discount_minor), 0))
      setTodayReturnCount(todayReturnRows.length)
      setRecentSales((recentResult.data ?? []) as Sale[])
      setMonthlyExpenses(
        (expensesResult.data ?? []).reduce(
          (sum, expense) => sum + Number((expense as Expense).amount_minor),
          0,
        ),
      )
      setStockRows((stockResult.data ?? []) as StockRow[])
    }

    setLoading(false)
  }, [business?.id, timezone])

  useEffect(() => {
    void loadDashboard()
  }, [loadDashboard])

  const todayGrossSales = todaySales.reduce(
    (sum, sale) => sum + Number(sale.subtotal_minor ?? sale.total_minor) - Number(sale.discount_minor ?? 0),
    0,
  )
  const todayRevenue = todayGrossSales - todayReturns
  const productsInStock = new Set(
    stockRows
      .filter(item => Number(item.quantity_on_hand) > 0)
      .map(item => item.catalog_item_id),
  ).size
  const totalUnitsInStock = stockRows.reduce(
    (sum, item) => sum + Number(item.quantity_on_hand),
    0,
  )

  return <>
    <div className="page-heading">
      <div>
        <p className="eyebrow">BUSINESS AT A GLANCE</p>
        <h1>Good day 👋</h1>
        <p className="page-subtitle">
          {business ? `Here is what is happening at ${business.name}.` : 'Your business workspace at a glance.'}
        </p>
      </div>
      <div className="dashboard-actions flex items-center gap-2">
        {business && (
          <button
            type="button"
            onClick={() => void loadDashboard()}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
          >
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
            Refresh
          </button>
        )}
        <Link className="primary-button" to="/sales"><ShoppingBag size={17}/> Record a sale</Link>
      </div>
    </div>

    {error && (
      <div role="alert" className="mb-5 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
        Could not load dashboard data: {error}
      </div>
    )}

    <section className="stats-grid dashboard-stats" aria-label="Business summary">
      <StatCard label="Today's net sales" value={loading ? 'Loading…' : formatMoney(todayRevenue, currency)} note={loading ? 'Updating figures' : todaySales.length + ' sales less ' + todayReturnCount + ' returns today'} icon={<CreditCard size={18}/>} tone="blue" />
      <StatCard label="Monthly expenses" value={loading ? 'Loading…' : formatMoney(monthlyExpenses, currency)} note="Recorded this month" icon={<Wallet size={18}/>} tone="amber" />
      <StatCard label="Products in stock" value={loading ? '…' : String(productsInStock)} note={loading ? 'Updating stock' : `${totalUnitsInStock} total units on hand`} icon={<Boxes size={18}/>} tone="blue" />
      <StatCard label="Recent sales" value={loading ? '…' : String(recentSales.length)} note="Latest completed transactions shown below" icon={<ShoppingBag size={18}/>} tone="green" />
    </section>

    <section className="content-grid dashboard-content">
      <article className="panel activity-panel">
        <div className="panel-heading">
          <div><h2>Recent sales</h2><p>Latest completed transactions from your business.</p></div>
          <Link className="text-button" to="/sales">View sales <ArrowUpRight size={15}/></Link>
        </div>
        {loading ? (
          <div className="empty-state"><RefreshCw className="animate-spin" size={22}/><p>Loading recent sales…</p></div>
        ) : recentSales.length === 0 ? (
          <div className="empty-state">
            <span className="empty-icon"><ShoppingBag size={23}/></span>
            <strong>No completed sales yet</strong>
            <p>Once you complete a sale, it will appear here.</p>
            <Link className="outline-button" to="/sales">Explore sales <ArrowUpRight size={15}/></Link>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {recentSales.map(sale => (
              <div key={sale.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <strong className="text-sm text-slate-800">{sale.sale_number}</strong>
                  <p className="text-xs text-slate-500">{formatSaleDate(sale.sale_date, timezone)}</p>
                </div>
                <strong className="text-sm text-slate-900">{formatMoney(Number(sale.total_minor), currency)}</strong>
              </div>
            ))}
          </div>
        )}
      </article>

      <article className="panel quick-panel">
        <div className="panel-heading">
          <div><h2>Quick actions</h2><p>Common tasks, one tap away.</p></div>
        </div>
        <div className="quick-actions">
          <Link to="/catalogue" className="quick-action">
            <span className="quick-icon purple"><PackagePlus size={18}/></span>
            <span><strong>Add a product or service</strong><small>Manage your business catalogue</small></span>
            <ArrowUpRight size={16}/>
          </Link>
          <Link to="/customers-suppliers" className="quick-action">
            <span className="quick-icon purple"><Users size={18}/></span>
            <span><strong>Manage customers & suppliers</strong><small>Keep your business contacts organized</small></span>
            <ArrowUpRight size={16}/>
          </Link>
          <Link to="/inventory" className="quick-action">
            <span className="quick-icon green"><Boxes size={18}/></span>
            <span><strong>Manage inventory</strong><small>Monitor stock and stock movements</small></span>
            <ArrowUpRight size={16}/>
          </Link>
          <Link to="/purchases" className="quick-action">
            <span className="quick-icon purple"><ShoppingCart size={18}/></span>
            <span><strong>Purchases & Plans</strong><small>Plan purchases and manage supplier orders</small></span>
            <ArrowUpRight size={16}/>
          </Link>
          <Link to="/sales" className="quick-action">
            <span className="quick-icon green"><ShoppingBag size={18}/></span>
            <span><strong>Record a sale</strong><small>Track a customer purchase</small></span>
            <ArrowUpRight size={16}/>
          </Link>
          <Link to="/expenses" className="quick-action">
            <span className="quick-icon amber"><ClipboardList size={18}/></span>
            <span><strong>Add an expense</strong><small>Keep business costs visible</small></span>
            <ArrowUpRight size={16}/>
          </Link>
        </div>
      </article>
    </section>

    <div className="foundation-note">
      <span className="note-dot"/>
      <span><strong>Live business data.</strong> Figures are loaded from your business records and reflect the selected business workspace.</span>
    </div>
  </>
}
