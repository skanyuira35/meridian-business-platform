
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  Check,
  Eye,
  FileText,
  Plus,
  Printer,
  Search,
  X,
  CreditCard,
  ShoppingCart,
  RefreshCw,
} from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { supabase } from '../lib/Supabase'
import { useBusinessLocation } from '../contexts/LocationContext'

interface Business {
  id: string
  name: string
  currency_code: string
}

interface CatalogueItem {
  id: string
  name: string
  item_type: 'product' | 'service'
  sku: string | null
  unit_label: string
  selling_price_minor: string | number
  is_active: boolean
}

interface CashAccountOption {
  cash_account_id: string
  name: string
  account_type: string
  balance_minor: number | string
  currency_code: string
}

interface Contact {
  id: string
  name: string
  is_customer: boolean
  is_active: boolean
}

interface SaleItem {
  id?: string
  catalog_item_id: string
  item_name_snapshot?: string
  item_type_snapshot?: 'product' | 'service'
  quantity: number | string
  unit_price_minor: number | string
  line_discount_minor: number | string
  line_tax_minor: number | string
  line_total_minor?: number | string
}

interface SaleReturn {
  id: string
  sale_id: string
  total_minor: number | string
  subtotal_minor: number | string
  discount_minor: number | string
  refunded_minor: number | string
  credit_note_id: string | null
}

interface CreditNote {
  id: string
  source_return_id: string
  issued_minor: number | string
}

interface Sale {
  id: string
  business_id: string
  location_id: string
  sale_number: string
  receipt_number: string | null
  sale_date: string
  status: 'draft' | 'completed' | 'voided'
  customer_contact_id: string | null
  subtotal_minor: number | string
  discount_minor: number | string
  sale_level_discount_minor?: number | string
  tax_minor: number | string
  total_minor: number | string
  amount_paid_minor: number | string
  notes: string | null
  created_at: string
  sale_items?: SaleItem[]
  sale_payments?: Payment[]
}

interface Payment {
  id: string
  amount_minor: number | string
  payment_method: string
  reference: string | null
  notes: string | null
  received_at: string
}

interface SaleFormItem {
  catalog_item_id: string
  quantity: string
  unit_price: string
  discount: string
  tax: string
}

interface SaleForm {
  customer_contact_id: string
  sale_date: string
  notes: string
  discount: string
  items: SaleFormItem[]
}

const emptySaleForm: SaleForm = {
  customer_contact_id: '',
  sale_date: new Date().toISOString().slice(0, 10),
  notes: '',
  discount: '0',
  items: [],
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

function formatMoney(
  value: string | number | null | undefined,
  currency: string,
): string {
  if (value === null || value === undefined || value === '') {
    return '—'
  }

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

function formatDate(value: string): string {
  if (!value) return '—'

  return new Date(`${value.slice(0, 10)}T00:00:00`).toLocaleDateString()
}

function calculateLineTotal(item: SaleFormItem, currency: string): number {
  const quantity = Number(item.quantity)
  const price = Number(toMinorUnits(item.unit_price, currency) ?? 0)
  const discount = Number(toMinorUnits(item.discount || '0', currency) ?? 0)
  const tax = Number(toMinorUnits(item.tax || '0', currency) ?? 0)

  if (!Number.isFinite(quantity) || quantity <= 0) return 0

  return Math.max(0, Math.round(quantity * price) - discount + tax)
}

export default function Sales({ business }: { business: Business }) {
  const { user } = useAuth()
  const { allLocations, selectedLocation, selectedLocationId } = useBusinessLocation()

  const [sales, setSales] = useState<Sale[]>([])
  const [saleReturns, setSaleReturns] = useState<SaleReturn[]>([])
  const [creditNotes, setCreditNotes] = useState<CreditNote[]>([])
  const [catalogue, setCatalogue] = useState<CatalogueItem[]>([])
  const [customers, setCustomers] = useState<Contact[]>([])
  const [cashAccounts, setCashAccounts] = useState<CashAccountOption[]>([])
  const [role, setRole] = useState('')

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')

  const [saleDialog, setSaleDialog] = useState(false)
  const [paymentDialog, setPaymentDialog] = useState(false)
  const [detailsDialog, setDetailsDialog] = useState(false)

  const [editingSale, setEditingSale] = useState<Sale | null>(null)
  const [selectedSale, setSelectedSale] = useState<Sale | null>(null)

  const [saleForm, setSaleForm] = useState<SaleForm>(emptySaleForm)

  const [paymentForm, setPaymentForm] = useState({
    amount: '',
    cash_account_id: '',
    payment_method: 'cash',
    reference: '',
    notes: '',
  })

  const canManage = ['owner', 'admin', 'manager', 'accountant'].includes(role)

  async function loadData() {
    if (!supabase || !user) {
      setError('Your Supabase connection is unavailable.')
      setLoading(false)
      return
    }

    setLoading(true)
    setError('')

    const [salesResult, catalogueResult, customersResult, cashAccountsResult, roleResult, returnsResult] =
      await Promise.all([
        supabase
          .from('sales')
          .select('*, sale_items(*), sale_payments(*)')
          .eq('business_id', business.id)
          .order('created_at', { ascending: false }),

        supabase
          .from('location_catalog_items')
          .select('catalog_items(*)')
          .eq('business_id', business.id)
          .eq('location_id', selectedLocationId),

        supabase
          .from('business_contacts')
          .select('id, name, is_customer, is_active')
          .eq('business_id', business.id)
          .eq('is_customer', true)
          .eq('is_active', true)
          .order('name'),

        supabase
          .from('cash_account_balances')
          .select('cash_account_id, name, account_type, balance_minor, currency_code')
          .eq('business_id', business.id)
          .eq('is_active', true)
          .eq('currency_code', business.currency_code)
          .order('name'),

        supabase
          .from('business_memberships')
          .select('role')
          .eq('business_id', business.id)
          .eq('user_id', user.id)
          .maybeSingle(),

        supabase
          .from('sales_returns')
          .select('id, sale_id, total_minor, subtotal_minor, discount_minor, refunded_minor, credit_note_id')
          .eq('business_id', business.id)
          .eq('status', 'completed'),
      ])

    if (salesResult.error || catalogueResult.error || customersResult.error || cashAccountsResult.error || returnsResult.error) {
      setError(
        salesResult.error?.message ??
        catalogueResult.error?.message ??
        customersResult.error?.message ??
        cashAccountsResult.error?.message ??
        returnsResult.error?.message ??
        'Could not load sales data.',
      )
      setLoading(false)
      return
    }

    setSales((salesResult.data ?? []) as Sale[])
    const returnRows = (returnsResult.data ?? []) as SaleReturn[]
    setSaleReturns(returnRows)
    const returnIds = returnRows.map(item => item.id)
    if (returnIds.length) {
      const notesResult = await supabase
        .from('customer_credit_notes')
        .select('id, source_return_id, issued_minor')
        .eq('business_id', business.id)
        .in('source_return_id', returnIds)
      if (notesResult.error) {
        setError(notesResult.error.message)
        setCreditNotes([])
      } else {
        setCreditNotes((notesResult.data ?? []) as CreditNote[])
      }
    } else {
      setCreditNotes([])
    }
    setCatalogue((catalogueResult.data ?? []).flatMap((row: any) => row.catalog_items ? [row.catalog_items as CatalogueItem] : []))
    setCustomers((customersResult.data ?? []) as Contact[])
    setCashAccounts((cashAccountsResult.data ?? []) as CashAccountOption[])
    setRole(roleResult.data?.role ?? '')

    setLoading(false)
  }

  useEffect(() => {
    void loadData()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [business.id, user?.id, selectedLocationId])

  const visibleSales = useMemo(() => {
    const search = query.trim().toLowerCase()

    return sales.filter((sale) => {
      if (statusFilter !== 'all' && sale.status !== statusFilter) {
        return false
      }

      if (!search) return true

      return [
        sale.sale_number,
        sale.receipt_number,
        sale.notes,
      ].some((value) => value?.toLowerCase().includes(search))
    })
  }, [sales, query, statusFilter])

  const completedSales = sales.filter(
    (sale) => sale.status === 'completed',
  )

  function adjustedOutstanding(sale: Sale): number {
    const returnReduction = saleReturns
      .filter(item => item.sale_id === sale.id)
      .reduce((sum, item) => {
        const note = creditNotes.find(candidate => candidate.source_return_id === item.id)
        return sum + Math.max(0, Number(item.total_minor) - Number(item.refunded_minor) - Number(note?.issued_minor ?? 0))
      }, 0)
    return Math.max(0, Number(sale.total_minor) - Number(sale.amount_paid_minor) - returnReduction)
  }

  const totalSales = completedSales.reduce(
    (sum, sale) => sum + Number(sale.subtotal_minor) - Number(sale.discount_minor),
    0,
  ) - saleReturns.reduce((sum, item) => sum + Number(item.subtotal_minor) - Number(item.discount_minor), 0)

  const totalOutstanding = completedSales.reduce(
    (sum, sale) => sum + adjustedOutstanding(sale),
    0,
  )

  const draftCount = sales.filter(
    (sale) => sale.status === 'draft',
  ).length

  function openNewSale() {
    setEditingSale(null)
    setSaleForm({
      ...emptySaleForm,
      sale_date: new Date().toISOString().slice(0, 10),
    })
    setError('')
    setNotice('')
    setSaleDialog(true)
}
  
  function openEditSale(sale: Sale) {
    setEditingSale(sale)

    const digits = currencyDigits(business.currency_code)
    const scale = 10 ** digits

    setSaleForm({
      customer_contact_id: sale.customer_contact_id ?? '',
      sale_date: sale.sale_date.slice(0, 10),
      notes: sale.notes ?? '',
      discount: (Number(sale.sale_level_discount_minor ?? 0) / scale).toFixed(digits),
      items: (sale.sale_items ?? []).map((item) => ({
        catalog_item_id: item.catalog_item_id,
        quantity: String(item.quantity),
        unit_price: (
          Number(item.unit_price_minor) / scale
        ).toFixed(digits),
        discount: (
          Number(item.line_discount_minor) / scale
        ).toFixed(digits),
        tax: (
          Number(item.line_tax_minor) / scale
        ).toFixed(digits),
      })),
    })

    setError('')
    setNotice('')
    setSaleDialog(true)
  }

  function addSaleItem() {
    setSaleForm((prev) => ({
      ...prev,
      items: [
        ...prev.items,
        {
          catalog_item_id: '',
          quantity: '1',
          unit_price: '',
          discount: '0',
          tax: '0',
        },
      ],
    }))
  }

  function updateSaleItem(
    index: number,
    changes: Partial<SaleFormItem>,
  ) {
    setSaleForm((prev) => ({
      ...prev,
      items: prev.items.map((item, itemIndex) =>
        itemIndex === index ? { ...item, ...changes } : item,
      ),
    }))
  }

  function removeSaleItem(index: number) {
    setSaleForm((prev) => ({
      ...prev,
      items: prev.items.filter((_, itemIndex) => itemIndex !== index),
    }))
  }

  function chooseCatalogueItem(index: number, itemId: string) {
    const selected = catalogue.find((item) => item.id === itemId)

    updateSaleItem(index, {
      catalog_item_id: itemId,
      unit_price: selected
        ? (
            Number(selected.selling_price_minor) /
            10 ** currencyDigits(business.currency_code)
          ).toFixed(currencyDigits(business.currency_code))
        : '',
    })
  }

  const formSubtotal = saleForm.items.reduce(
    (sum, item) => sum + Math.max(
      0,
      Math.round(
        Number(item.quantity) *
        Number(toMinorUnits(item.unit_price, business.currency_code) ?? 0),
      ),
    ),
    0,
  )

  const formLineAdjustments = saleForm.items.reduce(
    (sum, item) => sum +
      Number(toMinorUnits(item.tax || '0', business.currency_code) ?? 0) -
      Number(toMinorUnits(item.discount || '0', business.currency_code) ?? 0),
    0,
  )

  const formDiscountableSubtotal = saleForm.items.reduce((sum, item) => {
    const quantity = Number(item.quantity)
    const unitPrice = Number(toMinorUnits(item.unit_price, business.currency_code) ?? 0)
    const lineDiscount = Number(toMinorUnits(item.discount || '0', business.currency_code) ?? 0)
    if (!Number.isFinite(quantity) || quantity <= 0) return sum
    const lineSubtotal = Math.max(0, Math.round(quantity * unitPrice))
    return sum + Math.max(0, lineSubtotal - lineDiscount)
  }, 0)

  const formDiscount = Number(
    toMinorUnits(saleForm.discount || '0', business.currency_code) ?? 0,
  )

  const formTotal = Math.max(
    0,
    formSubtotal + formLineAdjustments - formDiscount,
  )

  async function saveSale(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (!supabase) return

    if (saleForm.items.length === 0) {
      setError('Add at least one product or service.')
      return
    }

    const items = []

    for (const item of saleForm.items) {
      const quantity = Number(item.quantity)
      const unitPrice = toMinorUnits(
        item.unit_price,
        business.currency_code,
      )
      const lineDiscount = toMinorUnits(
        item.discount || '0',
        business.currency_code,
      )
      const lineTax = toMinorUnits(
        item.tax || '0',
        business.currency_code,
      )

      if (
        !item.catalog_item_id ||
        !Number.isFinite(quantity) ||
        quantity <= 0 ||
        unitPrice === null ||
        lineDiscount === null ||
        lineTax === null
      ) {
        setError('Check every item, quantity, price, discount and tax.')
        return
      }

      items.push({
        catalog_item_id: item.catalog_item_id,
        quantity,
        unit_price_minor: unitPrice,
        line_discount_minor: lineDiscount,
        line_tax_minor: lineTax,
      })
    }

    const discount = toMinorUnits(
      saleForm.discount || '0',
      business.currency_code,
    )

    if (discount === null) {
      setError('Enter a valid sale discount.')
      return
    }

    if (Number(discount) > formDiscountableSubtotal) {
      setError('Overall sale discount cannot exceed the item subtotal after line discounts.')
      return
    }

    setSaving(true)
    setError('')

    const { data: savedSaleId, error: saveError } = await supabase.rpc('save_sale', {
      p_business_id: business.id,
      p_sale_id: editingSale?.id ?? null,
      p_sale_number:
  editingSale?.sale_number ??
  `SALE-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`,
      p_sale_date: saleForm.sale_date,
      p_customer_contact_id: saleForm.customer_contact_id || null,
      p_notes: saleForm.notes.trim() || null,
      p_items: items,
      p_sale_level_discount_minor: discount,
    })

    if (saveError) {
      setError(saveError.message)
      setSaving(false)
      return
    }

    const saleId = editingSale?.id ?? (typeof savedSaleId === 'string' ? savedSaleId : '')
    if (!saleId || !selectedLocationId) {
      setError('The sale was saved, but its location could not be confirmed. Refresh and check the draft before completing it.')
      setSaving(false)
      await loadData()
      return
    }
    const { error: locationError } = await supabase.rpc('update_sale_location', {
      p_business_id: business.id,
      p_sale_id: saleId,
      p_location_id: selectedLocationId,
    })
    if (locationError) {
      setError('The sale draft was saved, but its location was not updated: ' + locationError.message)
      setSaving(false)
      await loadData()
      return
    }

    setSaleDialog(false)
    setNotice(
      editingSale ? 'Sale draft updated.' : 'Sale draft created.',
    )
    setSaving(false)

    await loadData()
  }

  async function completeSale(sale: Sale) {
    if (!supabase) return

    if (
      !window.confirm(
        `Complete sale ${sale.sale_number}? This will deduct stock for products and generate a receipt.`,
      )
    ) return

    setSaving(true)
    setError('')

    const { data, error: completeError } = await supabase.rpc(
      'complete_sale',
      {
        p_business_id: business.id,
        p_sale_id: sale.id,
      },
    )

    if (completeError) {
      setError(completeError.message)
      setSaving(false)
      return
    }

    setNotice(`Sale completed. Receipt: ${data}`)
    setSaving(false)

    await loadData()
  }

  function openPayment(sale: Sale) {
    setSelectedSale(sale)

    const digits = currencyDigits(business.currency_code)
    const outstanding = adjustedOutstanding(sale)

    setPaymentForm({
      amount: (outstanding / 10 ** digits).toFixed(digits),
      cash_account_id: cashAccounts[0]?.cash_account_id ?? '',
      payment_method: 'cash',
      reference: '',
      notes: '',
    })

    setError('')
    setPaymentDialog(true)
  }

  async function recordPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (!supabase || !selectedSale) return

    const amount = toMinorUnits(
      paymentForm.amount,
      business.currency_code,
    )

    if (amount === null || Number(amount) <= 0) {
      setError('Enter a valid payment amount greater than zero.')
      return
    }

    if (!paymentForm.cash_account_id) {
      setError('Create or select an active cash account before recording this payment.')
      return
    }

    setSaving(true)
    setError('')

    const { error: paymentError } = await supabase.rpc(
      'record_sale_payment_to_account',
      {
        p_business_id: business.id,
        p_sale_id: selectedSale.id,
        p_cash_account_id: paymentForm.cash_account_id,
        p_amount_minor: amount,
        p_payment_method: paymentForm.payment_method,
        p_reference: paymentForm.reference.trim() || null,
        p_notes: paymentForm.notes.trim() || null,
      },
    )

    if (paymentError) {
      setError(paymentError.message)
      setSaving(false)
      return
    }

    setPaymentDialog(false)
    setNotice('Payment recorded successfully.')
    setSaving(false)

    await loadData()
  }

  function openSaleDetails(sale: Sale) {
    setSelectedSale(sale)
    setDetailsDialog(true)
  }

  function printReceipt(sale: Sale) {
    const customer = customers.find(
      (contact) => contact.id === sale.customer_contact_id,
    )

    const payments = sale.sale_payments ?? []
    const items = sale.sale_items ?? []

    const receiptWindow = window.open('', '_blank', 'width=700,height=800')

    if (!receiptWindow) {
      setError('Allow pop-ups to print the receipt.')
      return
    }

    const money = (value: string | number) =>
      formatMoney(value, business.currency_code)

    receiptWindow.document.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <title>Receipt ${sale.receipt_number ?? sale.sale_number}</title>
        <style>
          body { font-family: Arial, sans-serif; max-width: 600px; margin: 30px auto; padding: 20px; color: #222; }
          h1, h2, p { margin: 5px 0; }
          .center { text-align: center; }
          .muted { color: #666; font-size: 13px; }
          hr { border: 0; border-top: 1px dashed #aaa; margin: 18px 0; }
          table { width: 100%; border-collapse: collapse; margin: 15px 0; }
          th, td { padding: 9px 4px; border-bottom: 1px solid #ddd; text-align: left; }
          .right { text-align: right; }
          .total { font-size: 20px; font-weight: bold; }
          @media print { body { margin: 0; } }
        </style>
      </head>
      <body>
        <div class="center">
          <h1>${business.name}</h1>
          <p class="muted">SALES RECEIPT</p>
          <h2>${sale.receipt_number ?? sale.sale_number}</h2>
        </div>
        <hr />
        <p><strong>Date:</strong> ${formatDate(sale.sale_date)}</p>
        <p><strong>Customer:</strong> ${customer?.name ?? 'Walk-in customer'}</p>
        <p><strong>Location:</strong> ${allLocations.find(location => location.id === sale.location_id)?.name ?? 'Unknown location'}</p>
        <hr />
        <table>
          <thead><tr><th>Item</th><th>Qty</th><th class="right">Total</th></tr></thead>
          <tbody>
            ${items.map((item) => `
              <tr>
                <td>${item.item_name_snapshot ?? 'Item'}</td>
                <td>${item.quantity}</td>
                <td class="right">${money(item.line_total_minor ?? 0)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
        <hr />
        <p>Subtotal: <span class="right">${money(sale.subtotal_minor)}</span></p>
        <p>Line discounts: <span class="right">${money(Number(sale.discount_minor) - Number(sale.sale_level_discount_minor ?? 0))}</span></p>
        <p>Overall sale discount: <span class="right">${money(sale.sale_level_discount_minor ?? 0)}</span></p>
        <p>Total discounts: <span class="right">${money(sale.discount_minor)}</span></p>
        <p>Tax: <span class="right">${money(sale.tax_minor)}</span></p>
        <p class="total">Total: ${money(sale.total_minor)}</p>
        <p>Paid: ${money(sale.amount_paid_minor)}</p>
        <p>Balance: ${money(
          adjustedOutstanding(sale),
        )}</p>
        <hr />
        <h3>Payments</h3>
        ${payments.length
          ? payments.map((payment) => `
            <p>${payment.payment_method} — ${money(payment.amount_minor)}</p>
          `).join('')
          : '<p>No payments recorded.</p>'}
        <hr />
        <p class="center muted">Thank you for your business.</p>
        <script>window.onload = () => window.print()</script>
      </body>
      </html>
    `)

    receiptWindow.document.close()
      }
        
  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
            Sales & Receipts
          </h1>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
            Manage sales, payments and customer receipts. New drafts use the active location: {selectedLocation?.name ?? 'loading'}.
          </p>
          {role && (
            <p className="mt-1 text-xs text-gray-400 dark:text-gray-300">
              Access: {role}{canManage ? ' · Management' : ''}
            </p>
          )}
        </div>

        <div className="flex gap-2">
          <button
            onClick={() => void loadData()}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-gray-800"
          >
            <RefreshCw size={16} />
            Refresh
          </button>

          <button
            onClick={openNewSale}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-700 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
          >
            <Plus size={17} />
            New Sale
          </button>
        </div>
      </div>

      {/* Notifications */}
      {error && (
        <div className="flex items-start justify-between gap-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          <span>{error}</span>
          <button onClick={() => setError('')} aria-label="Dismiss error">
            <X size={17} />
          </button>
        </div>
      )}

      {notice && (
        <div className="flex items-start justify-between gap-3 rounded-lg border border-green-200 bg-green-50 p-3 text-sm text-emerald-700 dark:border-green-900 dark:bg-emerald-950/40 dark:text-emerald-300">
          <span>{notice}</span>
          <button onClick={() => setNotice('')} aria-label="Dismiss notice">
            <X size={17} />
          </button>
        </div>
      )}

      {/* Summary cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900 dark:text-white">
          <div className="flex items-center gap-2 text-sm text-gray-500 dark:text-gray-400">
            <ShoppingCart size={17} />
            Completed sales
          </div>
          <p className="mt-3 text-2xl font-bold">
            {completedSales.length}
          </p>
        </div>

        <div className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900 dark:text-white">
          <div className="text-sm text-gray-500 dark:text-gray-400">Sales revenue after returns</div>
          <p className="mt-3 text-xl font-bold">
            {formatMoney(totalSales, business.currency_code)}
          </p>
        </div>

        <div className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900 dark:text-white">
          <div className="text-sm text-gray-500 dark:text-gray-400">Outstanding balance</div>
          <p className="mt-3 text-xl font-bold text-amber-700 dark:text-amber-300">
            {formatMoney(totalOutstanding, business.currency_code)}
          </p>
        </div>

        <div className="rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900 dark:text-white">
          <div className="text-sm text-gray-500 dark:text-gray-400">Draft sales</div>
          <p className="mt-3 text-2xl font-bold">{draftCount}</p>
        </div>
      </div>

      {/* Search and filters */}
      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative flex-1">
          <Search
            size={17}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 dark:text-gray-300"
          />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search sale or receipt number..."
            className="w-full rounded-lg border border-gray-300 bg-white py-2.5 pl-10 pr-3 text-sm dark:border-gray-700 dark:bg-gray-900 dark:text-white"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
          className="rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm dark:border-gray-700 dark:bg-gray-900 dark:text-white"
        >
          <option value="all">All sales</option>
          <option value="draft">Drafts</option>
          <option value="completed">Completed</option>
          <option value="voided">Voided</option>
        </select>
      </div>

      {/* Sales table */}
      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900 dark:text-white">
        <div className="flex items-center justify-between border-b border-gray-200 px-4 py-4 dark:border-gray-800">
          <h2 className="font-semibold">Sales register</h2>
          <span className="text-xs text-gray-500 dark:text-gray-400">
            {visibleSales.length} records
          </span>
        </div>

        {loading ? (
          <div className="p-10 text-center text-sm text-gray-500 dark:text-gray-400">
            Loading sales...
          </div>
        ) : visibleSales.length === 0 ? (
          <div className="p-10 text-center">
            <ShoppingCart
              size={35}
              className="mx-auto mb-3 text-gray-400 dark:text-gray-300"
            />
            <p className="font-medium">No sales found</p>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
              Create your first sale to get started.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-gray-50 text-xs uppercase text-gray-500 dark:text-gray-400 dark:bg-gray-800/60">
                <tr>
                  <th className="px-4 py-3">Sale</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Location</th>
                  <th className="px-4 py-3">Total</th>
                  <th className="px-4 py-3">Paid</th>
                  <th className="px-4 py-3">Balance</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                {visibleSales.map((sale) => {
                  const balance = Math.max(
                    0,
                    Number(sale.total_minor) -
                    Number(sale.amount_paid_minor),
                  )

                  return (
                    <tr key={sale.id} className="hover:bg-gray-50 dark:hover:bg-gray-800/40">
                      <td className="px-4 py-3">
                        <p className="font-semibold">{sale.sale_number}</p>
                        {sale.receipt_number && (
                          <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                            {sale.receipt_number}
                          </p>
                        )}
                      </td>

                      <td className="px-4 py-3 whitespace-nowrap">
                        {formatDate(sale.sale_date)}
                      </td>

                      <td className="px-4 py-3 whitespace-nowrap">
                        {allLocations.find(location => location.id === sale.location_id)?.name ?? 'Unknown location'}
                      </td>

                      <td className="px-4 py-3 font-medium whitespace-nowrap">
                        {formatMoney(sale.total_minor, business.currency_code)}
                      </td>

                      <td className="px-4 py-3 whitespace-nowrap">
                        {formatMoney(sale.amount_paid_minor, business.currency_code)}
                      </td>

                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className={balance > 0 ? 'font-semibold text-amber-700 dark:text-amber-300' : 'text-emerald-700 dark:text-emerald-300'}>
                          {formatMoney(balance, business.currency_code)}
                        </span>
                      </td>

                      <td className="px-4 py-3">
                        <span
                          className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${
                            sale.status === 'completed'
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                              : sale.status === 'draft'
                                ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                                : 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300'
                          }`}
                        >
                          {sale.status}
                        </span>
                      </td>

                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-1">
                          <button
                            onClick={() => openSaleDetails(sale)}
                            title="View details"
                            className="rounded-lg p-2 hover:bg-gray-100 dark:hover:bg-gray-700"
                          >
                            <Eye size={17} />
                          </button>

                          {sale.status === 'draft' && (
                            <>
                              <button
                                onClick={() => openEditSale(sale)}
                                title="Edit draft"
                                className="rounded-lg p-2 hover:bg-gray-100 dark:hover:bg-gray-700"
                              >
                                <FileText size={17} />
                              </button>

                              <button
                                onClick={() => void completeSale(sale)}
                                disabled={saving}
                                title="Complete sale"
                                className="rounded-lg p-2 text-emerald-700 dark:text-emerald-300 hover:bg-green-50 dark:hover:bg-green-950"
                              >
                                <Check size={17} />
                              </button>
                            </>
                          )}

                          {sale.status === 'completed' && (
                            <>
                              {balance > 0 && (
                                <button
                                  onClick={() => openPayment(sale)}
                                  title="Record payment"
                                  className="rounded-lg p-2 text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-700"
                                >
                                  <CreditCard size={17} />
                                </button>
                              )}

                              <button
                                onClick={() => printReceipt(sale)}
                                title="Print receipt"
                                className="rounded-lg p-2 hover:bg-gray-100 dark:hover:bg-gray-700"
                              >
                                <Printer size={17} />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* New / Edit Sale Dialog */}
      {saleDialog && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-3 sm:p-6">
          <div className="my-auto w-full max-w-3xl rounded-2xl bg-white p-5 shadow-xl dark:bg-gray-900 dark:text-white">
            <div className="mb-5 flex items-center justify-between">
              <div>
                <h2 className="text-xl font-bold">
                  {editingSale ? 'Edit Sale Draft' : 'Create New Sale'}
                </h2>
                <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                  Add products or services and review the total.
                </p>
              </div>

              <button
                onClick={() => setSaleDialog(false)}
                className="rounded-lg p-2 hover:bg-gray-100 dark:hover:bg-gray-800"
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={(event) => void saveSale(event)} className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block text-sm font-medium">
                  Customer
                  <select
                    value={saleForm.customer_contact_id}
                    onChange={(event) =>
                      setSaleForm((prev) => ({
                        ...prev,
                        customer_contact_id: event.target.value,
                      }))
                    }
                    className="mt-1.5 w-full rounded-lg border border-gray-300 bg-white p-2.5 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                  >
                    <option value="">Walk-in customer</option>
                    {customers.map((customer) => (
                      <option key={customer.id} value={customer.id}>
                        {customer.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block text-sm font-medium">
                  Sale date
                  <input
                    type="date"
                    required
                    value={saleForm.sale_date}
                    onChange={(event) =>
                      setSaleForm((prev) => ({
                        ...prev,
                        sale_date: event.target.value,
                      }))
                    }
                    className="mt-1.5 w-full rounded-lg border border-gray-300 bg-white p-2.5 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                  />
                </label>
              </div>

              <div className="flex items-center justify-between">
                <h3 className="font-semibold">Sale items</h3>
                <button
                  type="button"
                  onClick={addSaleItem}
                  className="inline-flex items-center gap-1 rounded-lg  bg-slate-100 px-3 py-2 text-sm font-semibold text-slate-800 dark:bg-slate-700 dark:text-white"
                >
                  <Plus size={16} />
                  Add item
                </button>
              </div>

              {saleForm.items.length === 0 && (
                <div className="rounded-lg border border-dashed border-gray-300 p-6 text-center text-sm text-gray-500 dark:text-gray-400 dark:border-gray-700">
                  No items added yet. Select Add item to begin.
                </div>
              )}

              <div className="space-y-3">
                {saleForm.items.map((item, index) => (
                  <div
                    key={index}
                    className="rounded-xl border border-gray-200 p-3 dark:border-gray-700"
                  >
                    <div className="mb-3 flex items-center justify-between">
                      <span className="text-sm font-semibold">
                        Item {index + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeSaleItem(index)}
                        className="rounded-lg p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-950"
                      >
                        <X size={17} />
                      </button>
                    </div>

                    <label className="block text-sm font-medium">
                      Product or service
                      <select
                        required
                        value={item.catalog_item_id}
                        onChange={(event) =>
                          chooseCatalogueItem(index, event.target.value)
                        }
                        className="mt-1 w-full rounded-lg border border-gray-300 bg-white p-2.5 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                      >
                        <option value="">Select item</option>
                        {catalogue.map((catalogueItem) => (
                          <option
                            key={catalogueItem.id}
                            value={catalogueItem.id}
                          >
                            {catalogueItem.name} · {catalogueItem.item_type}
                          </option>
                        ))}
                      </select>
                    </label>

                    <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <label className="text-xs font-medium text-gray-500 dark:text-gray-400">
                        Quantity
                        <input
                          type="number"
                          min="0.0001"
                          step="0.0001"
                          required
                          value={item.quantity}
                          onChange={(event) =>
                            updateSaleItem(index, { quantity: event.target.value })
                          }
                          className="mt-1 w-full rounded-lg border border-gray-300 bg-white p-2.5 text-sm text-gray-900 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                        />
                      </label>

                      <label className="text-xs font-medium text-gray-500 dark:text-gray-400">
                        Unit price
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          required
                          value={item.unit_price}
                          onChange={(event) =>
                            updateSaleItem(index, { unit_price: event.target.value })
                          }
                          className="mt-1 w-full rounded-lg border border-gray-300 bg-white p-2.5 text-sm text-gray-900 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                        />
                      </label>

                      <label className="text-xs font-medium text-gray-500 dark:text-gray-400">
                        Discount
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={item.discount}
                          onChange={(event) =>
                            updateSaleItem(index, { discount: event.target.value })
                          }
                          className="mt-1 w-full rounded-lg border border-gray-300 bg-white p-2.5 text-sm text-gray-900 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                        />
                      </label>

                      <label className="text-xs font-medium text-gray-500 dark:text-gray-400">
                        Tax
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={item.tax}
                          onChange={(event) =>
                            updateSaleItem(index, { tax: event.target.value })
                          }
                          className="mt-1 w-full rounded-lg border border-gray-300 bg-white p-2.5 text-sm text-gray-900 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                        />
                      </label>
                    </div>

                    <p className="mt-3 text-right text-sm font-semibold">
                      Line total:{' '}
                      {formatMoney(
                        calculateLineTotal(item, business.currency_code),
                        business.currency_code,
                      )}
                    </p>
                  </div>
                ))}
               </div>
              <label className="block text-sm font-medium">
                Overall sale discount
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={saleForm.discount}
                  onChange={(event) =>
                    setSaleForm((prev) => ({
                      ...prev,
                      discount: event.target.value,
                    }))
                  }
                  className="mt-1.5 w-full rounded-lg border border-gray-300 bg-white p-2.5 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                />
              </label>

              <label className="block text-sm font-medium">
                Notes
                <textarea
                  rows={2}
                  value={saleForm.notes}
                  onChange={(event) =>
                    setSaleForm((prev) => ({
                      ...prev,
                      notes: event.target.value,
                    }))
                  }
                  placeholder="Optional sale notes..."
                  className="mt-1.5 w-full rounded-lg border border-gray-300 bg-white p-2.5 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                />
              </label>

              <div className="rounded-xl bg-gray-50 p-4 dark:bg-gray-800 dark:text-white">
                <div className="flex justify-between text-sm text-gray-500 dark:text-gray-400">
                  <span>Subtotal</span>
                  <span>{formatMoney(formSubtotal, business.currency_code)}</span>
                </div>
                <div className="mt-2 flex justify-between text-sm text-gray-500 dark:text-gray-400">
                  <span>Line adjustments</span>
                  <span>{formatMoney(formLineAdjustments, business.currency_code)}</span>
                </div>
                <div className="mt-2 flex justify-between text-sm text-gray-500 dark:text-gray-400">
                  <span>Overall discount</span>
                  <span>{formatMoney(formDiscount, business.currency_code)}</span>
                </div>
                <div className="mt-3 flex justify-between border-t border-gray-200 pt-3 text-lg font-bold dark:border-gray-700">
                  <span>Estimated total</span>
                  <span>{formatMoney(formTotal, business.currency_code)}</span>
                </div>
              </div>

              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setSaleDialog(false)}
                  className="rounded-lg border border-gray-300 px-4 py-2.5 text-sm font-semibold dark:border-gray-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || saleForm.items.length === 0}
                  className="rounded-lg bg-slate-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save Draft'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Record Payment Dialog */}
      {paymentDialog && selectedSale && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/50 p-3">
          <div className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-xl dark:bg-gray-900 dark:text-white">
            <div className="mb-5 flex items-center justify-between">
              <div>
                <h2 className="text-xl font-bold">Record Payment</h2>
                <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                  Sale {selectedSale.sale_number}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPaymentDialog(false)}
                className="rounded-lg p-2 hover:bg-gray-100 dark:hover:bg-gray-800"
              >
                <X size={20} />
              </button>
            </div>

            <div className="mb-4 rounded-xl bg-gray-50 p-4 dark:bg-gray-800 dark:text-white">
              <div className="flex justify-between text-sm">
                <span className="text-gray-500 dark:text-gray-400">Sale total</span>
                <span className="font-semibold">
                  {formatMoney(selectedSale.total_minor, business.currency_code)}
                </span>
              </div>
              <div className="mt-2 flex justify-between text-sm">
                <span className="text-gray-500 dark:text-gray-400">Already paid</span>
                <span>
                  {formatMoney(selectedSale.amount_paid_minor, business.currency_code)}
                </span>
              </div>
              <div className="mt-3 flex justify-between border-t border-gray-200 pt-3 font-bold dark:border-gray-700">
                <span>Outstanding</span>
                <span className="text-amber-700 dark:text-amber-300">
                  {formatMoney(
                    adjustedOutstanding(selectedSale),
                    business.currency_code,
                  )}
                </span>
              </div>
            </div>

            <form onSubmit={(event) => void recordPayment(event)} className="space-y-4">
              <label className="block text-sm font-medium">
                Payment amount
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  required
                  value={paymentForm.amount}
                  onChange={(event) =>
                    setPaymentForm((prev) => ({ ...prev, amount: event.target.value }))
                  }
                  className="mt-1.5 w-full rounded-lg border border-gray-300 bg-white p-2.5 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                />
              </label>

              <label className="block text-sm font-medium">
                Cash / bank account
                <select required value={paymentForm.cash_account_id} onChange={(event) => setPaymentForm((prev) => ({ ...prev, cash_account_id: event.target.value }))} className="mt-1.5 w-full rounded-lg border border-gray-300 bg-white p-2.5 dark:border-gray-700 dark:bg-gray-800 dark:text-white">
                  <option value="">Choose an account</option>
                  {cashAccounts.map((account) => <option key={account.cash_account_id} value={account.cash_account_id}>{account.name} · {account.account_type.replace('_', ' ')} · {formatMoney(account.balance_minor, business.currency_code)}</option>)}
                </select>
              </label>

              <label className="block text-sm font-medium">
                Payment method
                <select
                  value={paymentForm.payment_method}
                  onChange={(event) =>
                    setPaymentForm((prev) => ({ ...prev, payment_method: event.target.value }))
                  }
                  className="mt-1.5 w-full rounded-lg border border-gray-300 bg-white p-2.5 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                >
                  <option value="cash">Cash</option>
                  <option value="mobile_money">Mobile money</option>
                  <option value="card">Card</option>
                  <option value="bank_transfer">Bank transfer</option>
                  <option value="other">Other</option>
                </select>
              </label>

              <label className="block text-sm font-medium">
                Reference (optional)
                <input
                  value={paymentForm.reference}
                  onChange={(event) =>
                    setPaymentForm((prev) => ({ ...prev, reference: event.target.value }))
                  }
                  maxLength={160}
                  className="mt-1.5 w-full rounded-lg border border-gray-300 bg-white p-2.5 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                  placeholder="Transaction or receipt reference"
                />
              </label>

              <label className="block text-sm font-medium">
                Notes (optional)
                <textarea
                  value={paymentForm.notes}
                  onChange={(event) =>
                    setPaymentForm((prev) => ({ ...prev, notes: event.target.value }))
                  }
                  maxLength={1000}
                  rows={2}
                  className="mt-1.5 w-full rounded-lg border border-gray-300 bg-white p-2.5 dark:border-gray-700 dark:bg-gray-800 dark:text-white"
                />
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPaymentDialog(false)}
                  className="rounded-lg border border-gray-300 px-4 py-2.5 text-sm font-semibold dark:border-gray-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || !cashAccounts.length}
                  className="rounded-lg bg-slate-700 px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {saving ? 'Recording...' : 'Record Payment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Sale Details Dialog */}
      {detailsDialog && selectedSale && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/50 p-3 sm:p-6">
          <div className="my-auto w-full max-w-2xl rounded-2xl bg-white p-5 shadow-xl dark:bg-gray-900 dark:text-white">
            <div className="mb-5 flex items-center justify-between">
              <div>
                <h2 className="text-xl font-bold">Sale Details</h2>
                <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                  {selectedSale.sale_number}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailsDialog(false)}
                className="rounded-lg p-2 hover:bg-gray-100 dark:hover:bg-gray-800"
              >
                <X size={20} />
              </button>
            </div>

            <div className="mb-4 grid grid-cols-2 gap-3 text-sm">
              <div className="rounded-lg bg-gray-50 p-3 dark:bg-gray-800 dark:text-white">
                <p className="text-gray-500 dark:text-gray-400">Date</p>
                <p className="mt-1 font-semibold">{formatDate(selectedSale.sale_date)}</p>
              </div>
              <div className="rounded-lg bg-gray-50 p-3 dark:bg-gray-800 dark:text-white">
                <p className="text-gray-500 dark:text-gray-400">Status</p>
                <p className="mt-1 font-semibold capitalize">{selectedSale.status}</p>
              </div>
              <div className="rounded-lg bg-gray-50 p-3 dark:bg-gray-800 dark:text-white">
                <p className="text-gray-500 dark:text-gray-400">Receipt number</p>
                <p className="mt-1 font-semibold">{selectedSale.receipt_number ?? 'Not issued'}</p>
              </div>
              <div className="rounded-lg bg-gray-50 p-3 dark:bg-gray-800 dark:text-white">
                <p className="text-gray-500 dark:text-gray-400">Customer</p>
                <p className="mt-1 font-semibold">
                  {customers.find((contact) => contact.id === selectedSale.customer_contact_id)?.name ?? 'Walk-in customer'}
                </p>
              </div>
            </div>

            <h3 className="mb-2 font-semibold">Items</h3>
            <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-gray-700">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 dark:bg-gray-800 dark:text-white">
                  <tr>
                    <th className="px-3 py-2 text-left">Item</th>
                    <th className="px-3 py-2 text-right">Qty</th>
                    <th className="px-3 py-2 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                  {(selectedSale.sale_items ?? []).map((item, index) => (
                    <tr key={item.id ?? index}>
                      <td className="px-3 py-2">
                        {item.item_name_snapshot ?? 'Item'}
                      </td>
                      <td className="px-3 py-2 text-right">{item.quantity}</td>
                      <td className="px-3 py-2 text-right">
                        {formatMoney(item.line_total_minor ?? 0, business.currency_code)}
                      </td>
                    </tr>
                  ))}
                  {(selectedSale.sale_items ?? []).length === 0 && (
                    <tr>
                      <td colSpan={3} className="px-3 py-4 text-center text-gray-500 dark:text-gray-400">
                        No item details available.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="mt-4 space-y-2 rounded-xl bg-gray-50 p-4 text-sm dark:bg-gray-800 dark:text-white">
              <div className="flex justify-between">
                <span className="text-gray-500 dark:text-gray-400">Subtotal</span>
                <span>{formatMoney(selectedSale.subtotal_minor, business.currency_code)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500 dark:text-gray-400">Discount</span>
                <span>{formatMoney(selectedSale.discount_minor, business.currency_code)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500 dark:text-gray-400">Tax</span>
                <span>{formatMoney(selectedSale.tax_minor, business.currency_code)}</span>
              </div>
              <div className="flex justify-between border-t border-gray-200 pt-3 text-base font-bold dark:border-gray-700">
                <span>Total</span>
                <span>{formatMoney(selectedSale.total_minor, business.currency_code)}</span>
              </div>
              <div className="flex justify-between">
                <span>Paid</span>
                <span>{formatMoney(selectedSale.amount_paid_minor, business.currency_code)}</span>
              </div>
              <div className="flex justify-between font-semibold">
                <span>Balance</span>
                <span className="text-amber-700 dark:text-amber-300">
                  {formatMoney(
                    adjustedOutstanding(selectedSale),
                    business.currency_code,
                  )}
                </span>
              </div>
            </div>

            <h3 className="mb-2 mt-5 font-semibold">Payment history</h3>
            <div className="space-y-2">
              {(selectedSale.sale_payments ?? []).map((payment) => (
                <div key={payment.id} className="flex items-center justify-between rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-700">
                  <div>
                    <p className="font-medium capitalize">
                      {payment.payment_method.replace('_', ' ')}
                    </p>
                    <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                      {new Date(payment.received_at).toLocaleString()}
                      {payment.reference ? ` · ${payment.reference}` : ''}
                    </p>
                  </div>
                  <span className="font-semibold">
                    {formatMoney(payment.amount_minor, business.currency_code)}
                  </span>
                </div>
              ))}
              {(selectedSale.sale_payments ?? []).length === 0 && (
                <p className="rounded-lg bg-gray-50 p-3 text-sm text-gray-500 dark:text-gray-400 dark:bg-gray-800 dark:text-white">
                  No payments recorded yet.
                </p>
              )}
            </div>

            {selectedSale.notes && (
              <div className="mt-4 rounded-lg bg-gray-50 p-3 text-sm dark:bg-gray-800 dark:text-white">
                <p className="font-semibold">Notes</p>
                <p className="mt-1 whitespace-pre-wrap text-gray-600 dark:text-gray-300">
                  {selectedSale.notes}
                </p>
              </div>
            )}

            <div className="mt-5 flex flex-wrap justify-end gap-2">
              {selectedSale.status === 'completed' && (
                <button
                  type="button"
                  onClick={() => printReceipt(selectedSale)}
                  className="inline-flex items-center gap-2 rounded-lg border border-gray-300 px-4 py-2.5 text-sm font-semibold dark:border-gray-700"
                >
                  <Printer size={16} />
                  Print Receipt
                </button>
              )}
              <button
                type="button"
                onClick={() => setDetailsDialog(false)}
                className="rounded-lg bg-slate-700 px-5 py-2.5 text-sm font-semibold text-white"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
              }
      
