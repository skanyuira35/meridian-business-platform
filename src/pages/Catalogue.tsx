
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  Archive,
  Boxes,
  Check,
  Edit3,
  Plus,
  RotateCcw,
  Search,
  Tag,
  X,
} from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { useBusinessLocation } from '../contexts/LocationContext'
import { supabase } from '../lib/Supabase'

interface Business {
  id: string
  name: string
  currency_code: string
}

interface Category {
  id: string
  business_id: string
  item_type: 'product' | 'service'
  name: string
  description: string | null
  is_active: boolean
}

interface CatalogueItem {
  id: string
  business_id: string
  item_type: 'product' | 'service'
  category_id: string | null
  name: string
  description: string | null
  sku: string | null
  barcode: string | null
  unit_label: string
  purchase_price_minor: string | number | null
  selling_price_minor: string | number
  is_active: boolean
}

interface ItemForm {
  item_type: 'product' | 'service'
  category_id: string
  name: string
  description: string
  sku: string
  barcode: string
  unit_label: string
  purchase_price: string
  selling_price: string
  opening_quantity: string
  opening_unit_cost: string
}

const emptyItem: ItemForm = {
  item_type: 'product',
  category_id: '',
  name: '',
  description: '',
  sku: '',
  barcode: '',
  unit_label: 'unit',
  purchase_price: '',
  selling_price: '',
  opening_quantity: '0',
  opening_unit_cost: '',
}

function currencyDigits(currency: string): number {
  try {
    return (
      new Intl.NumberFormat('en', {
        style: 'currency',
        currency,
      }).resolvedOptions().maximumFractionDigits ?? 2
    )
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

  const minor = (
    whole + (fraction + '0'.repeat(digits)).slice(0, digits)
  ).replace(/^0+(?=\d)/, '')

  return minor
}

function formatMoney(
  value: string | number | null,
  currency: string,
) {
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

export default function Catalogue({
  business,
}: {
  business: Business
}) {
  const { user } = useAuth()
  const { selectedLocation, selectedLocationId } = useBusinessLocation()

  const loadRequestRef = useRef(0)
  const [items, setItems] = useState<CatalogueItem[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [role, setRole] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [query, setQuery] = useState('')
  const [kind, setKind] = useState<'all' | 'product' | 'service'>('all')
  const [showArchived, setShowArchived] = useState(false)

  const [itemDialog, setItemDialog] = useState(false)
  const [categoryDialog, setCategoryDialog] = useState(false)

  const [editingItem, setEditingItem] =
    useState<CatalogueItem | null>(null)

  const [editingCategory, setEditingCategory] =
    useState<Category | null>(null)

  const [itemForm, setItemForm] = useState<ItemForm>(emptyItem)

  const [categoryForm, setCategoryForm] = useState({
    item_type: 'product' as 'product' | 'service',
    name: '',
    description: '',
  })

  const canManage = ['owner', 'admin', 'manager'].includes(role)

  const activeCategories = categories.filter(
    (category) => category.is_active,
  )

  async function loadData() {
    const requestId = ++loadRequestRef.current
    if (!supabase || !user || !selectedLocationId) {
      setError(!supabase ? 'Your Supabase connection is unavailable.' : !selectedLocationId ? 'Choose an active location to load its catalogue.' : 'Sign in to continue.')
      setLoading(false)
      return
    }

    setLoading(true)
    setError('')

    const [itemsResult, categoriesResult, roleResult] =
      await Promise.all([
        supabase
          .from('location_catalog_items')
          .select('catalog_items(*)')
          .eq('business_id', business.id)
          .eq('location_id', selectedLocationId),

        supabase
          .from('location_catalog_categories')
          .select('catalog_categories(*)')
          .eq('business_id', business.id)
          .eq('location_id', selectedLocationId),

        supabase
          .from('business_memberships')
          .select('role')
          .eq('business_id', business.id)
          .eq('user_id', user.id)
          .maybeSingle(),
      ])

    if (requestId !== loadRequestRef.current) return

    if (itemsResult.error || categoriesResult.error) {
      setError(
        itemsResult.error?.message ??
        categoriesResult.error?.message ??
        'Could not load your catalogue.',
      )
      setLoading(false)
      return
    }

    setItems((itemsResult.data ?? []).flatMap((row: any) => row.catalog_items ? [row.catalog_items as CatalogueItem] : []))
    setCategories((categoriesResult.data ?? []).flatMap((row: any) => row.catalog_categories ? [row.catalog_categories as Category] : []))
    setRole(roleResult.data?.role ?? '')

    setLoading(false)
  }

  useEffect(() => {
    void loadData()
    // Reload when the active business or signed-in user changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [business.id, user?.id, selectedLocationId])

  const visibleItems = useMemo(() => {
    const search = query.trim().toLowerCase()

    return items.filter((item) => {
      if (item.is_active === showArchived) return false

      if (kind !== 'all' && item.item_type !== kind) {
        return false
      }

      if (!search) return true

      return [
        item.name,
        item.sku,
        item.barcode,
        item.description,
      ].some((value) => value?.toLowerCase().includes(search))
    })
  }, [items, query, kind, showArchived])

  const activeCount = items.filter(
    (item) => item.is_active,
  ).length

  const productCount = items.filter(
    (item) => item.is_active && item.item_type === 'product',
  ).length

  const serviceCount = items.filter(
    (item) => item.is_active && item.item_type === 'service',
  ).length

  function openNewItem(
    itemType: 'product' | 'service' = 'product',
  ) {
    setEditingItem(null)
    setItemForm({ ...emptyItem, item_type: itemType })
    setError('')
    setItemDialog(true)
  }

  function openEditItem(item: CatalogueItem) {
    const digits = currencyDigits(business.currency_code)
    const scale = 10 ** digits

    setEditingItem(item)

    setItemForm({
      item_type: item.item_type,
      category_id: item.category_id ?? '',
      name: item.name,
      description: item.description ?? '',
      sku: item.sku ?? '',
      barcode: item.barcode ?? '',
      unit_label: item.unit_label,
      purchase_price:
        item.purchase_price_minor === null
          ? ''
          : (Number(item.purchase_price_minor) / scale).toFixed(digits),
      selling_price:
        (Number(item.selling_price_minor) / scale).toFixed(digits),
      opening_quantity: '0',
      opening_unit_cost: '',
    })

    setError('')
    setItemDialog(true)
  }

  async function saveItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (!supabase) return
    if (!selectedLocationId) {
      setError('Choose an active location before adding a catalogue item.')
      return
    }

    const selling = toMinorUnits(itemForm.selling_price, business.currency_code)
    const purchase = itemForm.purchase_price.trim()
      ? toMinorUnits(itemForm.purchase_price, business.currency_code)
      : null
    const openingQuantity = itemForm.item_type === 'product'
      ? itemForm.opening_quantity.trim() || '0'
      : '0'
    const openingUnitCost = itemForm.opening_unit_cost.trim()
      ? toMinorUnits(itemForm.opening_unit_cost, business.currency_code)
      : null

    if (selling === null || (itemForm.purchase_price.trim() && purchase === null)) {
      setError('Enter valid prices using up to ' + currencyDigits(business.currency_code) + ' decimal places.')
      return
    }

    if (
      !editingItem &&
      (!/^\d+(\.\d{1,4})?$/.test(openingQuantity) ||
        (itemForm.opening_unit_cost.trim() && openingUnitCost === null) ||
        (Number(openingQuantity) === 0 && openingUnitCost !== null))
    ) {
      setError('Enter a valid opening quantity with up to four decimal places. Opening unit cost is only available when opening quantity is greater than zero.')
      return
    }

    setSaving(true)
    setError('')

    const payload = {
      category_id: itemForm.category_id || null,
      name: itemForm.name.trim(),
      description: itemForm.description.trim() || null,
      sku: itemForm.sku.trim() || null,
      barcode: itemForm.barcode.trim() || null,
      unit_label: itemForm.unit_label.trim(),
      purchase_price_minor: purchase,
      selling_price_minor: selling,
    }

    let saveError: { message: string } | null = null

    if (editingItem) {
      const result = await supabase
        .from('catalog_items')
        .update(payload)
        .eq('business_id', business.id)
        .eq('id', editingItem.id)
      saveError = result.error
    } else {
      const result = await supabase.rpc('create_catalog_item_at_location', {
        p_business_id: business.id,
        p_location_id: selectedLocationId,
        p_item_type: itemForm.item_type,
        p_category_id: itemForm.category_id || null,
        p_name: itemForm.name.trim(),
        p_description: itemForm.description.trim() || null,
        p_sku: itemForm.sku.trim() || null,
        p_barcode: itemForm.barcode.trim() || null,
        p_unit_label: itemForm.unit_label.trim(),
        p_purchase_price_minor: purchase,
        p_selling_price_minor: selling,
        p_initial_quantity: openingQuantity,
        p_initial_unit_cost_minor: openingUnitCost,
      })
      saveError = result.error
    }

    if (saveError) {
      setError(saveError.message)
      setSaving(false)
      return
    }

    setItemDialog(false)
    setNotice(
      editingItem
        ? 'Catalogue item updated.'
        : itemForm.item_type === 'product'
          ? 'Product, location and opening stock created together.'
          : 'Service added to your catalogue.',
    )

    setSaving(false)
    await loadData()
  }

  async function archiveItem(item: CatalogueItem) {
    if (
      !supabase ||
      !window.confirm(
        `Archive "${item.name}"? It will remain in historical records.`,
      )
    ) return

    const { error: updateError } = await supabase
      .from('catalog_items')
      .update({ is_active: false })
      .eq('business_id', business.id)
      .eq('id', item.id)

    if (updateError) {
      setError(updateError.message)
    } else {
      setNotice('Item archived. Historical references are preserved.')
      await loadData()
    }
  }

  async function restoreItem(item: CatalogueItem) {
    if (
      !supabase ||
      !window.confirm(`Restore "${item.name}" to your active catalogue?`)
    ) return

    const { error: updateError } = await supabase
      .from('catalog_items')
      .update({ is_active: true })
      .eq('business_id', business.id)
      .eq('id', item.id)

    if (updateError) {
      setError(updateError.message)
    } else {
      setNotice('Item restored to your active catalogue.')
      await loadData()
    }
  }

  function openNewCategory(
    itemType: 'product' | 'service' = 'product',
  ) {
    setEditingCategory(null)

    setCategoryForm({
      item_type: itemType,
      name: '',
      description: '',
    })

    setError('')
    setCategoryDialog(true)
  }

  function openEditCategory(category: Category) {
    setEditingCategory(category)

    setCategoryForm({
      item_type: category.item_type,
      name: category.name,
      description: category.description ?? '',
    })

    setError('')
    setCategoryDialog(true)
  }

  async function saveCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (!supabase) return

    setSaving(true)
    setError('')

    const payload = {
      name: categoryForm.name.trim(),
      description: categoryForm.description.trim() || null,
    }

    const result = editingCategory
      ? await supabase
          .from('catalog_categories')
          .update(payload)
          .eq('business_id', business.id)
          .eq('id', editingCategory.id)
      : await supabase
          .from('catalog_categories')
          .insert({
            ...payload,
            business_id: business.id,
            item_type: categoryForm.item_type,
          })
          .select()
          .single()

    if (result.error) {
      setError(result.error.message)
      setSaving(false)
      return
    }

    const savedCategoryId = (result.data as Category | null)?.id
    if (!editingCategory && savedCategoryId) {
      const { error: locationLinkError } = await supabase
        .from('location_catalog_categories')
        .insert({ business_id: business.id, location_id: selectedLocationId, catalog_category_id: savedCategoryId, item_type: categoryForm.item_type })
      if (locationLinkError) {
        setError('Category saved, but location assignment failed: ' + locationLinkError.message)
        setSaving(false)
        return
      }
    }

    setCategoryDialog(false)

    setNotice(
      editingCategory
        ? 'Category updated.'
        : 'Category created.',
    )

    setSaving(false)
    await loadData()
  }

  async function archiveCategory(category: Category) {
    if (
      !supabase ||
      !window.confirm(
        `Archive category "${category.name}"? Existing items will keep their category history.`,
      )
    ) return

    const { error: updateError } = await supabase
      .from('catalog_categories')
      .update({ is_active: false })
      .eq('business_id', business.id)
      .eq('id', category.id)

    if (updateError) {
      setError(updateError.message)
    } else {
      setNotice('Category archived.')
      await loadData()
    }
  }

  async function restoreCategory(category: Category) {
    if (
      !supabase ||
      !window.confirm(`Restore category "${category.name}"?`)
    ) return

    const { error: updateError } = await supabase
      .from('catalog_categories')
      .update({ is_active: true })
      .eq('business_id', business.id)
      .eq('id', category.id)

    if (updateError) {
      setError(updateError.message)
    } else {
      setNotice('Category restored.')
      await loadData()
    }
  }

  return (
    <div className="catalogue-page">

      <div className="page-heading">
        <div>
          <p className="eyebrow">
            BUSINESS OPERATIONS / STAGE 2.1
          </p>

          <h1>Products &amp; Services</h1>

          <p className="page-subtitle">
            Manage the products, services, categories and prices available at this location.
          </p>
        </div>

        {canManage && (
          <button
            className="primary-button"
            type="button"
            onClick={() => openNewItem()}
          >
            <Plus size={17} /> Add item
          </button>
        )}
      </div>

      <div className="catalogue-summary">
        <div>
          <span>Active catalogue items</span>
          <strong>{activeCount}</strong>
        </div>

        <div>
          <span>Products</span>
          <strong>{productCount}</strong>
        </div>

        <div>
          <span>Services</span>
          <strong>{serviceCount}</strong>
        </div>

        <div>
          <span>Categories</span>
          <strong>{activeCategories.length}</strong>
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
            {(['all', 'product', 'service'] as const).map((value) => (
              <button
                key={value}
                type="button"
                className={kind === value ? 'selected' : ''}
                onClick={() => setKind(value)}
              >
                {value === 'all'
                  ? 'All items'
                  : value === 'product'
                    ? 'Products'
                    : 'Services'}
              </button>
            ))}
          </div>

          <label className="catalogue-search">
            <Search size={16} />

            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search name, SKU or barcode"
            />
          </label>

          <label className="catalogue-archived">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(event) =>
                setShowArchived(event.target.checked)
              }
            />
            Show archived
          </label>

        </div>

        {loading ? (
          <div className="catalogue-empty">
            Loading your catalogue…
          </div>
        ) : visibleItems.length === 0 ? (
          <div className="catalogue-empty">

            <span className="catalogue-empty-icon">
              <Boxes size={25} />
            </span>

            <strong>
              {showArchived
                ? 'No archived items'
                : 'Your catalogue is ready'}
            </strong>

            <p>
              {showArchived
                ? 'Archived products and services will appear here.'
                : 'Add the first product or service your business offers.'}
            </p>

            {!showArchived && canManage && (
              <button
                className="outline-button"
                type="button"
                onClick={() => openNewItem()}
              >
                <Plus size={15} /> Add your first item
              </button>
            )}

          </div>
        ) : (
          <div className="catalogue-table-wrap">

            <table className="catalogue-table">

              <thead>
                <tr>
                  <th>Item</th>
                  <th>Category</th>
                  <th>SKU</th>
                  <th>Purchase cost</th>
                  <th>Selling price</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>

              <tbody>
                {visibleItems.map((item) => {
                  const category = categories.find(
                    (entry) => entry.id === item.category_id,
                  )

                  return (
                    <tr key={item.id}>

                      <td>
                        <strong>{item.name}</strong>
                        <small>
                          {item.item_type === 'product'
                            ? 'Product'
                            : 'Service'}{' '}
                          · per {item.unit_label}
                        </small>
                      </td>

                      <td>
                        {category?.name ?? 'Uncategorised'}
                        {category && !category.is_active && (
                          <small>Archived category</small>
                        )}
                      </td>

                      <td>{item.sku ?? '—'}</td>

                      <td>
                        {formatMoney(
                          item.purchase_price_minor,
                          business.currency_code,
                        )}
                      </td>

                      <td className="catalogue-price">
                        {formatMoney(
                          item.selling_price_minor,
                          business.currency_code,
                        )}
                      </td>

                      <td>
                        <span
                          className={
                            item.is_active
                              ? 'catalogue-status active'
                              : 'catalogue-status'
                          }
                        >
                          {item.is_active ? 'Active' : 'Archived'}
                        </span>
                      </td>

                      <td>
                        {canManage && (
                          <div className="catalogue-actions">

                            {item.is_active && (
                              <button
                                type="button"
                                title="Edit item"
                                onClick={() => openEditItem(item)}
                              >
                                <Edit3 size={15} />
                              </button>
                            )}

                            {item.is_active && (
                              <button
                                type="button"
                                title="Archive item"
                                onClick={() => void archiveItem(item)}
                              >
                                <Archive size={15} />
                              </button>
                            )}

                            {!item.is_active && (
                              <button
                                type="button"
                                title="Restore item"
                                onClick={() => void restoreItem(item)}
                              >
                                <RotateCcw size={15} />
                              </button>
                            )}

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

      <section className="catalogue-panel category-panel">

        <div className="catalogue-section-heading">

          <div>
            <h2>
              <Tag size={17} /> Categories
            </h2>

            <p>
              Keep products and services organised.
            </p>
          </div>

          {canManage && (
            <button
              className="outline-button"
              type="button"
              onClick={() => openNewCategory()}
            >
              <Plus size={15} /> Add category
            </button>
          )}

        </div>

        
<div className="category-list">
  {categories
    .filter((category) =>
      showArchived ? !category.is_active : category.is_active,
    )
    .map((category) => (
      <div className="category-row" key={category.id}>
        <span className="category-kind">
          {category.item_type === 'product' ? 'P' : 'S'}
        </span>

        <span className="category-copy">
          <strong>{category.name}</strong>
          <small>
            {category.item_type === 'product'
              ? 'Product category'
              : 'Service category'}
          </small>
        </span>

        {canManage && (
          <div className="catalogue-actions">
            {category.is_active && (
              <button
                type="button"
                title="Edit category"
                onClick={() => openEditCategory(category)}
              >
                <Edit3 size={15} />
              </button>
            )}

            {category.is_active && (
              <button
                type="button"
                title="Archive category"
                onClick={() => void archiveCategory(category)}
              >
                <Archive size={15} />
              </button>
            )}
            {!category.is_active && (
              <button
                type="button"
                title="Restore category"
                onClick={() => void restoreCategory(category)}
              >
                <RotateCcw size={15} />
              </button>
            )}
          </div>
        )}
      </div>
    ))}

  {categories.filter((category) =>
    showArchived ? !category.is_active : category.is_active,
  ).length === 0 && (
    <p className="catalogue-empty">
      No categories yet. Add one to organise your catalogue.
    </p>
  )}
</div>
</section>

{itemDialog && (
  <div className="catalogue-dialog-backdrop">
    <section className="catalogue-dialog">
      <div className="catalogue-section-heading">
        <div>
          <h2>{editingItem ? 'Edit item' : 'Add catalogue item'}</h2>
          <p>Enter the details for this product or service.</p>
        </div>
        <button
          type="button"
          className="catalogue-close"
          onClick={() => setItemDialog(false)}
          aria-label="Close dialog"
        >
          <X size={19} />
        </button>
      </div>

      <form className="catalogue-form" onSubmit={saveItem}>
        <label>
          Item type
          <select
            value={itemForm.item_type}
            disabled={!!editingItem}
            onChange={(event) =>
              setItemForm((prev) => ({
                ...prev,
                item_type: event.target.value as 'product' | 'service',
                category_id: '',
                opening_quantity: '0',
                opening_unit_cost: '',
              }))
            }
          >
            <option value="product">Product</option>
            <option value="service">Service</option>
          </select>
        </label>

        <label>
          Name *
          <input
            required
            maxLength={160}
            value={itemForm.name}
            onChange={(event) =>
              setItemForm((prev) => ({ ...prev, name: event.target.value }))
            }
            placeholder="e.g. Bottled water"
          />
        </label>

        <label>
          Category
          <select
            value={itemForm.category_id}
            onChange={(event) =>
              setItemForm((prev) => ({
                ...prev,
                category_id: event.target.value,
              }))
            }
          >
            <option value="">Uncategorised</option>
            {activeCategories
              .filter((category) => category.item_type === itemForm.item_type)
              .map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
          </select>
        </label>

        <label>
          Description
          <textarea
            value={itemForm.description}
            onChange={(event) =>
              setItemForm((prev) => ({
                ...prev,
                description: event.target.value,
              }))
            }
            placeholder="Optional description"
          />
        </label>

        <div className="catalogue-form-grid">
          <label>
            SKU
            <input
              value={itemForm.sku}
              onChange={(event) =>
                setItemForm((prev) => ({ ...prev, sku: event.target.value }))
              }
              placeholder="Optional"
            />
          </label>

          <label>
            Barcode
            <input
              value={itemForm.barcode}
              onChange={(event) =>
                setItemForm((prev) => ({
                  ...prev,
                  barcode: event.target.value,
                }))
              }
              placeholder="Optional"
            />
          </label>
        </div>

        <label>
          Unit label *
          <input
            required
            maxLength={40}
            value={itemForm.unit_label}
            onChange={(event) =>
              setItemForm((prev) => ({
                ...prev,
                unit_label: event.target.value,
              }))
            }
            placeholder="e.g. piece, hour, service"
          />
        </label>

        <div className="catalogue-form-grid">
          <label>
            Default purchase cost ({business.currency_code})
            <input
              inputMode="decimal"
              value={itemForm.purchase_price}
              onChange={(event) =>
                setItemForm((prev) => ({
                  ...prev,
                  purchase_price: event.target.value,
                }))
              }
              placeholder="Optional"
            />
          </label>

          <label>
            Selling price ({business.currency_code}) *
            <input
              required
              inputMode="decimal"
              value={itemForm.selling_price}
              onChange={(event) =>
                setItemForm((prev) => ({
                  ...prev,
                  selling_price: event.target.value,
                }))
              }
              placeholder="0.00"
            />
          </label>
        </div>

        {!editingItem && itemForm.item_type === 'product' && (
          <div className="catalogue-opening-stock">
            <h3>Opening stock</h3>
            <p>
              Set the quantity already available at {selectedLocation?.name ?? 'this location'}.
              SKM will record it as opening stock automatically.
            </p>
            <label>
              Opening quantity *
              <input
                required
                inputMode="decimal"
                value={itemForm.opening_quantity}
                onChange={(event) =>
                  setItemForm((prev) => ({
                    ...prev,
                    opening_quantity: event.target.value,
                    opening_unit_cost: Number(event.target.value) > 0 ? prev.opening_unit_cost : '',
                  }))
                }
                placeholder="0"
              />
            </label>
            {Number(itemForm.opening_quantity) > 0 && (
              <label>
                Opening stock unit cost ({business.currency_code}, optional)
                <input
                  inputMode="decimal"
                  value={itemForm.opening_unit_cost}
                  onChange={(event) =>
                    setItemForm((prev) => ({
                      ...prev,
                      opening_unit_cost: event.target.value,
                    }))
                  }
                  placeholder="Leave blank if unknown"
                />
                <small>
                  This values the opening stock only. It does not change the default purchase cost above.
                </small>
              </label>
            )}
          </div>
        )}

        <div className="catalogue-dialog-actions">
          <button
            type="button"
            className="outline-button"
            onClick={() => setItemDialog(false)}
            disabled={saving}
          >
            Cancel
          </button>
          <button className="primary-button" type="submit" disabled={saving}>
            {saving ? 'Saving…' : editingItem ? 'Save changes' : 'Add item'}
          </button>
        </div>
      </form>
    </section>
  </div>
)}

{categoryDialog && (
  <div className="catalogue-dialog-backdrop">
    <section className="catalogue-dialog">
      <div className="catalogue-section-heading">
        <div>
          <h2>{editingCategory ? 'Edit category' : 'Add category'}</h2>
          <p>Organise your products or services.</p>
        </div>
        <button
          type="button"
          className="catalogue-close"
          onClick={() => setCategoryDialog(false)}
          aria-label="Close dialog"
        >
          <X size={19} />
        </button>
      </div>

      <form className="catalogue-form" onSubmit={saveCategory}>
        <label>
          Category type
          <select
            value={categoryForm.item_type}
            disabled={!!editingCategory}
            onChange={(event) =>
              setCategoryForm((prev) => ({
                ...prev,
                item_type: event.target.value as 'product' | 'service',
              }))
            }
          >
            <option value="product">Product</option>
            <option value="service">Service</option>
          </select>
        </label>

        <label>
          Category name *
          <input
            required
            maxLength={100}
            value={categoryForm.name}
            onChange={(event) =>
              setCategoryForm((prev) => ({
                ...prev,
                name: event.target.value,
              }))
            }
            placeholder="e.g. Beverages"
          />
        </label>

        <label>
          Description
          <textarea
            value={categoryForm.description}
            onChange={(event) =>
              setCategoryForm((prev) => ({
                ...prev,
                description: event.target.value,
              }))
            }
            placeholder="Optional description"
          />
        </label>

        <div className="catalogue-dialog-actions">
          <button
            type="button"
            className="outline-button"
            onClick={() => setCategoryDialog(false)}
            disabled={saving}
          >
            Cancel
          </button>
          <button className="primary-button" type="submit" disabled={saving}>
            {saving
              ? 'Saving…'
              : editingCategory
                ? 'Save changes'
                : 'Add category'}
          </button>
        </div>
      </form>
    </section>
  </div>
)}
</div>
)
    }
