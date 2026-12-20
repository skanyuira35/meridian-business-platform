
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  Check,
  ClipboardList,
  Edit3,
  PackageCheck,
  Plus,
  RefreshCw,
  Search,
  Send,
  X,
} from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { supabase } from '../lib/Supabase'
import { useBusinessLocation } from '../contexts/LocationContext'
import PurchaseReceivingDialog from '../components/PurchaseReceivingDialog'
interface Business {
  id: string
  name: string
  currency_code: string
}

interface Product {
  id: string
  name: string
  sku: string | null
  unit_label: string
}

interface Supplier {
  id: string
  name: string
  contact_person: string | null
}

interface ApprovedPlan {
  id: string
  plan_number: string
}

interface PurchaseOrder {
  id: string
  supplier_contact_id: string
  source_plan_id: string | null
  order_number: string
  order_date: string
  expected_delivery_date: string | null
  currency_code: string
  subtotal_minor: number | string
  tax_minor: number | string
  total_minor: number | string
  status:
    | 'draft'
    | 'submitted'
    | 'approved'
    | 'partially_received'
    | 'received'
    | 'cancelled'
  notes: string | null
  created_at: string
}

interface Receipt { id: string; purchase_order_id: string; location_id: string; receipt_number: string; received_at: string }

interface OrderItem {
  id: string
  purchase_order_id: string
  catalog_item_id: string
  product_name_snapshot: string
  sku_snapshot: string | null
  unit_label_snapshot: string
  quantity_ordered: number | string
  quantity_received: number | string
  unit_cost_minor: number | string
  line_total_minor: number | string
}

interface OrderLine {
  catalog_item_id: string
  quantity: string
  unit_cost: string
}

interface OrderForm {
  supplier_contact_id: string
  source_plan_id: string
  order_number: string
  order_date: string
  expected_delivery_date: string
  tax: string
  notes: string
  items: OrderLine[]
}

const emptyLine: OrderLine = {
  catalog_item_id: '',
  quantity: '1',
  unit_cost: '',
}

const emptyForm: OrderForm = {
  supplier_contact_id: '',
  source_plan_id: '',
  order_number: '',
  order_date: new Date().toISOString().slice(0, 10),
  expected_delivery_date: '',
  tax: '0',
  notes: '',
  items: [{ ...emptyLine }],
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

function formatMoney(value: number | string, currency: string): string {
  const digits = currencyDigits(currency)

  return new Intl.NumberFormat('en', {
    style: 'currency',
    currency,
  }).format(Number(value) / 10 ** digits)
}

function statusLabel(status: PurchaseOrder['status']): string {
  const labels: Record<PurchaseOrder['status'], string> = {
    draft: 'Draft',
    submitted: 'Submitted',
    approved: 'Approved',
    partially_received: 'Partially received',
    received: 'Received',
    cancelled: 'Cancelled',
  }

  return labels[status]
}

function generateOrderNumber(): string {
  const now = new Date()
  const date = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('')

  const time = [
    String(now.getHours()).padStart(2, '0'),
    String(now.getMinutes()).padStart(2, '0'),
    String(now.getSeconds()).padStart(2, '0'),
  ].join('')

  return `PO-${date}-${time}`
}

export default function PurchaseOrders({
  business,
}: {
  business: Business
}) {
  const { user } = useAuth()
  const { allLocations, selectedLocationId } = useBusinessLocation()

  const [products, setProducts] = useState<Product[]>([])
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [approvedPlans, setApprovedPlans] = useState<ApprovedPlan[]>([])
  const [orders, setOrders] = useState<PurchaseOrder[]>([])
  const [orderItems, setOrderItems] = useState<OrderItem[]>([])
  const [receipts, setReceipts] = useState<Receipt[]>([])
  const [role, setRole] = useState('')

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')

  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingOrder, setEditingOrder] =
    useState<PurchaseOrder | null>(null)
  const [form, setForm] = useState<OrderForm>(emptyForm)
  const [receivingOrder, setReceivingOrder] =
  useState<PurchaseOrder | null>(null)
  const canCreate = [
    'owner',
    'admin',
    'manager',
    'accountant',
  ].includes(role)

  const canApprove = [
    'owner',
    'admin',
    'manager',
  ].includes(role)

  async function loadData() {
    if (!supabase || !user) {
      setError('Your Supabase connection is unavailable.')
      setLoading(false)
      return
    }

    setLoading(true)
    setError('')

    const [
      productsResult,
      suppliersResult,
      plansResult,
      ordersResult,
      itemsResult,
      receiptsResult,
      roleResult,
    ] = await Promise.all([
      supabase
        .from('location_catalog_items')
        .select('catalog_items(id, name, sku, unit_label)')
        .eq('business_id', business.id)
        .eq('location_id', selectedLocationId),

      supabase
        .from('business_contacts')
        .select('id, name, contact_person')
        .eq('business_id', business.id)
        .eq('is_supplier', true)
        .eq('is_active', true)
        .order('name'),

      supabase
        .from('purchase_plans')
        .select('id, plan_number')
        .eq('business_id', business.id)
        .eq('status', 'approved')
        .order('created_at', { ascending: false }),

      supabase
        .from('purchase_orders')
        .select('*')
        .eq('business_id', business.id)
        .order('created_at', { ascending: false }),

      supabase
        .from('purchase_order_items')
        .select('*')
        .eq('business_id', business.id),

      supabase
        .from('purchase_receipts')
        .select('id,purchase_order_id,location_id,receipt_number,received_at')
        .eq('business_id', business.id)
        .order('received_at', { ascending: false }),

      supabase
        .from('business_memberships')
        .select('role')
        .eq('business_id', business.id)
        .eq('user_id', user.id)
        .maybeSingle(),
    ])

    const firstError =
      productsResult.error ??
      suppliersResult.error ??
      plansResult.error ??
      ordersResult.error ??
      itemsResult.error ??
      receiptsResult.error

    if (firstError) {
      setError(firstError.message)
      setLoading(false)
      return
    }

    setProducts((productsResult.data ?? []).flatMap((row: any) => row.catalog_items ? [row.catalog_items as Product] : []))
    setSuppliers((suppliersResult.data ?? []) as Supplier[])
    setApprovedPlans((plansResult.data ?? []) as ApprovedPlan[])
    setOrders((ordersResult.data ?? []) as PurchaseOrder[])
    setOrderItems((itemsResult.data ?? []) as OrderItem[])
    setReceipts((receiptsResult.data ?? []) as Receipt[])
    setRole(roleResult.data?.role ?? '')

    setLoading(false)
  }

  useEffect(() => {
    void loadData()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [business.id, user?.id, selectedLocationId])

  const visibleOrders = useMemo(() => {
    const search = query.trim().toLowerCase()

    return orders.filter((order) => {
      if (filter !== 'all' && order.status !== filter) {
        return false
      }

      const supplier = suppliers.find(
        (item) => item.id === order.supplier_contact_id,
      )

      return [
        order.order_number,
        order.notes,
        order.status,
        supplier?.name,
      ].some((value) => value?.toLowerCase().includes(search))
    })
  }, [orders, suppliers, filter, query])

  const draftCount = orders.filter(
    (order) => order.status === 'draft',
  ).length

  const submittedCount = orders.filter(
    (order) => order.status === 'submitted',
  ).length

  const awaitingReceiptCount = orders.filter(
    (order) =>
      order.status === 'approved' ||
      order.status === 'partially_received',
  ).length

  const totalOrderValue = orders
    .filter((order) => order.status !== 'cancelled')
    .reduce(
      (total, order) => total + Number(order.total_minor),
      0,
    )

  function openNewOrder() {
    setEditingOrder(null)
    setForm({
      ...emptyForm,
      order_number: generateOrderNumber(),
    })
    setError('')
    setNotice('')
    setDialogOpen(true)
  }

  function openEditOrder(order: PurchaseOrder) {
    const lines = orderItems
      .filter((item) => item.purchase_order_id === order.id)
      .map((item) => ({
        catalog_item_id: item.catalog_item_id,
        quantity: String(item.quantity_ordered),
        unit_cost: (
          Number(item.unit_cost_minor) /
          10 ** currencyDigits(business.currency_code)
        ).toFixed(currencyDigits(business.currency_code)),
      }))

    setEditingOrder(order)
    setForm({
      supplier_contact_id: order.supplier_contact_id,
      source_plan_id: order.source_plan_id ?? '',
      order_number: order.order_number,
      order_date: order.order_date,
      expected_delivery_date: order.expected_delivery_date ?? '',
      tax: (
        Number(order.tax_minor) /
        10 ** currencyDigits(business.currency_code)
      ).toFixed(currencyDigits(business.currency_code)),
      notes: order.notes ?? '',
      items: lines.length > 0 ? lines : [{ ...emptyLine }],
    })

    setError('')
    setNotice('')
    setDialogOpen(true)
  }

  function updateLine(index: number, changes: Partial<OrderLine>) {
    setForm((previous) => ({
      ...previous,
      items: previous.items.map((item, itemIndex) =>
        itemIndex === index ? { ...item, ...changes } : item,
      ),
    }))
  }

  function addLine() {
    setForm((previous) => ({
      ...previous,
      items: [...previous.items, { ...emptyLine }],
    }))
  }

  function removeLine(index: number) {
    setForm((previous) => ({
      ...previous,
      items: previous.items.filter(
        (_, itemIndex) => itemIndex !== index,
      ),
    }))
  }
  
  async function saveOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (!supabase) return

    if (!form.supplier_contact_id) {
      setError('Select a supplier.')
      return
    }

    if (!form.order_number.trim()) {
      setError('Enter a purchase order number.')
      return
    }

    if (form.expected_delivery_date &&
      form.expected_delivery_date < form.order_date) {
      setError('Expected delivery cannot be earlier than the order date.')
      return
    }

    if (form.items.length === 0) {
      setError('Add at least one product.')
      return
    }

    if (form.notes.length > 3000) {
      setError('Order notes cannot exceed 3000 characters.')
      return
    }

    const seenProducts = new Set<string>()
    const rpcItems: {
      catalog_item_id: string
      quantity_ordered: string
      unit_cost_minor: string
    }[] = []

    for (const [index, item] of form.items.entries()) {
      if (!item.catalog_item_id) {
        setError(`Select a product on line ${index + 1}.`)
        return
      }

      if (seenProducts.has(item.catalog_item_id)) {
        setError('Each product can only appear once in an order.')
        return
      }

      seenProducts.add(item.catalog_item_id)

      if (
        !/^\d+(\.\d{1,4})?$/.test(item.quantity.trim()) ||
        Number(item.quantity) <= 0
      ) {
        setError(`Enter a valid quantity on line ${index + 1}.`)
        return
      }

      const unitCostMinor = toMinorUnits(
        item.unit_cost,
        business.currency_code,
      )

      if (unitCostMinor === null) {
        setError(`Enter a valid unit cost on line ${index + 1}.`)
        return
      }

      rpcItems.push({
        catalog_item_id: item.catalog_item_id,
        quantity_ordered: item.quantity.trim(),
        unit_cost_minor: unitCostMinor,
      })
    }

    const taxMinor = toMinorUnits(form.tax, business.currency_code)

    if (taxMinor === null) {
      setError('Enter a valid tax amount.')
      return
    }

    setSaving(true)
    setError('')
    setNotice('')

    const { error: rpcError } = await supabase.rpc(
      'save_purchase_order',
      {
        p_business_id: business.id,
        p_supplier_contact_id: form.supplier_contact_id,
        p_order_number: form.order_number.trim(),
        p_order_date: form.order_date,
        p_expected_delivery_date:
          form.expected_delivery_date || null,
        p_tax_minor: taxMinor,
        p_notes: form.notes.trim() || null,
        p_items: rpcItems,
        p_source_plan_id: form.source_plan_id || null,
        p_order_id: editingOrder?.id ?? null,
      },
    )

    if (rpcError) {
      setError(rpcError.message)
      setSaving(false)
      return
    }

    setDialogOpen(false)
    setNotice(
      editingOrder
        ? 'Purchase order updated successfully.'
        : 'Purchase order created successfully.',
    )

    setSaving(false)
    await loadData()
  }

  async function changeOrderStatus(
    order: PurchaseOrder,
    status: 'submitted' | 'approved' | 'cancelled',
  ) {
    if (!supabase) return

    const confirmation: Record<typeof status, string> = {
      submitted: 'Submit this purchase order?',
      approved: 'Approve this purchase order?',
      cancelled: 'Cancel this purchase order?',
    }

    if (!window.confirm(confirmation[status])) return

    setSaving(true)
    setError('')
    setNotice('')

    const { error: rpcError } = await supabase.rpc(
      'set_purchase_order_status',
      {
        p_business_id: business.id,
        p_order_id: order.id,
        p_status: status,
      },
    )

    if (rpcError) {
      setError(rpcError.message)
      setSaving(false)
      return
    }

    const messages: Record<typeof status, string> = {
      submitted: 'Purchase order submitted for approval.',
      approved: 'Purchase order approved. Inventory has not changed.',
      cancelled: 'Purchase order cancelled.',
    }

    setNotice(messages[status])
    setSaving(false)
    await loadData()
  }
  function openReceiving(order: PurchaseOrder) {
  setError('')
  setNotice('')
  setReceivingOrder(order)
  }
  return (
    <div className="catalogue-page purchases-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">BUSINESS OPERATIONS / STAGE 2.4</p>
          <h1>Purchase Orders</h1>
          <p className="page-subtitle">
            Create supplier orders, approve purchases and track deliveries.
          </p>
        </div>

        <button
          className="primary-button"
          type="button"
          onClick={openNewOrder}
          disabled={!canCreate || loading}
        >
          <Plus size={16} />
          New purchase order
        </button>
      </div>

      <div className="catalogue-summary">
        <div>
          <span>Total orders</span>
          <strong>{orders.length}</strong>
        </div>

        <div>
          <span>Draft orders</span>
          <strong>{draftCount}</strong>
        </div>

        <div>
          <span>Awaiting delivery</span>
          <strong>{awaitingReceiptCount}</strong>
        </div>

        <div>
          <span>Total order value</span>
          <strong>{formatMoney(totalOrderValue, business.currency_code)}</strong>
        </div>
      </div>

      {notice && (
        <div className="catalogue-notice">
          <Check size={16} />
          {notice}
          <button
            type="button"
            aria-label="Dismiss notice"
            onClick={() => setNotice('')}
          >
            <X size={15} />
          </button>
        </div>
      )}

      {error && <div className="catalogue-error">{error}</div>}

      <section className="catalogue-panel">
        <div className="catalogue-toolbar">
          <div className="catalogue-tabs">
            {([
              ['all', 'All orders'],
              ['draft', 'Draft'],
              ['submitted', 'Submitted'],
              ['approved', 'Approved'],
              ['partially_received', 'Part received'],
              ['received', 'Received'],
              ['cancelled', 'Cancelled'],
            ] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={filter === value ? 'selected' : ''}
                onClick={() => setFilter(value)}
              >
                {label}
              </button>
            ))}
          </div>

          <label className="catalogue-search">
            <Search size={16} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search order or supplier"
            />
          </label>
        </div>

        <div className="catalogue-table-wrap">
          <table className="catalogue-table">
            <thead>
              <tr>
                <th>Order number</th>
                <th>Supplier</th>
                <th>Order date</th>
                <th>Expected delivery</th>
                <th>Total</th>
                <th>Received at</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>

            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={8}>
                    <div className="catalogue-empty">
                      Loading purchase orders…
                    </div>
                  </td>
                </tr>
              ) : visibleOrders.length === 0 ? (
                <tr>
                  <td colSpan={8}>
                    <div className="catalogue-empty">
                      <span className="catalogue-empty-icon">
                        <ClipboardList size={25} />
                      </span>
                      <strong>
                        {orders.length === 0
                          ? 'No purchase orders yet'
                          : 'No matching purchase orders'}
                      </strong>
                      <p>
                        {orders.length === 0
                          ? 'Create an order to begin purchasing from your suppliers.'
                          : 'Try another search or status filter.'}
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                visibleOrders.map((order) => {
                  const supplier = suppliers.find(
                    (item) => item.id === order.supplier_contact_id,
                  )

                  const items = orderItems.filter(
                    (item) => item.purchase_order_id === order.id,
                  )
                  const receiptLocations = Array.from(new Set(
                    receipts.filter(receipt => receipt.purchase_order_id === order.id)
                      .map(receipt => allLocations.find(location => location.id === receipt.location_id)?.name ?? 'Inactive location')
                  ))

                  return (
                    <tr key={order.id}>
                      <td>
                        <strong>{order.order_number}</strong>
                        <small className="catalogue-secondary">
                          {items.length} product line(s)
                        </small>
                      </td>

                      <td>{supplier?.name ?? 'Supplier unavailable'}</td>

                      <td>
                        {new Date(
                          `${order.order_date}T00:00:00`,
                        ).toLocaleDateString()}
                      </td>

                      <td>
                        {order.expected_delivery_date
                          ? new Date(
                              `${order.expected_delivery_date}T00:00:00`,
                            ).toLocaleDateString()
                          : 'Not set'}
                      </td>

                      <td>
                        <strong>
                          {formatMoney(
                            order.total_minor,
                            order.currency_code,
                          )}
                        </strong>
                      </td>

                      <td>{receiptLocations.length ? receiptLocations.join(', ') : 'Not received'}</td>

                      <td>
                        <span
                          className={`status-badge status-${order.status}`}
                        >
                          {statusLabel(order.status)}
                        </span>
                      </td>

                      <td>
                        <div className="catalogue-actions">
                          {['approved', 'partially_received'].includes(order.status) &&
  canApprove && (
    <button
      className="icon-button"
      type="button"
      title="Receive goods"
      onClick={() => openReceiving(order)}
      disabled={saving}
    >
      <PackageCheck size={16} />
    </button>
  )}
                          {order.status === 'draft' && canCreate && (
                            <button
                              className="icon-button"
                              type="button"
                              title="Edit order"
                              onClick={() => openEditOrder(order)}
                              disabled={saving}
                            >
                              <Edit3 size={16} />
                            </button>
                          )}

                          {order.status === 'draft' && canCreate && (
                            <button
                              className="icon-button"
                              type="button"
                              title="Submit order"
                              onClick={() =>
                                changeOrderStatus(order, 'submitted')
                              }
                              disabled={saving}
                            >
                              <Send size={16} />
                            </button>
                          )}

                          {order.status === 'submitted' && canApprove && (
                            <button
                              className="icon-button"
                              type="button"
                              title="Approve order"
                              onClick={() =>
                                changeOrderStatus(order, 'approved')
                              }
                              disabled={saving}
                            >
                              <Check size={16} />
                            </button>
                          )}

                          {['draft', 'submitted'].includes(order.status) &&
                            canApprove && (
                              <button
                                className="icon-button"
                                type="button"
                                title="Cancel order"
                                onClick={() =>
                                  changeOrderStatus(order, 'cancelled')
                                }
                                disabled={saving}
                              >
                                <X size={16} />
                              </button>
                            )}
                        </div>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="catalogue-footer">
          <span>
            {visibleOrders.length} of {orders.length} orders
          </span>

          <button
            className="secondary-button"
            type="button"
            onClick={() => void loadData()}
            disabled={loading || saving}
          >
            <RefreshCw size={15} />
            Refresh
          </button>
        </div>
      </section>

      <section className="catalogue-panel">
        <div className="panel-heading">
          <div>
            <h2>Purchase workflow</h2>
            <p>From planning to receiving goods into inventory.</p>
          </div>
        </div>

        <div className="workflow-steps">
          <div>
            <strong>1. Plan</strong>
            <span>Prepare a purchase plan.</span>
          </div>
          <div>
            <strong>2. Order</strong>
            <span>Create and submit a supplier order.</span>
          </div>
          <div>
            <strong>3. Approve</strong>
            <span>Authorize the supplier order.</span>
          </div>
          <div>
            <strong>4. Receive</strong>
            <span>Record delivered goods and update stock.</span>
          </div>
        </div>

        <p className="catalogue-secondary">
          {submittedCount} order(s) awaiting approval. Approved orders do not
          change inventory until goods are physically received.
        </p>
      </section>

      {dialogOpen && (
        <div className="catalogue-dialog-backdrop">
          <section
            className="catalogue-dialog purchase-order-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="order-dialog-title"
          >
            <div className="modal-heading">
              <div>
                <p className="eyebrow">SUPPLIER PURCHASING</p>
                <h2 id="order-dialog-title">
                  {editingOrder ? 'Edit purchase order' : 'New purchase order'}
                </h2>
              </div>

              <button
                className="icon-button"
                type="button"
                onClick={() => setDialogOpen(false)}
                disabled={saving}
                aria-label="Close dialog"
              >
                <X size={18} />
              </button>
            </div>

            {error && <div className="catalogue-error">{error}</div>}

            <form onSubmit={saveOrder}>
              <div className="form-grid">
                <label className="form-field">
                  <span>Supplier *</span>
                  <select
                    required
                    value={form.supplier_contact_id}
                    onChange={(event) =>
                      setForm((previous) => ({
                        ...previous,
                        supplier_contact_id: event.target.value,
                      }))
                    }
                  >
                    <option value="">Select supplier</option>
                    {suppliers.map((supplier) => (
                      <option key={supplier.id} value={supplier.id}>
                        {supplier.name}
                        {supplier.contact_person
                          ? ` — ${supplier.contact_person}`
                          : ''}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="form-field">
                  <span>Order number *</span>
                  <input
                    required
                    maxLength={40}
                    value={form.order_number}
                    onChange={(event) =>
                      setForm((previous) => ({
                        ...previous,
                        order_number: event.target.value,
                      }))
                    }
                  />
                </label>

                <label className="form-field">
                  <span>Order date *</span>
                  <input
                    type="date"
                    required
                    value={form.order_date}
                    onChange={(event) =>
                      setForm((previous) => ({
                        ...previous,
                        order_date: event.target.value,
                      }))
                    }
                  />
                </label>

                <label className="form-field">
                  <span>Expected delivery</span>
                  <input
                    type="date"
                    min={form.order_date}
                    value={form.expected_delivery_date}
                    onChange={(event) =>
                      setForm((previous) => ({
                        ...previous,
                        expected_delivery_date: event.target.value,
                      }))
                    }
                  />
                </label>

                <label className="form-field">
                  <span>Approved purchase plan</span>
                  <select
                    value={form.source_plan_id}
                    onChange={(event) =>
                      setForm((previous) => ({
                        ...previous,
                        source_plan_id: event.target.value,
                      }))
                    }
                  >
                    <option value="">No linked plan</option>
                    {approvedPlans.map((plan) => (
                      <option key={plan.id} value={plan.id}>
                        {plan.plan_number}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="form-field">
                  <span>Tax ({business.currency_code})</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={form.tax}
                    onChange={(event) =>
                      setForm((previous) => ({
                        ...previous,
                        tax: event.target.value,
                      }))
                    }
                  />
                </label>
              </div>

              <div className="form-section-heading">
                <h3>Products</h3>
                <button
                  className="secondary-button"
                  type="button"
                  onClick={addLine}
                  disabled={saving}
                >
                  <Plus size={15} />
                  Add product
                </button>
              </div>
              <div className="form-lines">

                 {form.items.map((item, index) => {
                return (
                  
                  <div className="purchase-line" key={index}>
                    <label className="form-field">
                      <span>Product *</span>
                      <select
                        required
                        value={item.catalog_item_id}
                        onChange={(event) =>
                          updateLine(index, { catalog_item_id: event.target.value })
                        }
                      >
                        <option value="">Select product</option>
                        {products.map((product) => (
                          <option key={product.id} value={product.id}>
                            {product.name}
                            {product.sku ? ` (${product.sku})` : ''}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="form-field">
                      <span>Quantity *</span>
                      <input
                        required
                        type="number"
                        min="0.0001"
                        step="0.0001"
                        value={item.quantity}
                        onChange={(event) =>
                          updateLine(index, { quantity: event.target.value })
                        }
                      />
                    </label>

                    <label className="form-field">
                      <span>Unit cost ({business.currency_code}) *</span>
                      <input
                        required
                        type="number"
                        min="0"
                        step={currencyDigits(business.currency_code) === 0 ? '1' : currencyDigits(business.currency_code) === 3 ? '0.001' : '0.01'}
                        value={item.unit_cost}
                        onChange={(event) =>
                          updateLine(index, { unit_cost: event.target.value })
                        }
                      />
                    </label>

                    <div className="purchase-line-details">
                      <span>Line total</span>
                      <strong>
  {formatMoney(
    Math.round(
      Number(item.quantity) *
        Number(
          toMinorUnits(
            item.unit_cost,
            business.currency_code,
          ) ?? '0',
        ),
    ),
    business.currency_code,
  )}
</strong>
                    </div>

                    <button
                      type="button"
                      className="icon-button danger"
                      onClick={() => removeLine(index)}
                      disabled={form.items.length <= 1}
                      aria-label="Remove product"
                    >
                      <X size={16} />
                    </button>
                  </div>
                                )})}

                <button
                  type="button"
                  className="button-secondary"
                  onClick={addLine}
                >
                  <Plus size={16} />
                  Add product
                </button>
              </div>

              <label className="form-field">
                <span>Notes</span>
                <textarea
                  rows={3}
                  maxLength={2000}
                  value={form.notes}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      notes: event.target.value,
                    }))
                  }
                  placeholder="Additional order instructions..."
                />
              </label>

              <div className="modal-actions">
                <button
                  type="button"
                  className="button-secondary"
                  onClick={() => setDialogOpen(false)}
                  disabled={saving}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="button-primary"
                  disabled={saving}
                >
                  {saving ? 'Saving...' : editingOrder ? 'Save changes' : 'Create order'}
                </button>
              </div>
                       </form>
          </section>
        </div>
            )}

      {receivingOrder && (
        <PurchaseReceivingDialog
          business={business}
          order={receivingOrder}
          items={orderItems.filter(
            (item) => item.purchase_order_id === receivingOrder.id,
          )}
          onClose={() => setReceivingOrder(null)}
          onReceived={() => {
            setReceivingOrder(null)
            setNotice('Goods received successfully. Inventory has been updated.')
            void loadData()
          }}
        />
      )}
    </div>
  )
}
