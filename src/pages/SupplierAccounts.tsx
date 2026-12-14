import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Clock3,
  CreditCard,
  Plus,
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

interface Supplier {
  id: string
  name: string
  is_active: boolean
}

interface SupplierInvoice {
  id: string
  business_id: string
  supplier_contact_id: string
  purchase_order_id: string | null
  invoice_number: string
  invoice_date: string
  due_date: string | null
  currency_code: string
  subtotal_minor: number | string
  tax_minor: number | string
  total_minor: number | string
  amount_paid_minor: number | string
  status: 'open' | 'partially_paid' | 'paid'
  notes: string | null
  created_at: string
}

interface LedgerEntry {
  business_id: string
  supplier_contact_id: string
  supplier_name: string
  event_id: string
  supplier_invoice_id: string
  event_type: 'invoice' | 'payment'
  event_date: string
  invoice_number: string
  description: string
  debit_minor: number | string
  credit_minor: number | string
  balance_minor: number | string
}

interface PurchaseOrder {
  id: string
  supplier_contact_id: string
  order_number: string
  status: string
}

interface SupplierSummary extends Supplier {
  balance_minor: number
  total_invoiced_minor: number
  total_paid_minor: number
}

function currencyDigits(currency: string): number {
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency })
      .resolvedOptions().maximumFractionDigits ?? 2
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
  return (whole + (fraction + '0'.repeat(digits)).slice(0, digits))
    .replace(/^0+(?=\d)/, '')
}

function formatDate(value: string): string {
  return new Date(value).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}

function today(): string {
  return new Date().toISOString().slice(0, 10)
}

export default function SupplierAccounts({ business }: { business: Business }) {
  const { user } = useAuth()
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [invoices, setInvoices] = useState<SupplierInvoice[]>([])
  const [ledger, setLedger] = useState<LedgerEntry[]>([])
  const [orders, setOrders] = useState<PurchaseOrder[]>([])
  const [cashAccounts, setCashAccounts] = useState<CashAccountOption[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'outstanding' | 'overdue' | 'paid'>('all')
  const [selectedSupplierId, setSelectedSupplierId] = useState('')
  const [invoiceDialog, setInvoiceDialog] = useState(false)
  const [paymentInvoice, setPaymentInvoice] = useState<SupplierInvoice | null>(null)
  const [invoiceForm, setInvoiceForm] = useState({
    supplier_contact_id: '',
    invoice_number: '',
    invoice_date: today(),
    due_date: '',
    subtotal: '',
    tax: '0',
    purchase_order_id: '',
    notes: '',
  })
  const [paymentForm, setPaymentForm] = useState({
    amount: '',
    cash_account_id: '',
    payment_method: 'bank_transfer',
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
    const [suppliersResult, invoicesResult, ledgerResult, ordersResult, cashAccountsResult] = await Promise.all([
      supabase.from('business_contacts')
        .select('id, name, is_active')
        .eq('business_id', business.id)
        .eq('is_supplier', true)
        .order('name'),
      supabase.from('supplier_invoices')
        .select('*')
        .eq('business_id', business.id)
        .order('invoice_date', { ascending: false }),
      supabase.from('supplier_account_ledger')
        .select('*')
        .eq('business_id', business.id)
        .order('event_date', { ascending: true }),
      supabase.from('purchase_orders')
        .select('id, supplier_contact_id, order_number, status')
        .eq('business_id', business.id)
        .in('status', ['partially_received', 'received'])
        .order('order_date', { ascending: false }),
      supabase.from('cash_account_balances')
        .select('cash_account_id, name, account_type, balance_minor')
        .eq('business_id', business.id)
        .eq('is_active', true)
        .eq('currency_code', business.currency_code)
        .order('name'),
    ])
    const firstError = suppliersResult.error ?? invoicesResult.error ??
      ledgerResult.error ?? ordersResult.error ?? cashAccountsResult.error
    if (firstError) {
      setError(firstError.message)
      setLoading(false)
      return
    }
    setSuppliers((suppliersResult.data ?? []) as Supplier[])
    setInvoices((invoicesResult.data ?? []) as SupplierInvoice[])
    setLedger((ledgerResult.data ?? []) as LedgerEntry[])
    setOrders((ordersResult.data ?? []) as PurchaseOrder[])
    setCashAccounts((cashAccountsResult.data ?? []) as CashAccountOption[])
    setLoading(false)
  }

  useEffect(() => {
    void loadData()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [business.id, user?.id])

  const summaries = useMemo<SupplierSummary[]>(() => suppliers.map((supplier) => {
    const entries = ledger.filter((entry) => entry.supplier_contact_id === supplier.id)
    const charged = entries.reduce((sum, entry) => sum + Number(entry.debit_minor), 0)
    const paid = entries.reduce((sum, entry) => sum + Number(entry.credit_minor), 0)
    return {
      ...supplier,
      balance_minor: charged - paid,
      total_invoiced_minor: charged,
      total_paid_minor: paid,
    }
  }), [suppliers, ledger])

  const visibleSuppliers = summaries.filter((supplier) => {
    const search = query.trim().toLowerCase()
    if (search && !supplier.name.toLowerCase().includes(search)) return false
    if (filter === 'outstanding' && supplier.balance_minor <= 0) return false
    if (filter === 'paid' && supplier.balance_minor > 0) return false
    if (filter === 'overdue') {
      const hasOverdue = invoices.some((invoice) =>
        invoice.supplier_contact_id === supplier.id &&
        invoice.status !== 'paid' &&
        !!invoice.due_date && invoice.due_date < today(),
      )
      if (!hasOverdue) return false
    }
    return true
  })

  const selectedSupplier = summaries.find((supplier) => supplier.id === selectedSupplierId) ?? null
  const selectedEntries = ledger.filter((entry) => entry.supplier_contact_id === selectedSupplierId)
    .slice().sort((a, b) => {
      const difference = new Date(b.event_date).getTime() - new Date(a.event_date).getTime()
      if (difference !== 0) return difference
      if (a.event_type !== b.event_type) return a.event_type === 'payment' ? -1 : 1
      return b.event_id.localeCompare(a.event_id)
    })
  const selectedInvoices = invoices.filter((invoice) =>
    invoice.supplier_contact_id === selectedSupplierId,
  )
  const outstandingInvoices = selectedInvoices.filter((invoice) =>
    Number(invoice.total_minor) > Number(invoice.amount_paid_minor),
  )
  const totalOutstanding = summaries.reduce((sum, supplier) => sum + Math.max(0, supplier.balance_minor), 0)
  const totalInvoiced = summaries.reduce((sum, supplier) => sum + supplier.total_invoiced_minor, 0)
  const totalPaid = summaries.reduce((sum, supplier) => sum + supplier.total_paid_minor, 0)
  const overdueAmount = invoices.filter((invoice) =>
    invoice.status !== 'paid' && !!invoice.due_date && invoice.due_date < today(),
  ).reduce((sum, invoice) =>
    sum + Number(invoice.total_minor) - Number(invoice.amount_paid_minor), 0)

  const eligibleOrders = orders.filter((order) =>
    order.supplier_contact_id === invoiceForm.supplier_contact_id,
  )

  function openInvoiceDialog() {
    setInvoiceForm({
      supplier_contact_id: '',
      invoice_number: '',
      invoice_date: today(),
      due_date: '',
      subtotal: '',
      tax: '0',
      purchase_order_id: '',
      notes: '',
    })
    setError('')
    setInvoiceDialog(true)
  }

  async function createInvoice(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) return
    if (!invoiceForm.supplier_contact_id) {
      setError('Select a supplier.')
      return
    }
    const subtotal = toMinorUnits(invoiceForm.subtotal, business.currency_code)
    const tax = toMinorUnits(invoiceForm.tax || '0', business.currency_code)
    if (subtotal === null || tax === null || Number(subtotal) + Number(tax) <= 0) {
      setError('Enter a valid invoice subtotal and tax. The total must be greater than zero.')
      return
    }
    if (invoiceForm.due_date && invoiceForm.due_date < invoiceForm.invoice_date) {
      setError('Due date cannot be earlier than invoice date.')
      return
    }
    setSaving(true)
    setError('')
    const { error: rpcError } = await supabase.rpc('create_supplier_invoice', {
      p_business_id: business.id,
      p_supplier_contact_id: invoiceForm.supplier_contact_id,
      p_invoice_number: invoiceForm.invoice_number.trim(),
      p_invoice_date: invoiceForm.invoice_date,
      p_due_date: invoiceForm.due_date || null,
      p_subtotal_minor: subtotal,
      p_tax_minor: tax,
      p_purchase_order_id: invoiceForm.purchase_order_id || null,
      p_notes: invoiceForm.notes.trim() || null,
    })
    if (rpcError) {
      setError(rpcError.message)
      setSaving(false)
      return
    }
    setInvoiceDialog(false)
    setNotice('Supplier invoice recorded successfully.')
    setSaving(false)
    await loadData()
  }

  function openPayment(invoice: SupplierInvoice) {
    const balance = Number(invoice.total_minor) - Number(invoice.amount_paid_minor)
    const digits = currencyDigits(business.currency_code)
    setPaymentInvoice(invoice)
    setPaymentForm({
      amount: (balance / 10 ** digits).toFixed(digits),
      cash_account_id: cashAccounts[0]?.cash_account_id ?? '',
      payment_method: 'bank_transfer',
      reference: '',
      notes: '',
    })
    setError('')
  }

  async function recordPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || !paymentInvoice) return
    const amount = toMinorUnits(paymentForm.amount, business.currency_code)
    if (amount === null || Number(amount) <= 0) {
      setError('Enter a valid payment amount greater than zero.')
      return
    }
    const outstanding = Number(paymentInvoice.total_minor) - Number(paymentInvoice.amount_paid_minor)
    if (Number(amount) > outstanding) {
      setError('Payment cannot exceed this invoice’s outstanding balance.')
      return
    }
    if (!paymentForm.cash_account_id) {
      setError('Create or select an active cash account before recording this payment.')
      return
    }
    setSaving(true)
    setError('')
    const { error: paymentError } = await supabase.rpc('record_supplier_invoice_payment_to_account', {
      p_business_id: business.id,
      p_invoice_id: paymentInvoice.id,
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
    setPaymentInvoice(null)
    setNotice('Supplier payment recorded successfully.')
    setSaving(false)
    await loadData()
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">BUSINESS OPERATIONS / STAGE 2.9</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">Supplier Accounts & Payables</h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Track supplier invoices, outstanding bills, repayments and account statements.</p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => void loadData()} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">
            <RefreshCw size={16} className={loading ? 'animate-spin' : ''} /> Refresh
          </button>
          <button type="button" onClick={openInvoiceDialog} disabled={loading || suppliers.filter((s) => s.is_active).length === 0} className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
            <Plus size={16} /> Record invoice
          </button>
        </div>
      </div>

      {notice && <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200"><span className="flex items-center gap-2"><CheckCircle2 size={17} />{notice}</span><button type="button" onClick={() => setNotice('')} aria-label="Dismiss notice"><X size={16} /></button></div>}
      {error && <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">{error}</div>}

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"><p className="text-sm text-slate-500">Outstanding payables</p><p className="mt-2 text-xl font-bold text-amber-600">{formatMoney(totalOutstanding, business.currency_code)}</p><p className="mt-1 text-xs text-slate-500">Current supplier balances</p></div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"><p className="text-sm text-slate-500">Supplier invoices</p><p className="mt-2 text-xl font-bold text-slate-900 dark:text-white">{formatMoney(totalInvoiced, business.currency_code)}</p><p className="mt-1 text-xs text-slate-500">{invoices.length} invoices recorded</p></div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"><p className="text-sm text-slate-500">Payments made</p><p className="mt-2 text-xl font-bold text-emerald-600">{formatMoney(totalPaid, business.currency_code)}</p><p className="mt-1 text-xs text-slate-500">Recorded supplier repayments</p></div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"><p className="text-sm text-slate-500">Overdue invoices</p><p className="mt-2 text-xl font-bold text-rose-600">{formatMoney(overdueAmount, business.currency_code)}</p><p className="mt-1 text-xs text-slate-500">Past due date and not fully paid</p></div>
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(280px,0.85fr)_minmax(0,1.65fr)]">
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="border-b border-slate-200 p-4 dark:border-slate-800">
            <h2 className="font-semibold text-slate-900 dark:text-white">Supplier balances</h2>
            <div className="relative mt-3"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search suppliers" className="w-full rounded-lg border border-slate-300 bg-transparent py-2 pl-9 pr-3 text-sm outline-none focus:border-blue-500 dark:border-slate-700" /></div>
            <div className="mt-3 flex flex-wrap gap-2">
              {([['all','All'],['outstanding','Owing'],['overdue','Overdue'],['paid','Settled']] as const).map(([value,label]) => <button key={value} type="button" onClick={() => setFilter(value)} className={`rounded-full px-3 py-1 text-xs font-medium ${filter === value ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>{label}</button>)}
            </div>
          </div>
          {loading ? <div className="p-6 text-sm text-slate-500">Loading supplier accounts…</div> : visibleSuppliers.length === 0 ? <div className="p-6 text-sm text-slate-500">No suppliers match this view.</div> : (
            <div className="max-h-[620px] divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
              {visibleSuppliers.map((supplier) => <button key={supplier.id} type="button" onClick={() => setSelectedSupplierId(supplier.id)} className={`w-full p-4 text-left transition hover:bg-slate-50 dark:hover:bg-slate-800/60 ${selectedSupplierId === supplier.id ? 'bg-blue-50 dark:bg-blue-950/30' : ''}`}>
                <span className="flex items-start justify-between gap-3"><span className="min-w-0"><span className="block truncate font-semibold text-slate-900 dark:text-white">{supplier.name}</span><span className="mt-1 block text-xs text-slate-500">{supplier.is_active ? 'Active supplier' : 'Archived supplier'}</span></span><span className="shrink-0 text-right"><span className={`block font-semibold tabular-nums ${supplier.balance_minor > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>{formatMoney(Math.max(0, supplier.balance_minor), business.currency_code)}</span><span className="mt-1 block text-[11px] text-slate-500">{supplier.balance_minor > 0 ? 'Outstanding' : 'Settled'}</span></span></span>
              </button>)}
            </div>
          )}
        </section>

        <section className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          {!selectedSupplier ? <div className="flex min-h-72 flex-col items-center justify-center p-8 text-center"><Wallet size={34} className="text-slate-400" /><h2 className="mt-3 font-semibold text-slate-900 dark:text-white">Supplier statement</h2><p className="mt-1 max-w-sm text-sm text-slate-500">Choose a supplier to view invoices, payments and the running account balance.</p></div> : <>
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 p-4 dark:border-slate-800"><div><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Account statement</p><h2 className="mt-1 text-lg font-bold text-slate-900 dark:text-white">{selectedSupplier.name}</h2><p className="mt-1 text-sm text-slate-500">{outstandingInvoices.length} unpaid invoice{outstandingInvoices.length === 1 ? '' : 's'}</p></div><div className="text-right"><p className="text-xs text-slate-500">Current balance</p><p className="mt-1 text-xl font-bold text-amber-600">{formatMoney(Math.max(0, selectedSupplier.balance_minor), business.currency_code)}</p></div></div>
            {outstandingInvoices.length > 0 && <div className="border-b border-slate-200 p-4 dark:border-slate-800"><div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-100"><Clock3 size={16} className="text-amber-600" />Outstanding invoices</div><div className="space-y-2">{outstandingInvoices.map((invoice) => { const balance = Number(invoice.total_minor) - Number(invoice.amount_paid_minor); const overdue = !!invoice.due_date && invoice.due_date < today(); return <div key={invoice.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 dark:border-slate-700"><div><p className="text-sm font-semibold text-slate-900 dark:text-white">{invoice.invoice_number}</p><p className="mt-1 text-xs text-slate-500">Invoice {new Date(invoice.invoice_date + 'T00:00:00').toLocaleDateString()} · Due {invoice.due_date ? new Date(invoice.due_date + 'T00:00:00').toLocaleDateString() : 'Not set'}</p><p className={`mt-1 text-xs ${overdue ? 'text-rose-600' : 'text-slate-500'}`}>{overdue ? 'Overdue · ' : 'Outstanding · '}{formatMoney(balance, business.currency_code)}</p></div><button type="button" onClick={() => openPayment(invoice)} className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700"><CreditCard size={14} /> Record payment</button></div> })}</div></div>}
            <div className="overflow-x-auto"><table className="w-full min-w-[650px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500 dark:bg-slate-800/70"><tr><th className="px-4 py-3 font-semibold">Date / details</th><th className="px-4 py-3 text-right font-semibold">Debit</th><th className="px-4 py-3 text-right font-semibold">Credit</th><th className="px-4 py-3 text-right font-semibold">Balance</th></tr></thead><tbody className="divide-y divide-slate-100 dark:divide-slate-800">{selectedEntries.map((entry) => <tr key={entry.event_id}><td className="px-4 py-3"><div className="flex items-start gap-2">{entry.event_type === 'invoice' ? <ArrowUpRight size={16} className="mt-0.5 shrink-0 text-amber-600" /> : <ArrowDownLeft size={16} className="mt-0.5 shrink-0 text-emerald-600" />}<span><span className="block font-medium text-slate-900 dark:text-white">{entry.description}</span><span className="mt-1 block text-xs text-slate-500">{formatDate(entry.event_date)}</span></span></div></td><td className="px-4 py-3 text-right tabular-nums text-slate-700 dark:text-slate-200">{Number(entry.debit_minor) > 0 ? formatMoney(entry.debit_minor, business.currency_code) : '—'}</td><td className="px-4 py-3 text-right tabular-nums text-emerald-700 dark:text-emerald-300">{Number(entry.credit_minor) > 0 ? formatMoney(entry.credit_minor, business.currency_code) : '—'}</td><td className="px-4 py-3 text-right font-semibold tabular-nums text-slate-900 dark:text-white">{formatMoney(entry.balance_minor, business.currency_code)}</td></tr>)}{selectedEntries.length === 0 && <tr><td colSpan={4} className="px-4 py-10 text-center text-sm text-slate-500">No supplier invoices or payments yet.</td></tr>}</tbody></table></div>
            <div className="flex flex-wrap justify-between gap-3 border-t border-slate-200 p-4 text-xs text-slate-500"><span>Total invoices: {formatMoney(selectedSupplier.total_invoiced_minor, business.currency_code)}</span><span>Total payments: {formatMoney(selectedSupplier.total_paid_minor, business.currency_code)}</span></div>
          </>}
        </section>
      </div>

      {invoiceDialog && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"><section className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl dark:bg-slate-900"><div className="flex items-start justify-between gap-3"><div><h2 className="text-lg font-bold text-slate-900 dark:text-white">Record supplier invoice</h2><p className="mt-1 text-sm text-slate-500">Enter the invoice issued by your supplier.</p></div><button type="button" onClick={() => setInvoiceDialog(false)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Close invoice dialog"><X size={18} /></button></div>
        <form onSubmit={(event) => void createInvoice(event)} className="mt-4 space-y-4">
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Supplier<select required value={invoiceForm.supplier_contact_id} onChange={(event) => setInvoiceForm((current) => ({ ...current, supplier_contact_id: event.target.value, purchase_order_id: '' }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2.5 dark:border-slate-700"><option value="">Select supplier</option>{suppliers.filter((supplier) => supplier.is_active).map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</select></label>
          <div className="grid gap-3 sm:grid-cols-2"><label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Invoice number<input required maxLength={80} value={invoiceForm.invoice_number} onChange={(event) => setInvoiceForm((current) => ({ ...current, invoice_number: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2.5 dark:border-slate-700" /></label><label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Invoice date<input required type="date" value={invoiceForm.invoice_date} onChange={(event) => setInvoiceForm((current) => ({ ...current, invoice_date: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2.5 dark:border-slate-700" /></label></div>
          <div className="grid gap-3 sm:grid-cols-2"><label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Due date (optional)<input type="date" min={invoiceForm.invoice_date} value={invoiceForm.due_date} onChange={(event) => setInvoiceForm((current) => ({ ...current, due_date: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2.5 dark:border-slate-700" /></label><label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Link received purchase order<select value={invoiceForm.purchase_order_id} onChange={(event) => setInvoiceForm((current) => ({ ...current, purchase_order_id: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2.5 dark:border-slate-700"><option value="">No linked order</option>{eligibleOrders.map((order) => <option key={order.id} value={order.id}>{order.order_number} · {order.status.replace('_', ' ')}</option>)}</select></label></div>
          <div className="grid gap-3 sm:grid-cols-2"><label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Subtotal ({business.currency_code})<input required inputMode="decimal" value={invoiceForm.subtotal} onChange={(event) => setInvoiceForm((current) => ({ ...current, subtotal: event.target.value }))} placeholder="0.00" className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2.5 dark:border-slate-700" /></label><label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Tax ({business.currency_code})<input required inputMode="decimal" value={invoiceForm.tax} onChange={(event) => setInvoiceForm((current) => ({ ...current, tax: event.target.value }))} placeholder="0.00" className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2.5 dark:border-slate-700" /></label></div>
          <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Notes (optional)<textarea rows={3} maxLength={3000} value={invoiceForm.notes} onChange={(event) => setInvoiceForm((current) => ({ ...current, notes: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2.5 dark:border-slate-700" /></label>
          <div className="flex justify-end gap-2 pt-2"><button type="button" disabled={saving} onClick={() => setInvoiceDialog(false)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium dark:border-slate-700">Cancel</button><button type="submit" disabled={saving} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">{saving ? 'Saving…' : 'Save invoice'}</button></div>
        </form></section></div>}

      {paymentInvoice && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"><section className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl dark:bg-slate-900"><div className="flex items-start justify-between gap-3"><div><h2 className="text-lg font-bold text-slate-900 dark:text-white">Record supplier payment</h2><p className="mt-1 text-sm text-slate-500">{paymentInvoice.invoice_number}</p></div><button type="button" onClick={() => setPaymentInvoice(null)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Close payment dialog"><X size={18} /></button></div>
        <div className="mt-4 rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-800"><div className="flex justify-between gap-3"><span className="text-slate-500">Invoice total</span><strong>{formatMoney(paymentInvoice.total_minor, business.currency_code)}</strong></div><div className="mt-2 flex justify-between gap-3"><span className="text-slate-500">Already paid</span><strong>{formatMoney(paymentInvoice.amount_paid_minor, business.currency_code)}</strong></div><div className="mt-2 flex justify-between gap-3"><span className="text-slate-500">Outstanding</span><strong className="text-amber-600">{formatMoney(Number(paymentInvoice.total_minor) - Number(paymentInvoice.amount_paid_minor), business.currency_code)}</strong></div></div>
        <form onSubmit={(event) => void recordPayment(event)} className="mt-4 space-y-4"><label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Amount paid ({business.currency_code})<input required inputMode="decimal" value={paymentForm.amount} onChange={(event) => setPaymentForm((current) => ({ ...current, amount: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2.5 dark:border-slate-700" placeholder="0.00" /></label><label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Cash / bank account<select required value={paymentForm.cash_account_id} onChange={(event) => setPaymentForm((current) => ({ ...current, cash_account_id: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2.5 dark:border-slate-700"><option value="">Choose an account</option>{cashAccounts.map((account) => <option key={account.cash_account_id} value={account.cash_account_id}>{account.name} · {account.account_type.replace('_', ' ')} · {formatMoney(account.balance_minor, business.currency_code)}</option>)}</select></label><label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Payment method<select value={paymentForm.payment_method} onChange={(event) => setPaymentForm((current) => ({ ...current, payment_method: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2.5 dark:border-slate-700"><option value="cash">Cash</option><option value="mobile_money">Mobile money</option><option value="card">Card</option><option value="bank_transfer">Bank transfer</option><option value="other">Other</option></select></label><label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Reference (optional)<input maxLength={160} value={paymentForm.reference} onChange={(event) => setPaymentForm((current) => ({ ...current, reference: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2.5 dark:border-slate-700" /></label><label className="block text-sm font-medium text-slate-700 dark:text-slate-200">Notes (optional)<textarea rows={3} maxLength={1000} value={paymentForm.notes} onChange={(event) => setPaymentForm((current) => ({ ...current, notes: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2.5 dark:border-slate-700" /></label><div className="flex justify-end gap-2 pt-2"><button type="button" disabled={saving} onClick={() => setPaymentInvoice(null)} className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium dark:border-slate-700">Cancel</button><button type="submit" disabled={saving || !cashAccounts.length} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">{saving ? 'Saving…' : 'Save payment'}</button></div></form>
      </section></div>}
    </div>
  )
}
