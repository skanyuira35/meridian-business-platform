
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  Boxes,
  Check,
  Clock3,
  Package,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  X,
} from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { supabase } from '../lib/Supabase'

interface Business {
  id: string
  name: string
  currency_code: string
}

interface Product {
  id: string
  business_id: string
  name: string
  sku: string | null
  unit_label: string
  item_type: 'product' | 'service'
  is_active: boolean
}

interface Stock {
  id: string
  business_id: string
  catalog_item_id: string
  quantity_on_hand: string | number
  reorder_level: string | number | null
  average_unit_cost_minor: string | number | null
  updated_at: string
}

interface Movement {
  id: string
  catalog_item_id: string
  movement_type:
    | 'opening'
    | 'received'
    | 'issued'
    | 'adjustment_in'
    | 'adjustment_out'
  quantity: string | number
  quantity_before: string | number
  quantity_after: string | number
  unit_cost_minor: string | number | null
  notes: string | null
  created_at: string
  created_by: string
}

interface StockForm {
  movement_type:
    | 'opening'
    | 'received'
    | 'issued'
    | 'adjustment_in'
    | 'adjustment_out'
  quantity: string
  unit_cost: string
  notes: string
}

const emptyForm: StockForm = {
  movement_type: 'opening',
  quantity: '',
  unit_cost: '',
  notes: '',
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
  value: string | number | null,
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

function formatQuantity(value: string | number): string {
  return Number(value).toLocaleString(undefined, {
    maximumFractionDigits: 4,
  })
}

function movementLabel(type: Movement['movement_type']): string {
  const labels: Record<Movement['movement_type'], string> = {
    opening: 'Opening stock',
    received: 'Stock received',
    issued: 'Stock issued',
    adjustment_in: 'Positive adjustment',
    adjustment_out: 'Negative adjustment',
  }

  return labels[type]
}

export default function Inventory({
  business,
}: {
  business: Business
}) {
  const { user } = useAuth()

  const [products, setProducts] = useState<Product[]>([])
  const [stocks, setStocks] = useState<Stock[]>([])
  const [movements, setMovements] = useState<Movement[]>([])
  const [role, setRole] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | 'low' | 'untracked'>('all')

  const [movementDialog, setMovementDialog] = useState(false)
  const [reorderDialog, setReorderDialog] = useState(false)
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null)
  const [stockForm, setStockForm] = useState<StockForm>(emptyForm)
  const [reorderValue, setReorderValue] = useState('')

  const canManage = ['owner', 'admin', 'manager'].includes(role)

  async function loadData() {
    if (!supabase || !user) {
      setError('Your Supabase connection is unavailable.')
      setLoading(false)
      return
    }

    setLoading(true)
    setError('')

    const [productsResult, stockResult, movementsResult, roleResult] =
      await Promise.all([
        supabase
          .from('catalog_items')
          .select('id, business_id, name, sku, unit_label, item_type, is_active')
          .eq('business_id', business.id)
          .eq('item_type', 'product')
          .order('name'),

        supabase
          .from('inventory_stock')
          .select('*')
          .eq('business_id', business.id),

        supabase
          .from('inventory_movements')
          .select('*')
          .eq('business_id', business.id)
          .order('created_at', { ascending: false })
          .limit(50),

        supabase
          .from('business_memberships')
          .select('role')
          .eq('business_id', business.id)
          .eq('user_id', user.id)
          .maybeSingle(),
      ])

    if (
      productsResult.error ||
      stockResult.error ||
      movementsResult.error
    ) {
      setError(
        productsResult.error?.message ??
        stockResult.error?.message ??
        movementsResult.error?.message ??
        'Could not load inventory.',
      )
      setLoading(false)
      return
    }

    setProducts((productsResult.data ?? []) as Product[])
    setStocks((stockResult.data ?? []) as Stock[])
    setMovements((movementsResult.data ?? []) as Movement[])
    setRole(roleResult.data?.role ?? '')
    setLoading(false)
  }

  useEffect(() => {
    void loadData()
    // Reload when the active business or signed-in user changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [business.id, user?.id])

  const stockByProduct = useMemo(
    () => new Map(stocks.map((stock) => [
      stock.catalog_item_id,
      stock,
    ])),
    [stocks],
  )

  const movementCounts = useMemo(() => {
    const counts = new Map<string, number>()

    for (const movement of movements) {
      counts.set(
        movement.catalog_item_id,
        (counts.get(movement.catalog_item_id) ?? 0) + 1,
      )
    }

    return counts
  }, [movements])

  const visibleProducts = useMemo(() => {
    const search = query.trim().toLowerCase()

    return products.filter((product) => {
      const stock = stockByProduct.get(product.id)
      const quantity = Number(stock?.quantity_on_hand ?? 0)
      const reorder = stock?.reorder_level
      const isLow =
        reorder !== null &&
        reorder !== undefined &&
        quantity <= Number(reorder)

      if (filter === 'low' && !isLow) return false
      if (filter === 'untracked' && stock) return false

      if (!search) return true

      return [product.name, product.sku].some(
        (value) => value?.toLowerCase().includes(search),
      )
    })
  }, [products, stockByProduct, filter, query])

  const trackedCount = stocks.length

  const lowStockCount = products.filter((product) => {
    const stock = stockByProduct.get(product.id)

    return (
      stock?.reorder_level !== null &&
      stock?.reorder_level !== undefined &&
      Number(stock.quantity_on_hand) <= Number(stock.reorder_level)
    )
  }).length

  const totalUnits = stocks.reduce(
    (total, stock) => total + Number(stock.quantity_on_hand),
    0,
  )

  const totalValueMinor = stocks.reduce(
    (total, stock) =>
      total +
      Number(stock.quantity_on_hand) *
      Number(stock.average_unit_cost_minor ?? 0),
    0,
  )

  function openMovement(product: Product) {
    const stock = stockByProduct.get(product.id)
    const hasHistory = (movementCounts.get(product.id) ?? 0) > 0

    setSelectedProduct(product)
    setStockForm({
      ...emptyForm,
      movement_type: hasHistory || Number(stock?.quantity_on_hand ?? 0) > 0
        ? 'received'
        : 'opening',
    })
    setError('')
    setMovementDialog(true)
  }

  function openReorder(product: Product) {
    const stock = stockByProduct.get(product.id)

    setSelectedProduct(product)
    setReorderValue(
      stock?.reorder_level === null ||
      stock?.reorder_level === undefined
        ? ''
        : String(stock.reorder_level),
    )
    setError('')
    setReorderDialog(true)
  }

  async function saveMovement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (!supabase || !selectedProduct) return

    const quantity = stockForm.quantity.trim()

    if (
      !/^\d+(\.\d{1,4})?$/.test(quantity) ||
      Number(quantity) <= 0
    ) {
      setError('Enter a quantity greater than zero, using up to four decimal places.')
      return
    }

    const needsCost = [
      'opening',
      'received',
      'adjustment_in',
    ].includes(stockForm.movement_type)

    let unitCostMinor: string | null = null

    if (stockForm.unit_cost.trim()) {
      unitCostMinor = toMinorUnits(
        stockForm.unit_cost,
        business.currency_code,
      )

      if (unitCostMinor === null) {
        setError(
          `Enter a valid unit cost using up to ${currencyDigits(
            business.currency_code,
          )} decimal places.`,
        )
        return
      }
    }

    if (
      needsCost &&
      stockForm.movement_type === 'opening' &&
      !stockForm.unit_cost.trim()
    ) {
      setError('Enter the unit cost for opening stock.')
      return
    }

    setSaving(true)
    setError('')

    const { error: rpcError } = await supabase.rpc(
      'record_inventory_movement',
      {
        p_business_id: business.id,
        p_catalog_item_id: selectedProduct.id,
        p_movement_type: stockForm.movement_type,
        p_quantity: quantity,
        p_unit_cost_minor: unitCostMinor,
        p_notes: stockForm.notes.trim() || null,
      },
    )

    if (rpcError) {
      setError(rpcError.message)
      setSaving(false)
      return
    }

    setMovementDialog(false)
    setNotice('Stock movement recorded successfully.')
    setSaving(false)
    await loadData()
  }

  async function saveReorderLevel(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (!supabase || !selectedProduct) return

    const value = reorderValue.trim()

    if (
      value &&
      (
        !/^\d+(\.\d{1,4})?$/.test(value) ||
        Number(value) < 0
      )
    ) {
      setError('Enter a reorder level of zero or greater, using up to four decimal places.')
      return
    }

    setSaving(true)
    setError('')

    const { error: rpcError } = await supabase.rpc(
      'set_inventory_reorder_level',
      {
        p_business_id: business.id,
        p_catalog_item_id: selectedProduct.id,
        p_reorder_level: value || null,
      },
    )

    if (rpcError) {
      setError(rpcError.message)
      setSaving(false)
      return
    }

    setReorderDialog(false)
    setNotice(
      value
        ? 'Low-stock alert threshold saved.'
        : 'Low-stock alert threshold removed.',
    )
    setSaving(false)
    await loadData()
  }

  const selectedStock = selectedProduct
    ? stockByProduct.get(selectedProduct.id)
    : undefined

  const selectedHasHistory = selectedProduct
    ? (movementCounts.get(selectedProduct.id) ?? 0) > 0
    : false

  const recentMovements = movements.slice(0, 12)

  return (
    <div className="catalogue-page inventory-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">BUSINESS OPERATIONS / STAGE 2.3</p>
          <h1>Inventory Management</h1>
          <p className="page-subtitle">
            Track product quantities, stock movements and low-stock levels.
          </p>
        </div>

        <button
          className="primary-button"
          type="button"
          onClick={() => void loadData()}
          disabled={loading}
        >
          <RefreshCw size={16} /> Refresh inventory
        </button>
      </div>

      <div className="catalogue-summary">
        <div>
          <span>Tracked products</span>
          <strong>{trackedCount}</strong>
        </div>

        <div>
          <span>Total units in stock</span>
          <strong>{formatQuantity(totalUnits)}</strong>
        </div>

        <div>
          <span>Low-stock products</span>
          <strong>{lowStockCount}</strong>
        </div>

        <div>
          <span>Estimated stock value</span>
          <strong>{formatMoney(totalValueMinor, business.currency_code)}</strong>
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

      {error && (
        <div className="catalogue-error">{error}</div>
      )}

      <section className="catalogue-panel">
        <div className="catalogue-toolbar">
          <div className="catalogue-tabs">
            {([
              ['all', 'All products'],
              ['low', 'Low stock'],
              ['untracked', 'Not tracked'],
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
              placeholder="Search product name or SKU"
            />
          </label>
        </div>

        {loading ? (
          <div className="catalogue-empty">
            Loading inventory…
          </div>
        ) : visibleProducts.length === 0 ? (
          <div className="catalogue-empty">
            <span className="catalogue-empty-icon">
              <Boxes size={25} />
            </span>
            <strong>
              {products.length === 0
                ? 'No products in your catalogue yet'
                : 'No matching products'}
            </strong>
            <p>
              {products.length === 0
                ? 'Add physical products in Products & Services before tracking stock.'
                : 'Try another search or change the inventory filter.'}
            </p>
          </div>
        ) : (
          <div className="catalogue-table-wrap">
            <table className="catalogue-table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Quantity</th>
                  <th>Reorder level</th>
                  <th>Average cost</th>
                  <th>Stock value</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>

              <tbody>
                {visibleProducts.map((product) => {
                  const stock = stockByProduct.get(product.id)
                  const quantity = Number(stock?.quantity_on_hand ?? 0)
                  const reorder = stock?.reorder_level
                  const hasReorder =
                    reorder !== null && reorder !== undefined
                  const isLow =
                    hasReorder && quantity <= Number(reorder)
                  const averageCost = Number(
                    stock?.average_unit_cost_minor ?? 0,
                  )
                  const value = quantity * averageCost

                  return (
                    <tr key={product.id}>
                      <td>
                        <strong>{product.name}</strong>
                        <small>
                          {product.sku
                            ? `SKU: ${product.sku}`
                            : `Per ${product.unit_label}`}
                          {!product.is_active && ' · Archived product'}
                        </small>
                      </td>

                      <td className="catalogue-price">
                        {formatQuantity(quantity)} {product.unit_label}
                      </td>

                      <td>
                        {hasReorder
                          ? formatQuantity(Number(reorder))
                          : 'Not set'}
                      </td>

                      <td>
                        {formatMoney(
                          stock?.average_unit_cost_minor ?? null,
                          business.currency_code,
                        )}
                      </td>

                      <td className="catalogue-price">
                        {stock
                          ? formatMoney(value, business.currency_code)
                          : '—'}
                      </td>

                      <td>
                        <span
                          className={
                            !product.is_active
                              ? 'catalogue-status'
                              : isLow
                                ? 'catalogue-status inventory-low'
                                : stock
                                  ? 'catalogue-status active'
                                  : 'catalogue-status'
                          }
                        >
                          {!product.is_active
                            ? 'Archived'
                            : isLow
                              ? 'Low stock'
                              : stock
                                ? 'In stock'
                                : 'Not tracked'}
                        </span>
                      </td>

                      <td>
                        {canManage && product.is_active && (
                          <div className="catalogue-actions">
                            <button
                              type="button"
                              title="Record stock movement"
                              onClick={() => openMovement(product)}
                            >
                              <Plus size={15} />
                            </button>

                            <button
                              type="button"
                              title="Set reorder level"
                              onClick={() => openReorder(product)}
                            >
                              <Settings2 size={15} />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="catalogue-panel">
        <div className="category-panel">
          <div className="catalogue-section-heading">
            <div>
              <h2><Clock3 size={17} /> Recent stock movements</h2>
              <p>Your latest stock receipts, issues and adjustments.</p>
            </div>
          </div>

          {loading ? (
            <div className="catalogue-empty">Loading movement history…</div>
          ) : recentMovements.length === 0 ? (
            <div className="catalogue-empty">
              <span className="catalogue-empty-icon">
                <Clock3 size={23} />
              </span>
              <strong>No stock movements yet</strong>
              <p>Opening stock and future stock changes will appear here.</p>
            </div>
          ) : (
            <div className="catalogue-table-wrap">
              <table className="catalogue-table">
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Movement</th>
                    <th>Quantity</th>
        <th>After</th>
                    <th>Unit cost</th>
                    <th>Date</th>
                  </tr>
                </thead>
                                <tbody>
                  {movements.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="catalogue-empty">
                        No stock movements recorded yet.
                      </td>
                    </tr>
                  ) : (
                    movements.map((movement) => {
                      const product = products.find(
                        (item) => item.id === movement.catalog_item_id
                      )

                      return (
                        <tr key={movement.id}>
                          <td>
                            <strong>
                              {product?.name ?? 'Unknown product'}
                            </strong>
                          </td>
                          <td>{movementLabel(movement.movement_type)}</td>
                          <td>{formatQuantity(movement.quantity)}</td>
                          <td>{formatQuantity(movement.quantity_before)}</td>
                          <td>{formatQuantity(movement.quantity_after)}</td>
                          <td>
                            {movement.unit_cost_minor === null
                              ? '—'
                              : formatMoney(movement.unit_cost_minor)}
                          </td>
                          <td>
                            {new Date(movement.created_at).toLocaleString()}
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {showMovementDialog && (
        <div className="catalogue-dialog-backdrop">
          <div className="catalogue-dialog">
            <div className="catalogue-dialog-header">
              <div>
                <h2>Record stock movement</h2>
                <p>
                  Update stock for a physical product.
                </p>
              </div>
              <button
                type="button"
                className="catalogue-icon-button"
                onClick={() => setShowMovementDialog(false)}
                aria-label="Close"
              >
                <X size={20} />
              </button>
            </div>

            <form className="catalogue-form" onSubmit={handleMovementSubmit}>
              <label>
                Product
                <select
                  value={stockForm.catalog_item_id}
                  onChange={(event) =>
                    setStockForm({
                      ...stockForm,
                      catalog_item_id: event.target.value,
                    })
                  }
                  required
                >
                  <option value="">Select product</option>
                  {products
                    .filter((product) => product.is_active)
                    .map((product) => (
                      <option key={product.id} value={product.id}>
                        {product.name}
                      </option>
                    ))}
                </select>
              </label>

              <label>
                Movement type
                <select
                  value={stockForm.movement_type}
                  onChange={(event) =>
                    setStockForm({
                      ...stockForm,
                      movement_type: event.target.value as StockForm['movement_type'],
                    })
                  }
                >
                  <option value="opening">Opening stock</option>
                  <option value="received">Stock received</option>
                  <option value="issued">Stock issued</option>
                  <option value="adjustment_in">Positive adjustment</option>
                  <option value="adjustment_out">Negative adjustment</option>
                </select>
              </label>

              <label>
                Quantity
                <input
                  type="number"
                  min="0.0001"
                  step="0.0001"
                  value={stockForm.quantity}
                  onChange={(event) =>
                    setStockForm({
                      ...stockForm,
                      quantity: event.target.value,
                    })
                  }
                  required
                />
              </label>

              {(stockForm.movement_type === 'opening' ||
                stockForm.movement_type === 'received' ||
                stockForm.movement_type === 'adjustment_in') && (
                <label>
                  Unit cost ({currency_code})
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={stockForm.unit_cost}
                    onChange={(event) =>
                      setStockForm({
                        ...stockForm,
                        unit_cost: event.target.value,
                      })
                    }
                    required={stockForm.movement_type === 'opening'}
                    placeholder="Optional for this movement"
                  />
                </label>
              )}

              <label>
                Notes
                <textarea
                  value={stockForm.notes}
                  onChange={(event) =>
                    setStockForm({
                      ...stockForm,
                      notes: event.target.value,
                    })
                  }
                  rows={3}
                  placeholder="Optional notes about this movement"
                />
              </label>

              {error && <p className="catalogue-error">{error}</p>}

              <div className="catalogue-dialog-actions">
                <button
                  type="button"
                  className="catalogue-button catalogue-button-secondary"
                  onClick={() => setShowMovementDialog(false)}
                  disabled={saving}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="catalogue-button catalogue-button-primary"
                  disabled={saving}
                >
                  {saving ? 'Saving...' : 'Record movement'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showReorderDialog && (
        <div className="catalogue-dialog-backdrop">
          <div className="catalogue-dialog">
            <div className="catalogue-dialog-header">
              <div>
                <h2>Set reorder level</h2>
                <p>
                  Choose the quantity at which this product should be flagged
                  as low stock.
                </p>
              </div>
              <button
                type="button"
                className="catalogue-icon-button"
                onClick={() => setShowReorderDialog(false)}
                aria-label="Close"
              >
                <X size={20} />
              </button>
            </div>

            <form className="catalogue-form" onSubmit={handleReorderSubmit}>
              <label>
                Product
                <select
                  value={reorderProductId}
                  onChange={(event) => setReorderProductId(event.target.value)}
                  required
                >
                  <option value="">Select product</option>
                  {products
                    .filter((product) => product.is_active)
                    .map((product) => (
                      <option key={product.id} value={product.id}>
                        {product.name}
                      </option>
                    ))}
                </select>
              </label>

              <label>
                Reorder level
                <input
                  type="number"
                  min="0"
                  step="0.0001"
                  value={reorderLevel}
                  onChange={(event) => setReorderLevel(event.target.value)}
                  placeholder="Leave empty to clear the alert"
                />
              </label>

              {error && <p className="catalogue-error">{error}</p>}

              <div className="catalogue-dialog-actions">
                <button
                  type="button"
                  className="catalogue-button catalogue-button-secondary"
                  onClick={() => setShowReorderDialog(false)}
                  disabled={saving}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="catalogue-button catalogue-button-primary"
                  disabled={saving}
                >
                  {saving ? 'Saving...' : 'Save reorder level'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
