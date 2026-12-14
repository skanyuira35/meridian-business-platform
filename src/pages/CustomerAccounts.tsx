import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Clock3,
  CreditCard,
  RefreshCw,
  Search,
  Wallet,
  X,
} from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { supabase } from '../lib/Supabase'

interface Business {
  id: string
  name: string
  currency_code: string
}

interface CashAccountOption {
  cash_account_id: string
  name: string
  account_type: string
  balance_minor: number | string
}

interface Customer {
  id: string
  name: string
  is_active: boolean
}

interface LedgerEntry {
  business_id: string
  customer_contact_id: string
  customer_name: string
  event_id: string
  sale_id: string
  event_type: 'sale' | 'payment'
  event_date: string
  sale_number: string
  receipt_number: string | null
  description: string
  debit_minor: number | string
  credit_minor: number | string
  balance_minor: number | string
}

interface CustomerSale {
  id: string
  customer_contact_id: string | null
  sale_number: string
  receipt_number: string | null
  sale_date: string
  status: 'draft' | 'completed' | 'voided'
  total_minor: number | string
  amount_paid_minor: number | string
}

interface CustomerSummary extends Customer {
  balance_minor: number
  total_charged_minor: number
  total_paid_minor: number
  last_activity: string | null
}

function currencyDigits(currency: string): number {
  try {
    return new Intl.NumberFormat('en', {
      style: 'currency',
      currency,
    }).resolvedOptions().maximumFractionDigits ?? 2
  } catch {
    return 2
  }
}

function formatMoney(value: string | number, currency: string): string {
  const digits = currencyDigits(currency)
  const amount = Number(value) / 10 ** digits

  try {
    return new Intl.NumberFormat(undefined, {
      style: 'currency',
      currency,
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(amount)
  } catch {
    return `${currency} ${amount.toFixed(digits)}`
  }
}

function toMinorUnits(value: string, currency: string): string | null {
  const digits = currencyDigits(currency)
  const input = value.trim()

  if (!/^\d+(\.\d+)?$/.test(input)) return null

  const [whole, fraction = ''] = input.split('.')
  if (fraction.length > digits) return null

  return (
    whole + (fraction + '0'.repeat(digits)).slice(0, digits)
  ).replace(/^0+(?=\d)/, '')
}

function formatDate(value: string): string {
  return new Date(value).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}

export default function CustomerAccounts({ business }: { business: Business }) {
  const { user } = useAuth()
  const [customers, setCustomers] = useState<Customer[]>([])
  const [ledger, setLedger] = useState<LedgerEntry[]>([])
  const [sales, setSales] = useState<CustomerSale[]>([])
  const [cashAccounts, setCashAccounts] = useState<CashAccountOption[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [query, setQuery] = useState('')
  const [balanceFilter, setBalanceFilter] = useState<'all' | 'owing' | 'settled'>('all')
  const [selectedCustomerId, setSelectedCustomerId] = useState('')
  const [selectedSale, setSelectedSale] = useState<CustomerSale | null>(null)
  const [paymentForm, setPaymentForm] = useState({
    amount: '',
    cash_account_id: '',
    payment_method: 'cash',
    reference: '',
    notes: '',
  })

  async function loadData() {
    if (!supabase || !user) {
      setError('Your Supabase connection is unavailable.')
      setLoading(false)
      return
    }

    setLoading(true)
    setError('')

    const [customersResult, ledgerResult, salesResult, cashAccountsResult] = await Promise.all([
      supabase
        .from('business_contacts')
        .select('id, name, is_active')
        .eq('business_id', business.id)
        .eq('is_customer', true)
        .order('name'),
      supabase
        .from('customer_account_ledger')
        .select('*')
        .eq('business_id', business.id)
        .order('event_date', { ascending: true }),
      supabase
        .from('sales')
        .select('id, customer_contact_id, sale_number, receipt_number, sale_date, status, total_minor, amount_paid_minor')
        .eq('business_id', business.id)
        .eq('status', 'completed')
        .not('customer_contact_id', 'is', null)
        .order('sale_date', { ascending: false }),
      supabase.from('cash_account_balances')
        .select('cash_account_id, name, account_type, balance_minor')
        .eq('business_id', business.id)
        .eq('is_active', true)
        .eq('currency_code', business.currency_code)
        .order('name'),
    ])

    if (customersResult.error || ledgerResult.error || salesResult.error || cashAccountsResult.error) {
      setError(
        customersResult.error?.message ??
        ledgerResult.error?.message ??
        salesResult.error?.message ??
        cashAccountsResult.error?.message ??
        'Could not load customer accounts.',
      )
      setLoading(false)
      return
    }

    setCustomers((customersResult.data ?? []) as Customer[])
    setLedger((ledgerResult.data ?? []) as LedgerEntry[])
    setSales((salesResult.data ?? []) as CustomerSale[])
    setCashAccounts((cashAccountsResult.data ?? []) as CashAccountOption[])
    setLoading(false)
  }

  useEffect(() => {
    void loadData()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [business.id, user?.id])

  const customerSummaries = useMemo<CustomerSummary[]>(() => {
    return customers.map((customer) => {
      const entries = ledger.filter(
        (entry) => entry.customer_contact_id === customer.id,
      )
      const totalCharged = entries.reduce((sum, entry) => sum + Number(entry.debit_minor), 0)
      const totalPaid = entries.reduce((sum, entry) => sum + Number(entry.credit_minor), 0)
      const lastActivity = entries.reduce<string | null>((latest, entry) =>
        !latest || new Date(entry.event_date).getTime() > new Date(latest).getTime()
          ? entry.event_date
          : latest,
      null)

      return {
        ...customer,
        balance_minor: totalCharged - totalPaid,
        total_charged_minor: totalCharged,
        total_paid_minor: totalPaid,
        last_activity: lastActivity,
      }
    })
  }, [customers, ledger])

  const visibleCustomers = useMemo(() => {
    const search = query.trim().toLowerCase()

    return customerSummaries.filter((customer) => {
      if (balanceFilter === 'owing' && customer.balance_minor <= 0) return false
      if (balanceFilter === 'settled' && customer.balance_minor > 0) return false
      return !search || customer.name.toLowerCase().includes(search)
    })
  }, [customerSummaries, query, balanceFilter])

  const selectedCustomer = customerSummaries.find(
    (customer) => customer.id === selectedCustomerId,
  ) ?? null

  const selectedEntries = ledger
    .filter((entry) => entry.customer_contact_id === selectedCustomerId)
    .slice()
    .sort((a, b) => {
      const dateDifference = new Date(b.event_date).getTime() - new Date(a.event_date).getTime()
      if (dateDifference !== 0) return dateDifference
      if (a.event_type !== b.event_type) return a.event_type === 'payment' ? -1 : 1
      return b.event_id.localeCompare(a.event_id)
    })

  const selectedSales = sales.filter(
    (sale) => sale.customer_contact_id === selectedCustomerId,
  )

  const outstandingSales = selectedSales.filter(
    (sale) => Number(sale.total_minor) > Number(sale.amount_paid_minor),
  )

  const totalOutstanding = customerSummaries.reduce(
    (sum, customer) => sum + Math.max(0, customer.balance_minor),
    0,
  )
  const customersOwing = customerSummaries.filter(
    (customer) => customer.balance_minor > 0,
  ).length
  const totalCreditSales = customerSummaries.reduce(
    (sum, customer) => sum + customer.total_charged_minor,
    0,
  )
  const totalPayments = customerSummaries.reduce(
    (sum, customer) => sum + customer.total_paid_minor,
    0,
  )

  function openPayment(sale: CustomerSale) {
    const digits = currencyDigits(business.currency_code)
    const balance = Math.max(
      0,
      Number(sale.total_minor) - Number(sale.amount_paid_minor),
    )

    setSelectedSale(sale)
    setPaymentForm({
      amount: (balance / 10 ** digits).toFixed(digits),
      cash_account_id: cashAccounts[0]?.cash_account_id ?? '',
      payment_method: 'cash',
      reference: '',
      notes: '',
    })
    setError('')
  }

  async function recordPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || !selectedSale) return

    const amount = toMinorUnits(paymentForm.amount, business.currency_code)
    if (amount === null || Number(amount) <= 0) {
      setError('Enter a valid payment amount greater than zero.')
      return
    }

    const outstanding = Number(selectedSale.total_minor) -
      Number(selectedSale.amount_paid_minor)

    if (Number(amount) > outstanding) {
      setError('Payment cannot exceed this sale’s outstanding balance.')
      return
    }

    if (!paymentForm.cash_account_id) {
      setError('Create or select an active cash account before recording this payment.')
      return
    }

    setSaving(true)
    setError('')

    const { error: paymentError } = await supabase.rpc('record_sale_payment_to_account', {
      p_business_id: business.id,
      p_sale_id: selectedSale.id,
      p_cash_account_id: paymentForm.cash_account_id,
      p_amount_minor: amount,
      p_payment_method: paymentForm.payment_method,
      p_reference: paymentForm.reference.trim() || null,
      p_notes: paymentForm.notes.trim() || null,
    })

    if (paymentError) {
      setError(paymentError.message)
      setSaving(false)
      return
    }

    setSelectedSale(null)
    setNotice('Customer payment recorded successfully.')
    setSaving(false)
    await loadData()
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">
            BUSINESS OPERATIONS / STAGE 2.8
          </p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">
            Customer Accounts
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Track customer credit, repayments and account statements.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          Refresh
        </button>
      </div>

      {notice && (
        <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
          <span className="flex items-center gap-2"><CheckCircle2 size={17} />{notice}</span>
          <button type="button" onClick={() => setNotice('')} aria-label="Dismiss notice"><X size={16} /></button>
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
          {error}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-sm text-slate-500">Outstanding customer balances</p>
          <p className="mt-2 text-xl font-bold text-amber-600">{formatMoney(totalOutstanding, business.currency_code)}</p>
          <p className="mt-1 text-xs text-slate-500">{customersOwing} customers with balances</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-sm text-slate-500">Customer sales</p>
          <p className="mt-2 text-xl font-bold text-slate-900 dark:text-white">{formatMoney(totalCreditSales, business.currency_code)}</p>
          <p className="mt-1 text-xs text-slate-500">Completed sales to registered customers</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-200 dark:bg-slate-900">
          <p className="text-sm text-slate-500">Payments received</p>
          <p className="mt-2 text-xl font-bold text-emerald-600">{formatMoney(totalPayments, business.currency_code)}</p>
          <p className="mt-1 text-xs text-slate-500">Recorded customer repayments</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-sm text-slate-500">Customers owing</p>
          <p className="mt-2 text-xl font-bold text-slate-900 dark:text-white">{customersOwing}</p>
          <p className="mt-1 text-xs text-slate-500">Across this business</p>
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(280px,0.85fr)_minmax(0,1.65fr)]">
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="border-b border-slate-200 p-4 dark:border-slate-800">
            <h2 className="font-semibold text-slate-900 dark:text-white">Customer balances</h2>
            <div className="relative mt-3">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search customers"
                className="w-full rounded-lg border border-slate-300 bg-transparent py-2 pl-9 pr-3 text-sm outline-none focus:border-blue-500 dark:border-slate-700"
              />
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {([
                ['all', 'All'],
                ['owing', 'Owing'],
                ['settled', 'Settled'],
              ] as const).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setBalanceFilter(value)}
                  className={`rounded-full px-3 py-1 text-xs font-medium ${balanceFilter === value ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          {loading ? (
            <div className="p-6 text-sm text-slate-500">Loading customer accounts…</div>
          ) : visibleCustomers.length === 0 ? (
            <div className="p-6 text-sm text-slate-500">No customers match this view.</div>
          ) : (
            <div className="max-h-[620px] divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
              {visibleCustomers.map((customer) => (
                <button
                  key={customer.id}
                  type="button"
                  onClick={() => setSelectedCustomerId(customer.id)}
                  className={`w-full p-4 text-left transition hover:bg-slate-50 dark:hover:bg-slate-800/60 ${selectedCustomerId === customer.id ? 'bg-blue-50 dark:bg-blue-950/30' : ''}`}
                >
                  <span className="flex items-start justify-between gap-3">
                    <span className="min-w-0">
                      <span className="block truncate font-semibold text-slate-900 dark:text-white">{customer.name}</span>
                      <span className="mt-1 block text-xs text-slate-500">
                        {customer.is_active ? 'Active customer' : 'Archived customer'}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className={`block font-semibold tabular-nums ${customer.balance_minor > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
                        {formatMoney(Math.max(0, customer.balance_minor), business.currency_code)}
                      </span>
                      <span className="mt-1 block text-[11px] text-slate-500">
                        {customer.balance_minor > 0 ? 'Outstanding' : 'Settled'}
                      </span>
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          {!selectedCustomer ? (
            <div className="flex min-h-72 flex-col items-center justify-center p-8 text-center">
              <Wallet size={34} className="text-slate-400" />
              <h2 className="mt-3 font-semibold text-slate-900 dark:text-white">Customer statement</h2>
              <p className="mt-1 max-w-sm text-sm text-slate-500">Choose a customer to view their charges, payments and running account balance.</p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 p-4 dark:border-slate-800">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Account statement</p>
                  <h2 className="mt-1 text-lg font-bold text-slate-900 dark:text-white">{selectedCustomer.name}</h2>
                  <p className="mt-1 text-sm text-slate-500">
                    {outstandingSales.length} unpaid sale{outstandingSales.length === 1 ? '' : 's'}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-xs text-slate-500">Current balance</p>
                  <p className="mt-1 text-xl font-bold text-amber-600">
                    {formatMoney(Math.max(0, selectedCustomer.balance_minor), business.currency_code)}
                  </p>
                </div>
              </div>

              {outstandingSales.length > 0 && (
                <div className="border-b border-slate-200 p-4 dark:border-slate-800">
                  <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-100">
                    <Clock3 size={16} className="text-amber-600" />
                    Outstanding sales
                  </div>
                  <div className="space-y-2">
                    {outstandingSales.map((sale) => {
                      const balance = Number(sale.total_minor) - Number(sale.amount_paid_minor)
                      return (
                        <div key={sale.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 dark:border-slate-700">
                          <div>
                            <p className="text-sm font-semibold text-slate-900 dark:text-white">{sale.sale_number}</p>
                            <p className="mt-1 text-xs text-slate-500">
                              {sale.receipt_number ? `Receipt ${sale.receipt_number} · ` : ''}{new Date(sale.sale_date).toLocaleDateString()}
                            </p>
                            <p className="mt-1 text-xs text-slate-500">Due: {formatMoney(balance, business.currency_code)}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => openPayment(sale)}
                            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                          >
                            <CreditCard size={14} /> Record payment
                          </button>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full min-w-[650px] text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500 dark:bg-slate-800/70">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Date / details</th>
                      <th className="px-4 py-3 text-right font-semibold">Debit</th>
                      <th className="px-4 py-3 text-right font-semibold">Credit</th>
                      <th className="px-4 py-3 text-right font-semibold">Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {selectedEntries.map((entry) => (
                      <tr key={entry.event_id}>
                        <td className="px-4 py-3">
                          <div className="flex items-start gap-2">
                            {entry.event_type === 'sale'
                              ? <ArrowUpRight size={16} className="mt-0.5 shrink-0 text-amber-600" />
                              : <ArrowDownLeft size={16} className="mt-0.5 shrink-0 text-emerald-600" />}
                            <span>
                              <span className="block font-medium text-slate-900 dark:text-white">{entry.description}</span>
                              <span className="mt-1 block text-xs text-slate-500">{formatDate(entry.event_date)}</span>
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-slate-700 dark:text-slate-200">
                          {Number(entry.debit_minor) > 0 ? formatMoney(entry.debit_minor, business.currency_code) : '—'}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-emerald-700 dark:text-emerald-300">
                          {Number(entry.credit_minor) > 0 ? formatMoney(entry.credit_minor, business.currency_code) : '—'}
                        </td>
                        <td className="px-4 py-3 text-right font-semibold tabular-nums text-slate-900 dark:text-white">
                          {formatMoney(entry.balance_minor, business.currency_code)}
                        </td>
                      </tr>
                    ))}
                    {selectedEntries.length === 0 && (
                      <tr><td colSpan={4} className="px-4 py-10 text-center text-sm text-slate-500">No completed customer sales or payments yet.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
              <div className="flex flex-wrap justify-between gap-3 border-t border-slate-200 p-4 text-xs text-slate-500 dark:border-slate-800">
                <span>Total charges: {formatMoney(selectedCustomer.total_charged_minor, business.currency_code)}</span>
                <span>Total payments: {formatMoney(selectedCustomer.total_paid_minor, business.currency_code)}</span>
              </div>
            </>
          )}
        </section>
      </div>

      {selectedSale && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <section className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl dark:bg-slate-900">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">Record customer payment</h2>
                <p className="mt-1 text-sm text-slate-500">{selectedSale.sale_number}</p>
              </div>
              <button type="button" onClick={() => setSelectedSale(null)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Close payment dialog"><X size={18} /></button>
            </div>
            <div className="mt-4 rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-800">
              <div className="flex justify-between gap-3"><span className="text-slate-500">Sale total</span><strong>{formatMoney(selectedSale.total_minor, business.currency_code)}</strong></div>
              <div className="mt-2 flex justify-between gap-3"><span className="text-slate-500">Already paid</span><strong>{formatMoney(selectedSale.amount_paid_minor, business.currency_code)}</strong></div>
              <div className="mt-2 flex justify-between gap-3"><span className="text-slate-500">Outstanding</span><strong className="text-amber-600">{formatMoney(Number(selectedSale.total_minor) - Number(selectedSale.amount_paid_minor), business.currency_code)}</strong></div>
            </div>
            <form onSubmit={(event) => void recordPayment(event)} className="mt-4 space-y-4">
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                Amount received ({business.currency_code})
                <input
                  required
                  inputMode="decimal"
                  value={paymentForm.amount}
                  onChange={(event) => setPaymentForm((current) => ({ ...current, amount: event.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2.5 outline-none focus:border-blue-500 dark:border-slate-700"
                  placeholder="0.00"
                />
              </label>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                Cash / bank account
                <select required value={paymentForm.cash_account_id} onChange={(event) => setPaymentForm((current) => ({ ...current, cash_account_id: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2.5 dark:border-slate-700">
                  <option value="">Choose an account</option>
                  {cashAccounts.map((account) => <option key={account.cash_account_id} value={account.cash_account_id}>{account.name} · {account.account_type.replace('_', ' ')} · {formatMoney(account.balance_minor, business.currency_code)}</option>)}
                </select>
              </label>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                Payment method
                <select
                  value={paymentForm.payment_method}
                  onChange={(event) => setPaymentForm((current) => ({ ...current, payment_method: event.target.value }))}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2.5 dark:border-slate-700"
                >
                  <option value="cash">Cash</option>
                  <option value="mobile_money">Mobile money</option>
                  <option value="card">Card</option>
                  <option value="bank_transfer">Bank transfer</option>
                  <option value="other">Other</option>
                </select>
              </label>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                Reference (optional)
                <input maxLength={160} value={paymentForm.reference} onChange={(event) => setPaymentForm((current) => ({ ...current, reference: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2.5 dark:border-slate-700" />
              </label>
              <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                Notes (optional)
                <textarea maxLength={1000} rows={3} value={paymentForm.notes} onChange={(event) => setPaymentForm((current) => ({ ...current, notes: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2.5 dark:border-slate-700" />
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" disabled={saving} onClick={() => setSelectedSale(null)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium dark:border-slate-700">Cancel</button>
                <button type="submit" disabled={saving || !cashAccounts.length} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">{saving ? 'Saving…' : 'Save payment'}</button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  )
}
