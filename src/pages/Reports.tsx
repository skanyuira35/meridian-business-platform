
import { useEffect, useMemo, useState } from 'react'
import {
  BarChart3,
  CalendarDays,
  CreditCard,
  Package,
  RefreshCw,
  ReceiptText,
  ShoppingCart,
  TrendingUp,
  Wallet,
} from 'lucide-react'
import { supabase } from '../lib/Supabase'
import { useBusinessLocation } from '../contexts/LocationContext'

interface Business {
  id: string
  currency_code: string
}

interface Sale {
  id: string
  sale_number: string
  sale_date: string
  subtotal_minor: number
  discount_minor: number
  tax_minor: number
  total_minor: number
  amount_paid_minor: number
}

interface Purchase {
  id: string
  total_minor: number
  order_date: string
}

interface SaleLine {
  catalog_item_id: string
  item_type_snapshot: 'product' | 'service'
  quantity: number | string
}

interface SalesReturn {
  id: string
  sale_id: string
  return_number: string
  subtotal_minor: number | string
  discount_minor: number | string
  total_minor: number | string
  refunded_minor: number | string
  credit_note_id: string | null
  processed_at: string
}

interface CreditNote {
  id: string
  source_return_id: string
  issued_minor: number | string
}

interface SalePayment {
  id: string
  sale_id: string
  amount_minor: number | string
}

interface CreditRedemption {
  sale_payment_id: string
  amount_minor: number | string
}

interface ReturnMovement {
  catalog_item_id: string
  quantity: number | string
  unit_cost_minor: number | string | null
}

interface Expense {
  amount_minor: number | string
  category: string
  expense_date: string
}

interface Stock {
  quantity_on_hand: number
  average_unit_cost_minor: number | null
  catalog_item_id: string
  catalog_items:
    | { name: string; is_active: boolean }
    | { name: string; is_active: boolean }[]
    | null
}

type Period = '7' | '30' | '90'

function money(value: number, currency: string) {
  const digits = new Intl.NumberFormat('en', {
    style: 'currency',
    currency,
    }).resolvedOptions().maximumFractionDigits ?? 2

  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency,
    maximumFractionDigits: digits,
  }).format(value / 10 ** digits)
}

function dateLabel(value: string) {
  return new Date(value + 'T00:00:00').toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
  })
}

export default function Reports({ business }: { business: Business }) {
  const { selectedLocation, selectedLocationId } = useBusinessLocation()
  const [period, setPeriod] = useState<Period>('30')
  const [reportScope, setReportScope] = useState<'location' | 'business'>('location')
  const [sales, setSales] = useState<Sale[]>([])
  const [purchases, setPurchases] = useState<Purchase[]>([])
  const [stock, setStock] = useState<Stock[]>([])
  const [saleLines, setSaleLines] = useState<SaleLine[]>([])
  const [periodReturns, setPeriodReturns] = useState<SalesReturn[]>([])
  const [saleReturns, setSaleReturns] = useState<SalesReturn[]>([])
  const [creditNotes, setCreditNotes] = useState<CreditNote[]>([])
  const [salePayments, setSalePayments] = useState<SalePayment[]>([])
  const [creditRedemptions, setCreditRedemptions] = useState<CreditRedemption[]>([])
  const [returnMovements, setReturnMovements] = useState<ReturnMovement[]>([])
  const [expenses, setExpenses] = useState<Expense[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const currency = business.currency_code

  async function loadReports() {
    if (!supabase || (reportScope === 'location' && !selectedLocationId)) return

    setLoading(true)
    setError('')

    const start = new Date()
    start.setDate(start.getDate() - Number(period) + 1)
    const startDate = start.toISOString().slice(0, 10)

    let salesQuery = supabase
      .from('sales')
      .select('id, sale_number, sale_date, subtotal_minor, discount_minor, tax_minor, total_minor, amount_paid_minor')
      .eq('business_id', business.id)
      .eq('status', 'completed')
      .gte('sale_date', startDate + 'T00:00:00')
      .order('sale_date', { ascending: false })
    let stockQuery = supabase
      .from('location_inventory_stock')
      .select('catalog_item_id, quantity_on_hand, average_unit_cost_minor, catalog_items(name, is_active)')
      .eq('business_id', business.id)
    if (reportScope === 'location' && selectedLocationId) {
      salesQuery = salesQuery.eq('location_id', selectedLocationId)
      stockQuery = stockQuery.eq('location_id', selectedLocationId)
    }

    let returnsQuery = supabase
      .from('sales_returns')
      .select('id, sale_id, return_number, subtotal_minor, discount_minor, total_minor, refunded_minor, credit_note_id, processed_at')
      .eq('business_id', business.id)
      .eq('status', 'completed')
      .gte('processed_at', startDate + 'T00:00:00')
      .order('processed_at', { ascending: false })
    if (reportScope === 'location' && selectedLocationId) {
      returnsQuery = returnsQuery.eq('location_id', selectedLocationId)
    }

    const [salesResult, purchaseResult, stockResult, expensesResult, returnsResult] = await Promise.all([
      salesQuery,
      supabase
        .from('purchase_orders')
        .select('id, total_minor, order_date')
        .eq('business_id', business.id)
        .in('status', ['approved', 'partially_received', 'received'])
        .gte('order_date', startDate),
      stockQuery,
      supabase
        .from('business_expenses')
        .select('amount_minor, category, expense_date')
        .eq('business_id', business.id)
        .gte('expense_date', startDate)
        .order('expense_date', { ascending: false }),
      returnsQuery,
    ])

    if (salesResult.error || purchaseResult.error || stockResult.error || expensesResult.error || returnsResult.error) {
      setError(
        salesResult.error?.message ||
        purchaseResult.error?.message ||
        stockResult.error?.message ||
        expensesResult.error?.message ||
        returnsResult.error?.message ||
        'Unable to load reports.',
      )
    } else {
      setSales((salesResult.data ?? []) as Sale[])
      setPurchases((purchaseResult.data ?? []) as Purchase[])
      setStock((stockResult.data ?? []) as Stock[])
      const returnsInPeriod = (returnsResult.data ?? []) as SalesReturn[]
      setPeriodReturns(returnsInPeriod)
      setExpenses((expensesResult.data ?? []) as Expense[])

      const saleIds = (salesResult.data ?? []).map(sale => sale.id)
      const [saleLinesResult, saleReturnsResult, paymentsResult] = saleIds.length > 0
        ? await Promise.all([
            supabase.from('sale_items')
              .select('catalog_item_id, item_type_snapshot, quantity')
              .eq('business_id', business.id).in('sale_id', saleIds),
            supabase.from('sales_returns')
              .select('id, sale_id, return_number, subtotal_minor, discount_minor, total_minor, refunded_minor, credit_note_id, processed_at')
              .eq('business_id', business.id).eq('status', 'completed').in('sale_id', saleIds),
            supabase.from('sale_payments')
              .select('id, sale_id, amount_minor')
              .eq('business_id', business.id).in('sale_id', saleIds),
          ])
        : [
            { data: [], error: null },
            { data: [], error: null },
            { data: [], error: null },
          ]

      if (saleLinesResult.error || saleReturnsResult.error || paymentsResult.error) {
        setError(saleLinesResult.error?.message || saleReturnsResult.error?.message || paymentsResult.error?.message || 'Unable to load return-aware sales data.')
        setSaleLines([])
        setSaleReturns([])
        setSalePayments([])
        setCreditNotes([])
        setCreditRedemptions([])
        setReturnMovements([])
      } else {
        const returnsForSales = (saleReturnsResult.data ?? []) as SalesReturn[]
        setSaleLines((saleLinesResult.data ?? []) as SaleLine[])
        setSaleReturns(returnsForSales)
        const paymentRows = (paymentsResult.data ?? []) as SalePayment[]
        setSalePayments(paymentRows)

        const allReturns = [...new Map([...returnsInPeriod, ...returnsForSales].map(item => [item.id, item])).values()]
        const returnIds = allReturns.map(item => item.id)
        const paymentIds = paymentRows.map(item => item.id)
        const creditNoteIds = allReturns.map(item => item.credit_note_id).filter((id): id is string => Boolean(id))
        const [creditNotesResult, redemptionsResult, returnItemsResult] = await Promise.all([
          returnIds.length
            ? supabase.from('customer_credit_notes').select('id, source_return_id, issued_minor').eq('business_id', business.id).in('source_return_id', returnIds)
            : Promise.resolve({ data: [], error: null }),
          paymentIds.length
            ? supabase.from('customer_credit_note_redemptions').select('sale_payment_id, amount_minor').eq('business_id', business.id).in('sale_payment_id', paymentIds)
            : Promise.resolve({ data: [], error: null }),
          returnsInPeriod.length
            ? supabase.from('sales_return_items').select('return_id, catalog_item_id, quantity, disposition').eq('business_id', business.id).in('return_id', returnsInPeriod.map(item => item.id))
            : Promise.resolve({ data: [], error: null }),
        ])

        if (creditNotesResult.error || redemptionsResult.error || returnItemsResult.error) {
          setError(creditNotesResult.error?.message || redemptionsResult.error?.message || returnItemsResult.error?.message || 'Unable to load return settlement details.')
          setCreditNotes([])
          setCreditRedemptions([])
          setReturnMovements([])
        } else {
          const noteRows = (creditNotesResult.data ?? []) as CreditNote[]
          const redemptionRows = (redemptionsResult.data ?? []) as CreditRedemption[]
          setCreditNotes(noteRows)
          setCreditRedemptions(redemptionRows)

          const restockReturns = returnsInPeriod.filter(item =>
            (returnItemsResult.data ?? []).some((line: any) => line.return_id === item.id && line.disposition === 'restock'),
          )
          const restockNotes = restockReturns.map(item => 'Customer return ' + item.return_number + ' — restocked')
          if (restockNotes.length) {
            const movementResult = await supabase.from('location_inventory_movements')
              .select('catalog_item_id, quantity, unit_cost_minor')
              .eq('business_id', business.id)
              .eq('movement_type', 'received')
              .in('notes', restockNotes)
            if (movementResult.error) {
              setError(movementResult.error.message)
              setReturnMovements([])
            } else {
              setReturnMovements((movementResult.data ?? []) as ReturnMovement[])
            }
          } else {
            setReturnMovements([])
          }
        }
      }
    }

    setLoading(false)
  }

  useEffect(() => {
    void loadReports()
  }, [business.id, period, selectedLocationId, reportScope])

  const grossSales = useMemo(
    () => sales.reduce((sum, sale) => sum + Number(sale.subtotal_minor) - Number(sale.discount_minor), 0),
    [sales],
  )

  const returnsValue = useMemo(
    () => periodReturns.reduce((sum, item) => sum + Number(item.subtotal_minor) - Number(item.discount_minor), 0),
    [periodReturns],
  )

  const completedSales = grossSales - returnsValue

  const redeemedPaymentIds = new Set(creditRedemptions.map(item => item.sale_payment_id))
  const paymentsReceived = salePayments.reduce(
    (sum, payment) => sum + (redeemedPaymentIds.has(payment.id) ? 0 : Number(payment.amount_minor)),
    0,
  )

  const cashRefunds = periodReturns.reduce((sum, item) => sum + Number(item.refunded_minor), 0)
  const creditNotesIssued = periodReturns.reduce((sum, item) => {
    const note = creditNotes.find(candidate => candidate.source_return_id === item.id)
    return sum + Number(note?.issued_minor ?? 0)
  }, 0)
  const creditNotesRedeemed = creditRedemptions.reduce((sum, item) => sum + Number(item.amount_minor), 0)

  const outstanding = useMemo(
    () => sales.reduce((sum, sale) => {
      const returnReduction = saleReturns
        .filter(item => item.sale_id === sale.id)
        .reduce((total, item) => {
          const note = creditNotes.find(candidate => candidate.source_return_id === item.id)
          return total + Math.max(0, Number(item.total_minor) - Number(item.refunded_minor) - Number(note?.issued_minor ?? 0))
        }, 0)
      return sum + Math.max(0, Number(sale.total_minor) - Number(sale.amount_paid_minor) - returnReduction)
    }, 0),
    [sales, saleReturns, creditNotes],
  )

  const purchaseTotal = useMemo(
    () => purchases.reduce((sum, order) => sum + Number(order.total_minor), 0),
    [purchases],
  )

  const operatingExpenses = useMemo(
    () => expenses.reduce((sum, expense) => sum + Number(expense.amount_minor), 0),
    [expenses],
  )

  const expenseCategories = useMemo(() => {
    const totals = new Map<string, number>()
    expenses.forEach(expense => {
      totals.set(expense.category, (totals.get(expense.category) ?? 0) + Number(expense.amount_minor))
    })
    return Array.from(totals.entries())
      .map(([category, total]) => ({ category, total }))
      .sort((a, b) => b.total - a.total)
  }, [expenses])

  const estimatedCogs = useMemo(() => {
    const costs = new Map(stock.map(item => [item.catalog_item_id, Number(item.average_unit_cost_minor ?? 0)]))
    const sold = saleLines.reduce((result, line) => {
      if (line.item_type_snapshot !== 'product') return result
      const unitCost = costs.get(line.catalog_item_id)
      if (unitCost === undefined || unitCost <= 0) {
        result.uncostedLines += 1
        return result
      }
      result.total += Number(line.quantity) * unitCost
      return result
    }, { total: 0, uncostedLines: 0 })
    const returnedCost = returnMovements.reduce((sum, movement) => sum + Number(movement.quantity) * Number(movement.unit_cost_minor ?? 0), 0)
    return { ...sold, returnedCost, total: Math.max(0, sold.total - returnedCost) }
  }, [saleLines, stock, returnMovements])

  const estimatedGrossProfit = completedSales - estimatedCogs.total
  const estimatedNetOperatingProfit = estimatedGrossProfit - operatingExpenses

  const stockValue = useMemo(
    () => stock.reduce(
      (sum, item) =>
        sum + Number(item.quantity_on_hand) * Number(item.average_unit_cost_minor ?? 0),
      0,
    ),
    [stock],
  )

  const lowStock = stock.filter(item => {
  const catalogItems = Array.isArray(item.catalog_items)
    ? item.catalog_items
    : item.catalog_items
      ? [item.catalog_items]
      : []

  return (
    catalogItems.some(catalogItem => catalogItem.is_active) &&
    Number(item.quantity_on_hand) <= 0
  )
})

  const dailySales = useMemo(() => {
    const days: { date: string; total: number }[] = []
    const count = Number(period)

    for (let i = count - 1; i >= 0; i--) {
      const date = new Date()
      date.setDate(date.getDate() - i)
      const key = date.toISOString().slice(0, 10)

      const sold = sales
        .filter(sale => sale.sale_date.slice(0, 10) === key)
        .reduce((sum, sale) => sum + Number(sale.total_minor), 0)
      const returned = periodReturns
        .filter(item => item.processed_at.slice(0, 10) === key)
        .reduce((sum, item) => sum + Number(item.total_minor), 0)

      days.push({ date: key, total: sold - returned })
    }

    return days
  }, [sales, periodReturns, period])

  const maxDailySales = Math.max(
    ...dailySales.map(day => day.total),
    1,
  )

  const stats = [
    {
      label: 'Sales revenue',
      value: money(completedSales, currency),
      note: 'Completed sales less returns processed in this period, excluding tax',
      icon: TrendingUp,
    },
    {
      label: 'Payments received',
      value: money(paymentsReceived, currency),
      note: 'Cash payments on these sales; store-credit redemptions excluded',
      icon: CreditCard,
    },
    {
      label: 'Outstanding after returns',
      value: money(outstanding, currency),
      note: 'Unpaid completed sales',
      icon: Wallet,
    },
    {
      label: 'Cash refunds',
      value: money(cashRefunds, currency),
      note: 'Refunds processed during this period',
      icon: RefreshCw,
    },
    {
      label: 'Credit notes issued',
      value: money(creditNotesIssued, currency),
      note: 'Store credit issued for returns',
      icon: CreditCard,
    },
    {
      label: 'Credit notes redeemed',
      value: money(creditNotesRedeemed, currency),
      note: 'Store credit applied to these sales',
      icon: CreditCard,
    },
    {
      label: 'Purchases',
      value: money(purchaseTotal, currency),
      note: `${purchases.length} approved orders`,
      icon: ShoppingCart,
    },
    {
      label: 'Operating expenses',
      value: money(operatingExpenses, currency),
      note: expenses.length + ' recorded expenses',
      icon: ReceiptText,
    },
    {
      label: 'Est. net operating profit',
      value: money(estimatedNetOperatingProfit, currency),
      note: 'After estimated product costs and expenses',
      icon: TrendingUp,
    },
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-slate-500 dark:text-slate-400">
            BUSINESS PERFORMANCE
          </p>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            Reports & Analytics
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">{reportScope === 'location' ? 'Sales and stock valuation for ' + (selectedLocation?.name ?? 'the active location') : 'Consolidated sales and stock valuation across all active locations'}. Purchase orders and expenses are business-wide.</p>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Understand your business performance using recorded figures.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setReportScope('location')} className={reportScope === 'location' ? 'rounded-lg bg-slate-800 px-3 py-2 text-sm font-semibold text-white dark:bg-white dark:text-slate-900' : 'rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700'}>Selected location</button>
          <button type="button" onClick={() => setReportScope('business')} className={reportScope === 'business' ? 'rounded-lg bg-slate-800 px-3 py-2 text-sm font-semibold text-white dark:bg-white dark:text-slate-900' : 'rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700'}>All locations</button>
        </div>
        <button
          type="button"
          onClick={() => void loadReports()}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <RefreshCw size={16} />
          Refresh
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
        <div className="flex items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-200">
          <CalendarDays size={18} />
          Reporting period
        </div>

        <div className="flex gap-2">
          {(['7', '30', '90'] as Period[]).map(value => (
            <button
              key={value}
              type="button"
              onClick={() => setPeriod(value)}
              className={`rounded-lg px-4 py-2 text-sm font-medium ${
                period === value
                  ? 'bg-slate-800 text-white dark:bg-slate-200 dark:text-slate-900'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {value} days
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300">
          {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-12 text-center text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
          <RefreshCw className="mx-auto mb-3 animate-spin" size={24} />
          Loading business reports...
        </div>
      ) : (
        <>
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {stats.map(stat => {
              const Icon = stat.icon
              return (
                <article
                  key={stat.label}
                  className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-medium text-slate-500 dark:text-slate-400">
                      {stat.label}
                    </span>
                    <span className="rounded-lg bg-slate-100 p-2 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      <Icon size={19} />
                    </span>
                  </div>
                  <p className="mt-4 break-words text-2xl font-bold text-slate-900 dark:text-white">
                    {stat.value}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {stat.note}
                  </p>
                </article>
              )
            })}
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
            <div className="mb-4 flex items-center gap-2">
              <ReceiptText size={20} />
              <div>
                <h2 className="font-semibold text-slate-900 dark:text-white">Profitability overview</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">Selected reporting period</p>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="rounded-lg bg-slate-50 p-4 dark:bg-slate-800">
                <p className="text-xs text-slate-500 dark:text-slate-400">Net sales (excluding tax)</p>
                <p className="mt-2 text-xl font-bold text-slate-900 dark:text-white">{money(completedSales, currency)}</p>
              </div>
              <div className="rounded-lg bg-slate-50 p-4 dark:bg-slate-800">
                <p className="text-xs text-slate-500 dark:text-slate-400">Gross sales before returns (excluding tax)</p>
                <p className="mt-2 text-xl font-bold text-slate-900 dark:text-white">{money(grossSales, currency)}</p>
              </div>
              <div className="rounded-lg bg-slate-50 p-4 dark:bg-slate-800">
                <p className="text-xs text-slate-500 dark:text-slate-400">Returns processed (excluding tax)</p>
                <p className="mt-2 text-xl font-bold text-slate-900 dark:text-white">{money(returnsValue, currency)}</p>
              </div>
              <div className="rounded-lg bg-slate-50 p-4 dark:bg-slate-800">
                <p className="text-xs text-slate-500 dark:text-slate-400">Estimated cost of goods sold after restocked returns</p>
                <p className="mt-2 text-xl font-bold text-slate-900 dark:text-white">{money(estimatedCogs.total, currency)}</p>
              </div>
              <div className="rounded-lg bg-slate-50 p-4 dark:bg-slate-800">
                <p className="text-xs text-slate-500 dark:text-slate-400">Operating expenses</p>
                <p className="mt-2 text-xl font-bold text-slate-900 dark:text-white">{money(operatingExpenses, currency)}</p>
              </div>
            </div>
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-lg border border-slate-200 p-4 dark:border-slate-700">
                <p className="text-sm text-slate-500 dark:text-slate-400">Estimated gross profit</p>
                <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">{money(estimatedGrossProfit, currency)}</p>
              </div>
              <div className="rounded-lg border border-slate-200 p-4 dark:border-slate-700">
                <p className="text-sm text-slate-500 dark:text-slate-400">Estimated net operating profit</p>
                <p className={estimatedNetOperatingProfit >= 0 ? "mt-1 text-2xl font-bold text-emerald-600 dark:text-emerald-400" : "mt-1 text-2xl font-bold text-red-600 dark:text-red-400"}>{money(estimatedNetOperatingProfit, currency)}</p>
              </div>
            </div>
            {estimatedCogs.returnedCost > 0 && (
              <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
                Historical cost restored for restocked returns: {money(estimatedCogs.returnedCost, currency)}.
              </p>
            )}
            {estimatedCogs.uncostedLines > 0 && (
              <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
                Cost data is missing for {estimatedCogs.uncostedLines} sold product line(s). Estimated profit may be higher than actual until those products have recorded inventory costs.
              </p>
            )}
            <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
              Product costs are estimated using each product's current recorded average inventory cost. Restocked returns reduce estimated cost using the historical cost recorded on the return movement. Services are excluded from stock cost. Purchase orders are shown separately and are not deducted as operating expenses.
            </p>
            {expenseCategories.length > 0 && (
              <div className="mt-5 border-t border-slate-200 pt-4 dark:border-slate-700">
                <h3 className="mb-3 text-sm font-semibold text-slate-800 dark:text-slate-200">Expenses by category</h3>
                <div className="space-y-3">
                  {expenseCategories.map(item => (
                    <div key={item.category}>
                      <div className="mb-1 flex items-center justify-between gap-3 text-sm">
                        <span className="text-slate-600 dark:text-slate-300">{item.category}</span>
                        <strong className="text-slate-900 dark:text-white">{money(item.total, currency)}</strong>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div className="h-full rounded-full bg-slate-500" style={{ width: String(Math.max(2, (item.total / operatingExpenses) * 100)) + '%' }} />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          <section className="grid grid-cols-1 gap-5 xl:grid-cols-3">
            <article className="rounded-xl border border-slate-200 bg-white p-5 xl:col-span-2 dark:border-slate-700 dark:bg-slate-900">
              <div className="mb-5 flex items-center gap-2">
                <BarChart3 size={20} />
                <div>
                  <h2 className="font-semibold text-slate-900 dark:text-white">
                    Sales trend
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Completed sales by day
                  </p>
                </div>
              </div>

              <div className="flex h-48 items-end gap-1 overflow-hidden">
                {dailySales.map((day, index) => {
                  const height = day.total > 0
                    ? Math.max(4, (day.total / maxDailySales) * 100)
                    : 0

                  return (
                    <div
                      key={day.date}
                      className="group flex h-full min-w-0 flex-1 flex-col justify-end"
                      title={`${dateLabel(day.date)}: ${money(day.total, currency)}`}
                    >
                      <div
                        className="w-full rounded-t bg-slate-500 transition-colors group-hover:bg-slate-800 dark:bg-slate-400 dark:group-hover:bg-white"
                        style={{ height: `${height}%` }}
                      />
                      {(period === '7' || index % 5 === 0) && (
                        <span className="mt-2 text-center text-[10px] text-slate-500 dark:text-slate-400">
                          {dateLabel(day.date)}
                        </span>
                      )}
                    </div>
                  )
                })}
              </div>

              {sales.length === 0 && (
                <p className="mt-4 text-center text-sm text-slate-500 dark:text-slate-400">
                  No completed sales in this period yet.
                </p>
              )}
            </article>

            <article className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
              <div className="mb-5 flex items-center gap-2">
                <Package size={20} />
                <div>
                  <h2 className="font-semibold text-slate-900 dark:text-white">
                    Inventory overview
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Current stock position
                  </p>
                </div>
              </div>

              <p className="text-2xl font-bold text-slate-900 dark:text-white">
                {money(stockValue, currency)}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Estimated stock value at average recorded cost
              </p>

              <div className="mt-5 border-t border-slate-200 pt-4 dark:border-slate-700">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                  Out-of-stock items
                </p>
                <p className="mt-1 text-2xl font-bold text-amber-600 dark:text-amber-400">
                  {lowStock.length}
                </p>
                {lowStock.length > 0 && (
                  <ul className="mt-3 space-y-2">
                    {lowStock.slice(0, 5).map(item => (
                      <li
                        key={item.catalog_item_id}
                        className="text-sm text-slate-600 dark:text-slate-300"
                      >
                     {(Array.isArray(item.catalog_items)
  ? item.catalog_items[0]?.name
  : item.catalog_items?.name) ?? 'Unnamed product'}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </article>
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-700 dark:bg-slate-900">
            <div className="mb-4 flex items-center gap-2">
              <ShoppingCart size={20} />
              <div>
                <h2 className="font-semibold text-slate-900 dark:text-white">
                  Recent completed sales
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Latest recorded customer transactions
                </p>
              </div>
            </div>

            {sales.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                No completed sales found for this period.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400">
                      <th className="py-3 pr-4">Sale number</th>
                      <th className="py-3 pr-4">Date</th>
                      <th className="py-3 pr-4">Total</th>
                      <th className="py-3">Paid</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sales.slice(0, 10).map(sale => (
                      <tr
                        key={sale.id}
                        className="border-b border-slate-100 last:border-0 dark:border-slate-800"
                      >
                        <td className="py-3 pr-4 font-medium text-slate-800 dark:text-slate-200">
                          {sale.sale_number}
                        </td>
                        <td className="py-3 pr-4 text-slate-600 dark:text-slate-400">
                          {new Date(sale.sale_date).toLocaleDateString()}
                        </td>
                        <td className="py-3 pr-4 font-medium text-slate-800 dark:text-slate-200">
                          {money(Number(sale.total_minor), currency)}
                        </td>
                        <td className="py-3 text-slate-600 dark:text-slate-300">
                          {money(Number(sale.amount_paid_minor), currency)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <p className="text-xs text-slate-500 dark:text-slate-400">
            Reports use recorded transactions for the selected period. Profit figures are estimates based on current average inventory costs; missing product costs can affect accuracy. Stock purchase orders remain separate from operating expenses.
          </p>
        </>
      )}
    </div>
  )
}
