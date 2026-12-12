
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  Check,
  ClipboardList,
  Clock3,
  Edit3,
  Plus,
  RefreshCw,
  Search,
  Send,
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
  name: string
  sku: string | null
  unit_label: string
  is_active: boolean
  item_type: 'product' | 'service'
}

interface PurchasePlan {
  id: string
  business_id: string
  plan_number: string
  status: 'draft' | 'approved' | 'rejected' | 'cancelled'
  planned_for_date: string | null
  currency_code: string
  notes: string | null
  created_at: string
  approved_at: string | null
}

interface PurchasePlanItem {
  id: string
  purchase_plan_id: string
  catalog_item_id: string
  product_name_snapshot: string
  sku_snapshot: string | null
  unit_label_snapshot: string
  quantity_planned: number | string
  estimated_unit_cost_minor: number | string | null
  notes: string | null
}

interface PlanLine {
  catalog_item_id: string
  quantity: string
  estimated_cost: string
  notes: string
}

interface PlanForm {
  plan_number: string
  planned_for_date: string
  notes: string
  items: PlanLine[]
}

const emptyLine: PlanLine = {
  catalog_item_id: '',
  quantity: '1',
  estimated_cost: '',
  notes: '',
}

const emptyForm: PlanForm = {
  plan_number: '',
  planned_for_date: '',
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

function formatMoney(
  value: string | number | null,
  currency: string,
): string {
  if (value === null || value === undefined || value === '') {
    return 'Not estimated'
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

function statusLabel(status: PurchasePlan['status']): string {
  const labels: Record<PurchasePlan['status'], string> = {
    draft: 'Draft',
    approved: 'Approved',
    rejected: 'Rejected',
    cancelled: 'Cancelled',
  }

  return labels[status]
}

export default function Purchases({
  business,
}: {
  business: Business
}) {
  const { user } = useAuth()

  const [products, setProducts] = useState<Product[]>([])
  const [plans, setPlans] = useState<PurchasePlan[]>([])
  const [planItems, setPlanItems] = useState<PurchasePlanItem[]>([])
  const [role, setRole] = useState('')

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<
    'all' | 'draft' | 'approved' | 'closed'
  >('all')

  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingPlan, setEditingPlan] = useState<PurchasePlan | null>(null)
  const [form, setForm] = useState<PlanForm>(emptyForm)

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
      plansResult,
      itemsResult,
      roleResult,
    ] = await Promise.all([
      supabase
        .from('catalog_items')
        .select('id, name, sku, unit_label, is_active, item_type')
        .eq('business_id', business.id)
        .eq('item_type', 'product')
        .eq('is_active', true)
        .order('name'),

      supabase
        .from('purchase_plans')
        .select('*')
        .eq('business_id', business.id)
        .order('created_at', { ascending: false }),

      supabase
        .from('purchase_plan_items')
        .select('*')
        .eq('business_id', business.id)
        .order('created_at'),

      supabase
        .from('business_memberships')
        .select('role')
        .eq('business_id', business.id)
        .eq('user_id', user.id)
        .maybeSingle(),
    ])

    const firstError =
      productsResult.error ??
      plansResult.error ??
      itemsResult.error

    if (firstError) {
      setError(firstError.message)
      setLoading(false)
      return
    }

    setProducts((productsResult.data ?? []) as Product[])
    setPlans((plansResult.data ?? []) as PurchasePlan[])
    setPlanItems((itemsResult.data ?? []) as PurchasePlanItem[])
    setRole(roleResult.data?.role ?? '')
    setLoading(false)
  }

  useEffect(() => {
    void loadData()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [business.id, user?.id])

  const visiblePlans = useMemo(() => {
    const search = query.trim().toLowerCase()

    return plans.filter((plan) => {
      if (filter === 'draft' && plan.status !== 'draft') return false
      if (filter === 'approved' && plan.status !== 'approved') return false
      if (
        filter === 'closed' &&
        !['rejected', 'cancelled'].includes(plan.status)
      ) return false

      if (!search) return true

      return [
        plan.plan_number,
        plan.notes,
        plan.status,
      ].some((value) => value?.toLowerCase().includes(search))
    })
  }, [plans, filter, query])

  const planItemCounts = useMemo(() => {
    const counts = new Map<string, number>()

    for (const item of planItems) {
      counts.set(
        item.purchase_plan_id,
        (counts.get(item.purchase_plan_id) ?? 0) + 1,
      )
    }

    return counts
  }, [planItems])

  const draftCount = plans.filter(
    (plan) => plan.status === 'draft',
  ).length

  const approvedCount = plans.filter(
    (plan) => plan.status === 'approved',
  ).length

  const totalPlannedItems = planItems.length

  function generatePlanNumber(): string {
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

    return `PLAN-${date}-${time}`
  }

  function openNewPlan() {
    setEditingPlan(null)
    setForm({
      ...emptyForm,
      plan_number: generatePlanNumber(),
    })
    setError('')
    setDialogOpen(true)
  }

  function openEditPlan(plan: PurchasePlan) {
    const lines = planItems
      .filter((item) => item.purchase_plan_id === plan.id)
      .map((item) => ({
        catalog_item_id: item.catalog_item_id,
        quantity: String(item.quantity_planned),
        estimated_cost:
          item.estimated_unit_cost_minor === null
            ? ''
            : (
                Number(item.estimated_unit_cost_minor) /
                10 ** currencyDigits(business.currency_code)
              ).toFixed(currencyDigits(business.currency_code)),
        notes: item.notes ?? '',
      }))

    setEditingPlan(plan)
    setForm({
      plan_number: plan.plan_number,
      planned_for_date: plan.planned_for_date ?? '',
      notes: plan.notes ?? '',
      items: lines.length > 0 ? lines : [{ ...emptyLine }],
    })
    setError('')
    setDialogOpen(true)
  }

  function updateLine(index: number, changes: Partial<PlanLine>) {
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

  async function savePlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (!supabase) return

    if (!form.plan_number.trim()) {
      setError('Enter a purchase plan number.')
      return
    }

    if (form.items.length === 0) {
      setError('Add at least one product to the purchase plan.')
      return
    }

    const seenProducts = new Set<string>()

    const rpcItems: {
      catalog_item_id: string
      quantity_planned: string
      estimated_unit_cost_minor: string | null
      notes: string | null
    }[] = []

    for (const [index, item] of form.items.entries()) {
      if (!item.catalog_item_id) {
        setError(`Select a product on line ${index + 1}.`)
        return
      }

      if (seenProducts.has(item.catalog_item_id)) {
        setError('Each product can only appear once in a purchase plan.')
        return
      }

      seenProducts.add(item.catalog_item_id)

      if (
        !/^\d+(\.\d{1,4})?$/.test(item.quantity.trim()) ||
        Number(item.quantity) <= 0
      ) {
        setError(
          `Enter a valid quantity greater than zero on line ${index + 1}.`,
        )
        return
      }

      let estimatedCostMinor: string | null = null

      if (item.estimated_cost.trim()) {
        estimatedCostMinor = toMinorUnits(
          item.estimated_cost,
          business.currency_code,
        )

        if (estimatedCostMinor === null) {
          setError(
            `Enter a valid estimated unit cost on line ${index + 1}, using up to ${currencyDigits(business.currency_code)} decimal places.`,
          )
          return
        }
      }

      rpcItems.push({
        catalog_item_id: item.catalog_item_id,
        quantity_planned: item.quantity.trim(),
        estimated_unit_cost_minor: estimatedCostMinor,
        notes: item.notes.trim() || null,
      })
    }

    if (form.notes.length > 3000) {
      setError('Plan notes cannot exceed 3000 characters.')
      return
    }

    setSaving(true)
    setError('')

    const { error: rpcError } = await supabase.rpc(
      'save_purchase_plan',
      {
        p_business_id: business.id,
        p_plan_number: form.plan_number.trim(),
        p_planned_for_date: form.planned_for_date || null,
        p_currency_code: business.currency_code,
        p_notes: form.notes.trim() || null,
        p_items: rpcItems,
        p_plan_id: editingPlan?.id ?? null,
      },
    )

    if (rpcError) {
      setError(rpcError.message)
      setSaving(false)
      return
    }

    setDialogOpen(false)
    setNotice(
      editingPlan
        ? 'Purchase plan updated successfully.'
        : 'Purchase plan created successfully.',
    )
    setSaving(false)
    await loadData()
  }

  async function changePlanStatus(
    plan: PurchasePlan,
    status: 'approved' | 'rejected' | 'cancelled',
  ) {
    if (!supabase) return

    const confirmation: Record<typeof status, string> = {
      approved: 'Approve this purchase plan?',
      rejected: 'Reject this purchase plan?',
      cancelled: 'Cancel this purchase plan?',
    }

    if (!window.confirm(confirmation[status])) return

    setSaving(true)
    setError('')
    setNotice('')

    const { error: rpcError } = await supabase.rpc(
      'set_purchase_plan_status',
      {
        p_business_id: business.id,
        p_plan_id: plan.id,
        p_status: status,
      },
    )

    if (rpcError) {
      setError(rpcError.message)
      setSaving(false)
      return
    }

    const messages: Record<typeof status, string> = {
      approved: 'Purchase plan approved. No stock or money has been changed.',
      rejected: 'Purchase plan rejected.',
      cancelled: 'Purchase plan cancelled.',
    }

    setNotice(messages[status])
    setSaving(false)
    await loadData()
  }
  
  return (
    <div className="catalogue-page purchases-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">BUSINESS OPERATIONS / STAGE 2.4</p>
          <h1>Purchases & Plans</h1>
          <p className="page-subtitle">
            Plan purchases, manage supplier orders and track incoming stock.
          </p>
        </div>

        <button
          className="primary-button"
          type="button"
          onClick={openNewPlan}
          disabled={!canCreate || loading}
        >
          <Plus size={16} />
          New purchase plan
        </button>
      </div>

      <div className="catalogue-summary">
        <div>
          <span>Total purchase plans</span>
          <strong>{plans.length}</strong>
        </div>

        <div>
          <span>Draft plans</span>
          <strong>{draftCount}</strong>
        </div>

        <div>
          <span>Approved plans</span>
          <strong>{approvedCount}</strong>
        </div>

        <div>
          <span>Planned product lines</span>
          <strong>{totalPlannedItems}</strong>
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
              ['all', 'All plans'],
              ['draft', 'Draft'],
              ['approved', 'Approved'],
              ['closed', 'Rejected / Cancelled'],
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
              placeholder="Search plan number or notes"
            />
          </label>
        </div>

        <div className="catalogue-table-wrap">
          <table className="catalogue-table">
            <thead>
              <tr>
                <th>Plan number</th>
                <th>Planned date</th>
                <th>Products</th>
                <th>Status</th>
                <th>Created</th>
                <th>Actions</th>
              </tr>
            </thead>

            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6}>
                    <div className="catalogue-empty">
                      Loading purchase plans…
                    </div>
                  </td>
                </tr>
              ) : visiblePlans.length === 0 ? (
                <tr>
                  <td colSpan={6}>
                    <div className="catalogue-empty">
                      <span className="catalogue-empty-icon">
                        <ClipboardList size={25} />
                      </span>
                      <strong>
                        {plans.length === 0
                          ? 'No purchase plans yet'
                          : 'No matching purchase plans'}
                      </strong>
                      <p>
                        {plans.length === 0
                          ? 'Create a plan to organize the products your business intends to purchase.'
                          : 'Try changing your search or status filter.'}
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                visiblePlans.map((plan) => (
                  <tr key={plan.id}>
                    <td>
                      <strong>{plan.plan_number}</strong>
                      {plan.notes && (
                        <small className="catalogue-secondary">
                          {plan.notes}
                        </small>
                      )}
                    </td>

                    <td>
                      {plan.planned_for_date
                        ? new Date(
                            `${plan.planned_for_date}T00:00:00`,
                          ).toLocaleDateString()
                        : 'Not set'}
                    </td>

                    <td>
                      {planItemCounts.get(plan.id) ?? 0}
                    </td>

                    <td>
                      <span
                        className={`status-badge status-${plan.status}`}
                      >
                        {statusLabel(plan.status)}
                      </span>
                    </td>

                    <td>
                      {new Date(plan.created_at).toLocaleDateString()}
                    </td>

                    <td>
                      <div className="catalogue-actions">
                        {plan.status === 'draft' && canCreate && (
                          <button
                            className="icon-button"
                            type="button"
                            title="Edit plan"
                            onClick={() => openEditPlan(plan)}
                            disabled={saving}
                          >
                            <Edit3 size={16} />
                          </button>
                        )}

                        {plan.status === 'draft' && canApprove && (
                          <button
                            className="icon-button"
                            type="button"
                            title="Approve plan"
                            onClick={() =>
                              void changePlanStatus(plan, 'approved')
                            }
                            disabled={saving}
                          >
                            <Check size={16} />
                          </button>
                        )}

                        {plan.status === 'draft' && canApprove && (
                          <button
                            className="icon-button danger"
                            type="button"
                            title="Reject plan"
                            onClick={() =>
                              void changePlanStatus(plan, 'rejected')
                            }
                            disabled={saving}
                          >
                            <X size={16} />
                          </button>
                        )}

                        {plan.status === 'draft' && canApprove && (
                          <button
                            className="icon-button"
                            type="button"
                            title="Cancel plan"
                            onClick={() =>
                              void changePlanStatus(plan, 'cancelled')
                            }
                            disabled={saving}
                          >
                            <Clock3 size={16} />
                          </button>
                        )}

                        {plan.status !== 'draft' && (
                          <span className="catalogue-secondary">
                            No actions
                          </span>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="catalogue-footer">
          <span>
            Showing {visiblePlans.length} of {plans.length} purchase plans
          </span>

          <button
            className="secondary-button"
            type="button"
            onClick={() => void loadData()}
            disabled={loading}
          >
            <RefreshCw size={15} />
            Refresh
          </button>
        </div>
      </section>

      <section className="catalogue-panel">
        <div className="catalogue-section-heading">
          <div>
            <h2>Purchase workflow</h2>
            <p>
              Follow each step from planning to receiving stock.
            </p>
          </div>
        </div>

        <div className="catalogue-summary purchase-workflow">
          <div>
            <span>01 — Planning</span>
            <strong>Purchase plans</strong>
            <p>Create and approve intended purchases.</p>
          </div>

          <div>
            <span>02 — Ordering</span>
            <strong>Purchase orders</strong>
            <p>Place orders with registered suppliers.</p>
          </div>

          <div>
            <span>03 — Receiving</span>
            <strong>Goods received</strong>
            <p>Record delivered products and update stock.</p>
          </div>

          <div>
            <span>04 — History</span>
            <strong>Purchase records</strong>
            <p>Review orders and delivery history.</p>
          </div>
        </div>

        <p className="catalogue-secondary">
          Approving a purchase plan does not deduct money or change
          inventory. Stock changes only when goods are received.
        </p>
      </section>

      {dialogOpen && (
        <div className="catalogue-modal-backdrop">
          <section
            className="catalogue-modal purchase-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="purchase-plan-title"
          >
            <div className="catalogue-modal-header">
              <div>
                <p className="eyebrow">PURCHASE PLANNING</p>
                <h2 id="purchase-plan-title">
                  {editingPlan
                    ? 'Edit purchase plan'
                    : 'Create purchase plan'}
                </h2>
                <p>
                  Add the physical products your business intends to buy.
                </p>
              </div>

              <button
                className="icon-button"
                type="button"
                aria-label="Close dialog"
                onClick={() => setDialogOpen(false)}
                disabled={saving}
              >
                <X size={19} />
              </button>
            </div>

            <form onSubmit={savePlan}>
              <div className="catalogue-form-grid">
                <label className="catalogue-field">
                  <span>Plan number *</span>
                  <input
                    value={form.plan_number}
                    onChange={(event) =>
                      setForm((previous) => ({
                        ...previous,
                        plan_number: event.target.value,
                      }))
                    }
                    required
                    maxLength={60}
                    placeholder="e.g. PLAN-001"
                  />
                </label>

                <label className="catalogue-field">
                  <span>Planned purchase date</span>
                  <input
                    type="date"
                    value={form.planned_for_date}
                    onChange={(event) =>
                      setForm((previous) => ({
                        ...previous,
                        planned_for_date: event.target.value,
                      }))
                    }
                  />
                </label>
              </div>

              <div className="catalogue-modal-section">
                <div className="catalogue-section-heading">
                  <div>
                    <h3>Products to purchase</h3>
                    <p>
                      Estimated unit costs are optional.
                      Currency: {business.currency_code}
                    </p>
                  </div>

                  <button
                    className="secondary-button"
                    type="button"
                    onClick={addLine}
                    disabled={form.items.length >= 500}
                  >
                    <Plus size={15} />
                    Add product
                  </button>
                </div>

                {form.items.map((item, index) => (
                  <div
                    className="purchase-plan-line"
                    key={index}
                  >
                    <div className="purchase-plan-line-heading">
                      <strong>Product {index + 1}</strong>

                      <button
                        className="icon-button danger"
                        type="button"
                        title="Remove product"
                        onClick={() => removeLine(index)}
                        disabled={form.items.length === 1}
                      >
                        <X size={16} />
                      </button>
                    </div>

                    <label className="catalogue-field">
                      <span>Product *</span>
                      <select
                        value={item.catalog_item_id}
                        onChange={(event) =>
                          updateLine(index, {
                            catalog_item_id: event.target.value,
                          })
                        }
                        required
                      >
                        <option value="">Select a product</option>
                        {products.map((product) => (
                          <option
                            key={product.id}
                            value={product.id}
                          >
                            {product.name}
                            {product.sku ? ` (${product.sku})` : ''}
                          </option>
                        ))}
                      </select>
                    </label>

                    <div className="catalogue-form-grid">
                      <label className="catalogue-field">
                        <span>Quantity *</span>
                        <input
                          type="number"
                          min="0.0001"
                          step="0.0001"
                          value={item.quantity}
                          onChange={(event) =>
                            updateLine(index, {
                              quantity: event.target.value,
                            })
                          }
                          required
                        />
                      </label>

                      <label className="catalogue-field">
                        <span>Estimated unit cost ({business.currency_code})</span>
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={item.estimated_cost}
                          onChange={(event) =>
                            updateLine(index, {
                              estimated_cost: event.target.value,
                            })
                          }
                          placeholder="Optional"
                        />
                      </label>
                    </div>

                    <label className="catalogue-field">
                      <span>Line notes</span>
                      <input
                        value={item.notes}
                        onChange={(event) =>
                          updateLine(index, {
                            notes: event.target.value,
                          })
                        }
                        maxLength={1000}
                        placeholder="Optional product notes"
                      />
                    </label>
                  </div>
                ))}
              </div>

              <label className="catalogue-field">
                <span>Plan notes</span>
                <textarea
                  value={form.notes}
                  onChange={(event) =>
                    setForm((previous) => ({
                      ...previous,
                      notes: event.target.value,
                    }))
                  }
                  rows={3}
                  maxLength={3000}
                  placeholder="Add general purchase planning notes..."
                />
              </label>

              {error && (
                <div className="catalogue-error">{error}</div>
              )}

              <div className="catalogue-modal-actions">
                <button
                  className="secondary-button"
                  type="button"
                  onClick={() => setDialogOpen(false)}
                  disabled={saving}
                >
                  Cancel
                </button>

                <button
                  className="primary-button"
                  type="submit"
                  disabled={saving || products.length === 0}
                >
                  {saving ? (
                    <>
                      <RefreshCw size={16} />
                      Saving…
                    </>
                  ) : (
                    <>
                      <Send size={16} />
                      {editingPlan ? 'Save changes' : 'Create plan'}
                    </>
                  )}
                </button>
              </div>

              {products.length === 0 && (
                <p className="catalogue-secondary">
                  Add active physical products to your catalogue before
                  creating a purchase plan.
                </p>
              )}
            </form>
          </section>
        </div>
      )}
    </div>
  )
      }
                        
