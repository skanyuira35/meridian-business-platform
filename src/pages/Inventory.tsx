
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  Boxes,
  Check,
  ClipboardList,
  Clock3,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  X,
} from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { supabase } from '../lib/Supabase'
import { useBusinessLocation } from '../contexts/LocationContext'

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
    | 'transfer_in'
    | 'transfer_out'
  quantity: string | number
  quantity_before: string | number
  quantity_after: string | number
  unit_cost_minor: string | number | null
  notes: string | null
  created_at: string
  created_by: string
}

interface InventoryReturn {
  id: string
  sale_id: string
  location_id: string
  return_number: string
  settlement_type: 'refund' | 'credit_note'
  reason: string | null
  total_minor: string | number
  refunded_minor: string | number
  processed_at: string
  refund_payment_method: string | null
  refund_reference: string | null
}

interface InventoryReturnLine {
  id: string
  return_id: string
  item_name_snapshot: string
  sku_snapshot: string | null
  unit_label_snapshot: string
  quantity: string | number
  disposition: 'restock' | 'damaged' | 'quarantine' | 'write_off' | 'not_applicable'
  total_minor: string | number
}

interface NonSellableStock {
  id: string
  catalog_item_id: string
  source_return_id: string
  source_return_item_id: string
  status: 'quarantined' | 'damaged' | 'released' | 'written_off'
  original_disposition: 'damaged' | 'quarantine' | 'write_off'
  quantity: string | number
  unit_cost_minor: string | number | null
  notes: string | null
  resolution_note: string | null
  received_at: string
  resolved_at: string | null
}

interface Stocktake {
  id: string
  stocktake_number: string
  status: 'draft' | 'completed' | 'cancelled'
  notes: string | null
  created_at: string
  completed_at: string | null
}

interface StocktakeItem {
  id: string
  stocktake_id?: string
  catalog_item_id: string
  quantity_snapshot: string | number
  average_unit_cost_minor: string | number | null
  counted_quantity: string | number | null
  variance_quantity: string | number | null
  notes: string | null
  counted_at: string | null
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

function dispositionLabel(disposition: InventoryReturnLine['disposition']): string {
  const labels: Record<InventoryReturnLine['disposition'], string> = {
    restock: 'Restocked',
    damaged: 'Damaged',
    quarantine: 'Quarantine',
    write_off: 'Write-off',
    not_applicable: 'Not applicable (service)',
  }

  return labels[disposition]
}

function movementLabel(type: Movement['movement_type']): string {
  const labels: Record<Movement['movement_type'], string> = {
    opening: 'Opening stock',
    received: 'Stock received',
    issued: 'Stock issued',
    adjustment_in: 'Positive adjustment',
    adjustment_out: 'Negative adjustment',
    transfer_in: 'Transfer received',
    transfer_out: 'Transfer sent',
  }

  return labels[type]
}

export default function Inventory({
  business,
}: {
  business: Business
}) {
  const { user } = useAuth()
  const { selectedLocation, selectedLocationId } = useBusinessLocation()

  const loadRequestRef = useRef(0)
  const [products, setProducts] = useState<Product[]>([])
  const [stocks, setStocks] = useState<Stock[]>([])
  const [movements, setMovements] = useState<Movement[]>([])
  const [returnHistory, setReturnHistory] = useState<InventoryReturn[]>([])
  const [returnHistoryLines, setReturnHistoryLines] = useState<InventoryReturnLine[]>([])
  const [nonSellableStock, setNonSellableStock] = useState<NonSellableStock[]>([])
  const [stocktakes, setStocktakes] = useState<Stocktake[]>([])
  const [stocktakeHistoryLimit, setStocktakeHistoryLimit] = useState(30)
  const [hasMoreStocktakes, setHasMoreStocktakes] = useState(false)
  const [stocktakeHistoryItems, setStocktakeHistoryItems] = useState<StocktakeItem[]>([])
  const [selectedStocktakeId, setSelectedStocktakeId] = useState('')
  const [stocktakeItems, setStocktakeItems] = useState<StocktakeItem[]>([])
  const [stocktakeCounts, setStocktakeCounts] = useState<Record<string, string>>({})
  const [stocktakeCountNotes, setStocktakeCountNotes] = useState<Record<string, string>>({})
  const [stocktakeNote, setStocktakeNote] = useState('')
  const [stocktakeLoading, setStocktakeLoading] = useState(false)
  const [resolutionNotes, setResolutionNotes] = useState<Record<string, string>>({})
  const [selectedReturn, setSelectedReturn] = useState<InventoryReturn | null>(null)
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
    const requestId = ++loadRequestRef.current
    if (!supabase || !user) {
      setError('Your Supabase connection is unavailable.')
      setLoading(false)
      return
    }

    if (!selectedLocationId) {
      setProducts([])
      setStocks([])
      setMovements([])
      setReturnHistory([])
      setReturnHistoryLines([])
      setNonSellableStock([])
      setLoading(false)
      return
    }
    setLoading(true)
    setError('')
    setProducts([])
    setStocks([])
    setMovements([])
    setReturnHistory([])
    setReturnHistoryLines([])
    setNonSellableStock([])

    const [productsResult, stockResult, movementsResult, returnsResult, returnLinesResult, nonSellableResult, roleResult] =
      await Promise.all([
        supabase
          .from('location_catalog_items')
          .select('catalog_items(id, business_id, name, sku, unit_label, item_type, is_active)')
          .eq('business_id', business.id)
          .eq('location_id', selectedLocationId),

        supabase
          .from('location_inventory_stock')
          .select('*')
          .eq('business_id', business.id)
          .eq('location_id', selectedLocationId),

        supabase
          .from('location_inventory_movements')
          .select('*')
          .eq('business_id', business.id)
          .eq('location_id', selectedLocationId)
          .order('created_at', { ascending: false })
          .limit(50),

        supabase
          .from('sales_returns')
          .select('id,sale_id,location_id,return_number,settlement_type,reason,total_minor,refunded_minor,processed_at,refund_payment_method,refund_reference')
          .eq('business_id', business.id)
          .eq('location_id', selectedLocationId)
          .order('processed_at', { ascending: false })
          .limit(100),

        supabase
          .from('sales_return_items')
          .select('id,return_id,item_name_snapshot,sku_snapshot,unit_label_snapshot,quantity,disposition,total_minor')
          .eq('business_id', business.id),

        supabase
          .from('location_non_sellable_stock')
          .select('id,catalog_item_id,source_return_id,source_return_item_id,status,original_disposition,quantity,unit_cost_minor,notes,resolution_note,received_at,resolved_at')
          .eq('business_id', business.id)
          .eq('location_id', selectedLocationId)
          .order('received_at', { ascending: false })
          .limit(200),

        supabase
          .from('business_memberships')
          .select('role')
          .eq('business_id', business.id)
          .eq('user_id', user.id)
          .maybeSingle(),
      ])

    if (requestId !== loadRequestRef.current) return

    if (
      productsResult.error ||
      stockResult.error ||
      movementsResult.error ||
      returnsResult.error ||
      returnLinesResult.error ||
      nonSellableResult.error
    ) {
      setError(
        productsResult.error?.message ??
        stockResult.error?.message ??
        movementsResult.error?.message ??
        returnsResult.error?.message ??
        returnLinesResult.error?.message ??
        nonSellableResult.error?.message ??
        'Could not load inventory.',
      )
      setLoading(false)
      return
    }

    setProducts(
      ((productsResult.data ?? []) as unknown as Array<{ catalog_items: Product | Product[] | null }>).flatMap((row) => {
        if (!row.catalog_items) return []
        return Array.isArray(row.catalog_items) ? row.catalog_items : [row.catalog_items]
      }),
    )
    setStocks((stockResult.data ?? []) as Stock[])
    setMovements((movementsResult.data ?? []) as Movement[])
    setReturnHistory((returnsResult.data ?? []) as InventoryReturn[])
    setReturnHistoryLines((returnLinesResult.data ?? []) as InventoryReturnLine[])
    setNonSellableStock((nonSellableResult.data ?? []) as NonSellableStock[])
    setRole(roleResult.data?.role ?? '')
    setLoading(false)
  }

  useEffect(() => {
    void loadData()
    // Reload when the active business or signed-in user changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [business.id, user?.id, selectedLocationId])

  async function loadStocktakes() {
    if (!supabase || !selectedLocationId) {
      setStocktakes([])
      setSelectedStocktakeId('')
      setStocktakeItems([])
      return
    }
    const { data, error: stocktakeError } = await supabase
      .from('location_stocktakes')
      .select('id,stocktake_number,status,notes,created_at,completed_at')
      .eq('business_id', business.id)
      .eq('location_id', selectedLocationId)
      .order('created_at', { ascending: false })
      .limit(stocktakeHistoryLimit)
    if (stocktakeError) {
      setError(stocktakeError.message)
      return
    }
    const records = (data ?? []) as Stocktake[]
    setStocktakes(records)
    setHasMoreStocktakes(records.length === stocktakeHistoryLimit)
    if (records.length) {
      const { data: historyLines, error: historyError } = await supabase
        .from('location_stocktake_items')
        .select('stocktake_id,catalog_item_id,quantity_snapshot,average_unit_cost_minor,counted_quantity,variance_quantity')
        .eq('business_id', business.id)
        .in('stocktake_id', records.map(item => item.id))
      if (historyError) {
        setError(historyError.message)
        setStocktakeHistoryItems([])
      } else {
        setStocktakeHistoryItems((historyLines ?? []) as StocktakeItem[])
      }
    } else {
      setStocktakeHistoryItems([])
    }
    setSelectedStocktakeId(current => records.some(item => item.id === current)
      ? current
      : (records.find(item => item.status === 'draft') ?? records[0])?.id ?? '')
  }

  async function loadStocktakeItems(stocktakeId: string) {
    if (!supabase || !stocktakeId) {
      setStocktakeItems([])
      setStocktakeCounts({})
      setStocktakeCountNotes({})
      return
    }
    setStocktakeLoading(true)
    const { data, error: itemsError } = await supabase
      .from('location_stocktake_items')
      .select('id,catalog_item_id,quantity_snapshot,average_unit_cost_minor,counted_quantity,variance_quantity,notes,counted_at')
      .eq('business_id', business.id)
      .eq('stocktake_id', stocktakeId)
      .order('catalog_item_id', { ascending: true })
    if (itemsError) {
      setError(itemsError.message)
      setStocktakeLoading(false)
      return
    }
    const items = (data ?? []) as StocktakeItem[]
    setStocktakeItems(items)
    setStocktakeCounts(Object.fromEntries(items.map(item => [
      item.id,
      item.counted_quantity === null ? '' : String(item.counted_quantity),
    ])))
    setStocktakeCountNotes(Object.fromEntries(items.map(item => [item.id, item.notes ?? ''])) )
    setStocktakeLoading(false)
  }

  async function createStocktake() {
    if (!supabase || !selectedLocationId) return
    setSaving(true)
    setError('')
    const { data, error: rpcError } = await supabase.rpc('create_location_stocktake', {
      p_business_id: business.id,
      p_location_id: selectedLocationId,
      p_notes: stocktakeNote.trim() || null,
    })
    if (rpcError) {
      setError(rpcError.message)
      setSaving(false)
      return
    }
    setStocktakeNote('')
    setSelectedStocktakeId(String(data))
    setNotice('Physical stocktake started. Count every listed product, including zero quantities.')
    setSaving(false)
    await loadStocktakes()
    await loadStocktakeItems(String(data))
  }

  async function saveStocktakeCount(item: StocktakeItem) {
    if (!supabase || !selectedStocktakeId) return
    const value = stocktakeCounts[item.id]?.trim() ?? ''
    if (!/^\\d+(\\.\\d{1,4})?$/.test(value) || Number(value) < 0) {
      setError('Enter a physical count of zero or greater, using up to four decimal places.')
      return
    }
    setSaving(true)
    setError('')
    const { error: rpcError } = await supabase.rpc('set_location_stocktake_count', {
      p_business_id: business.id,
      p_stocktake_id: selectedStocktakeId,
      p_item_id: item.id,
      p_counted_quantity: value,
      p_note: stocktakeCountNotes[item.id]?.trim() || null,
    })
    if (rpcError) {
      setError(rpcError.message)
      setSaving(false)
      return
    }
    setNotice('Physical count saved.')
    setSaving(false)
    await loadStocktakeItems(selectedStocktakeId)
  }

  async function cancelStocktake() {
    if (!supabase || !selectedStocktakeId) return
    setSaving(true)
    setError('')
    const { error: rpcError } = await supabase.rpc('cancel_location_stocktake', {
      p_business_id: business.id,
      p_stocktake_id: selectedStocktakeId,
    })
    if (rpcError) {
      setError(rpcError.message)
      setSaving(false)
      return
    }
    setNotice('Draft stocktake cancelled. You can start a fresh count at this location.')
    setSaving(false)
    await loadStocktakes()
    await loadStocktakeItems(selectedStocktakeId)
  }

  async function completeStocktake() {
    if (!supabase || !selectedStocktakeId) return
    setSaving(true)
    setError('')
    const { error: rpcError } = await supabase.rpc('complete_location_stocktake', {
      p_business_id: business.id,
      p_stocktake_id: selectedStocktakeId,
    })
    if (rpcError) {
      setError(rpcError.message)
      setSaving(false)
      return
    }
    setNotice('Stocktake completed. All count variances have been recorded in the inventory movement ledger.')
    setSaving(false)
    await loadStocktakes()
    await loadStocktakeItems(selectedStocktakeId)
    await loadData()
  }

  useEffect(() => {
    void loadStocktakes()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [business.id, user?.id, selectedLocationId, stocktakeHistoryLimit])

  useEffect(() => {
    void loadStocktakeItems(selectedStocktakeId)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [business.id, selectedStocktakeId])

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
      (stock.average_unit_cost_minor === null
        ? 0
        : Number(stock.quantity_on_hand) * Number(stock.average_unit_cost_minor)),
    0,
  )

  const uncostedStocks = stocks.filter(
    stock => Number(stock.quantity_on_hand) > 0 && stock.average_unit_cost_minor === null,
  )
  const uncostedStockUnits = uncostedStocks.reduce(
    (total, stock) => total + Number(stock.quantity_on_hand),
    0,
  )
  const activeNonSellable = nonSellableStock.filter(
    item => item.status === 'quarantined' || item.status === 'damaged',
  )
  const nonSellableValueMinor = activeNonSellable.reduce(
    (total, item) => total + Number(item.quantity) * Number(item.unit_cost_minor ?? 0),
    0,
  )
  const nonSellableUncostedUnits = activeNonSellable
    .filter(item => item.unit_cost_minor === null)
    .reduce((total, item) => total + Number(item.quantity), 0)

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

    if (['adjustment_in', 'adjustment_out'].includes(stockForm.movement_type) && !stockForm.notes.trim()) {
      setError('Enter a reason for every manual stock adjustment.')
      return
    }

    setSaving(true)
    setError('')

    const { error: rpcError } = await supabase.rpc(
      'record_location_inventory_movement',
      {
        p_business_id: business.id,
        p_location_id: selectedLocationId,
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

  async function resolveNonSellable(record: NonSellableStock, action: 'release' | 'quarantine' | 'write_off') {
    if (!supabase) return
    const note = resolutionNotes[record.id]?.trim() ?? ''
    setSaving(true)
    setError('')
    setNotice('')
    const { error: rpcError } = await supabase.rpc('resolve_location_non_sellable_stock', {
      p_business_id: business.id,
      p_record_id: record.id,
      p_action: action,
      p_note: note || null,
    })
    if (rpcError) {
      setError(rpcError.message)
      setSaving(false)
      return
    }
    setNotice(action === 'release'
      ? 'Quarantined stock released into sellable inventory.'
      : action === 'quarantine'
        ? 'Damaged stock moved to quarantine for inspection.'
        : 'Stock written off successfully.')
    setSaving(false)
    setResolutionNotes(current => ({ ...current, [record.id]: '' }))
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
      'set_location_inventory_reorder_level',
      {
        p_business_id: business.id,
        p_location_id: selectedLocationId,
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

  const recentMovements = movements.slice(0, 12)
  const selectedStocktake = stocktakes.find(item => item.id === selectedStocktakeId) ?? null
  const selectedStocktakeLines = stocktakeHistoryItems.filter(item => item.stocktake_id === selectedStocktakeId)
  const countedStocktakeLines = selectedStocktakeLines.filter(item => item.counted_quantity !== null)
  const stocktakeSurplusUnits = countedStocktakeLines.reduce(
    (total, item) => total + Math.max(0, Number(item.variance_quantity ?? 0)),
    0,
  )
  const stocktakeShortageUnits = countedStocktakeLines.reduce(
    (total, item) => total + Math.max(0, -Number(item.variance_quantity ?? 0)),
    0,
  )
  const stocktakeVarianceValueMinor = countedStocktakeLines.reduce(
    (total, item) => total + Math.abs(Number(item.variance_quantity ?? 0)) * Number(item.average_unit_cost_minor ?? 0),
    0,
  )
  const stocktakeUncostedVarianceLines = countedStocktakeLines.filter(
    item => Number(item.variance_quantity ?? 0) !== 0 && item.average_unit_cost_minor === null,
  ).length
  const stocktakeHistory = stocktakes.map(session => {
    const lines = stocktakeHistoryItems.filter(item => item.stocktake_id === session.id)
    const counted = lines.filter(item => item.counted_quantity !== null)
    return {
      ...session,
      productCount: lines.length,
      countedCount: counted.length,
      surplusUnits: counted.reduce((sum, item) => sum + Math.max(0, Number(item.variance_quantity ?? 0)), 0),
      shortageUnits: counted.reduce((sum, item) => sum + Math.max(0, -Number(item.variance_quantity ?? 0)), 0),
      varianceValueMinor: counted.reduce((sum, item) => sum + Math.abs(Number(item.variance_quantity ?? 0)) * Number(item.average_unit_cost_minor ?? 0), 0),
      uncostedVarianceLines: counted.filter(item => Number(item.variance_quantity ?? 0) !== 0 && item.average_unit_cost_minor === null).length,
    }
  })

  return (
    <div className="catalogue-page inventory-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">BUSINESS OPERATIONS / STAGE 2.3</p>
          <h1>Inventory Management</h1>
          {selectedLocation && <p className="page-subtitle">Viewing stock at {selectedLocation.name}.</p>}
          <p className="page-subtitle">
            Track product quantities, stock movements and low-stock levels at each business location.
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
          <span>Estimated stock value (costed)</span>
          <strong>{formatMoney(totalValueMinor, business.currency_code)}</strong>
        </div>

        <div>
          <span>Stock missing unit cost</span>
          <strong>{formatQuantity(uncostedStockUnits)} units · {uncostedStocks.length} products</strong>
        </div>

        <div>
          <span>Damaged &amp; quarantined value</span>
          <strong>{formatMoney(nonSellableValueMinor, business.currency_code)}</strong>
          {nonSellableUncostedUnits > 0 && <small>{formatQuantity(nonSellableUncostedUnits)} units missing cost</small>}
        </div>
      </div>

      {uncostedStocks.length > 0 && (
        <div className="catalogue-notice">
          <Settings2 size={16} />
          Valuation is incomplete: {uncostedStocks.length} stocked product{uncostedStocks.length === 1 ? '' : 's'} ({formatQuantity(uncostedStockUnits)} units) have no recorded average unit cost. Their value is excluded until a cost is recorded through a stock receipt or adjustment.
        </div>
      )}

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
                        {!stock
                          ? '—'
                          : stock.average_unit_cost_minor === null
                            ? 'Cost missing'
                            : formatMoney(value, business.currency_code)}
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

      
      <section className="catalogue-panel stocktake-panel">
        <div className="category-panel">
          <div className="catalogue-section-heading stocktake-heading">
            <div>
              <h2><ClipboardList size={17} /> Physical stocktake &amp; reconciliation</h2>
              <p>Count products at this location, compare physical quantities with SKM records, then apply approved variances to the stock ledger.</p>
            </div>
            {canManage && (
              <button type="button" className="catalogue-button catalogue-button-primary" onClick={() => void createStocktake()} disabled={saving || stocktakes.some(item => item.status === 'draft')}>
                <Plus size={15} /> Start stocktake
              </button>
            )}
          </div>
          {canManage && (
            <label className="catalogue-field">
              Stocktake note (optional)
              <input value={stocktakeNote} onChange={event => setStocktakeNote(event.target.value)} maxLength={2000} placeholder="e.g. End-of-month physical count" />
            </label>
          )}
          {selectedStocktake && (
            <div className="catalogue-summary">
              <div><span>Products in count</span><strong>{selectedStocktakeLines.length}</strong></div>
              <div><span>Counted</span><strong>{countedStocktakeLines.length} / {selectedStocktakeLines.length}</strong></div>
              <div><span>Surplus units</span><strong>{formatQuantity(stocktakeSurplusUnits)}</strong></div>
              <div><span>Shortage units</span><strong>{formatQuantity(stocktakeShortageUnits)}</strong></div>
              <div><span>Estimated variance value</span><strong>{formatMoney(stocktakeVarianceValueMinor, business.currency_code)}</strong></div>
            </div>
          )}
          {selectedStocktake && stocktakeUncostedVarianceLines > 0 && (
            <p className="page-subtitle">{stocktakeUncostedVarianceLines} variance line(s) have no snapshot unit cost, so their value is excluded from this estimate.</p>
          )}
          {stocktakes.length > 0 && (
            <div className="catalogue-toolbar">
              <label className="catalogue-search">
                <ClipboardList size={16} />
                <select value={selectedStocktakeId} onChange={event => setSelectedStocktakeId(event.target.value)}>
                  {stocktakes.map(item => <option key={item.id} value={item.id}>{item.stocktake_number} · {item.status}</option>)}
                </select>
              </label>
              <span className="catalogue-status">{stocktakes.find(item => item.id === selectedStocktakeId)?.status ?? ''}</span>
            </div>
          )}
          {stocktakes.length === 0 ? (
            <div className="catalogue-empty">
              <strong>No stocktakes at this location yet</strong>
              <p>Start a stocktake to capture a snapshot of every physical product assigned to this location.</p>
            </div>
          ) : stocktakeLoading ? (
            <div className="catalogue-empty">Loading stocktake lines…</div>
          ) : stocktakeItems.length === 0 ? (
            <div className="catalogue-empty">This stocktake has no product lines.</div>
          ) : (
            <>
              <div className="catalogue-table-wrap stocktake-table-wrap">
                <table className="catalogue-table">
                  <thead><tr><th>Product</th><th>Recorded quantity</th><th>Physical count</th><th>Variance</th><th>Count note</th><th>Action</th></tr></thead>
                  <tbody>
                    {stocktakeItems.map(item => {
                      const product = products.find(row => row.id === item.catalog_item_id)
                      const variance = item.variance_quantity === null ? null : Number(item.variance_quantity)
                      const isDraft = stocktakes.find(row => row.id === selectedStocktakeId)?.status === 'draft'
                      return (
                        <tr key={item.id}>
                          <td><strong>{product?.name ?? 'Unknown product'}</strong><small>{product?.sku ? `SKU: ${product.sku}` : product?.unit_label ?? ''}</small></td>
                          <td>{formatQuantity(item.quantity_snapshot)} {product?.unit_label ?? ''}</td>
                          <td>
                            {isDraft && canManage ? (
                              <input type="number" min="0" step="0.0001" value={stocktakeCounts[item.id] ?? ''} onChange={event => setStocktakeCounts(current => ({ ...current, [item.id]: event.target.value }))} aria-label={`Physical count for ${product?.name ?? 'product'}`} />
                            ) : item.counted_quantity === null ? 'Not counted' : formatQuantity(item.counted_quantity)}
                          </td>
                          <td>{variance === null ? '—' : <span className={variance === 0 ? 'catalogue-status active' : 'catalogue-status inventory-low'}>{variance > 0 ? '+' : ''}{formatQuantity(variance)}</span>}</td>
                          <td>{isDraft && canManage ? <input value={stocktakeCountNotes[item.id] ?? ''} maxLength={1000} placeholder="Optional count note" aria-label={`Count note for ${product?.name ?? 'product'}`} onChange={event => setStocktakeCountNotes(current => ({ ...current, [item.id]: event.target.value }))} /> : item.notes || '—'}</td>
                          <td>{isDraft && canManage ? <button type="button" className="catalogue-button catalogue-button-secondary" disabled={saving || !stocktakeCounts[item.id]?.trim()} onClick={() => void saveStocktakeCount(item)}>Save count</button> : item.counted_at ? new Date(item.counted_at).toLocaleString() : '—'}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              {stocktakes.find(item => item.id === selectedStocktakeId)?.status === 'draft' && canManage && (
                <div className="catalogue-dialog-actions stocktake-footer-actions">
                  <span>{stocktakeItems.filter(item => item.counted_quantity !== null).length} of {stocktakeItems.length} products counted</span>
                  <div className="catalogue-actions stocktake-action-buttons">
                    <button type="button" className="catalogue-button catalogue-button-secondary" disabled={saving} onClick={() => void cancelStocktake()}>Cancel draft</button>
                    <button type="button" className="catalogue-button catalogue-button-primary" disabled={saving || stocktakeItems.length === 0 || stocktakeItems.some(item => item.counted_quantity === null)} onClick={() => void completeStocktake()}>
                      {saving ? 'Processing…' : 'Complete & reconcile stocktake'}
                    </button>
                  </div>
                </div>
              )}
              {stocktakes.find(item => item.id === selectedStocktakeId)?.status === 'completed' && (
                <p className="page-subtitle">Completed {new Date(stocktakes.find(item => item.id === selectedStocktakeId)?.completed_at ?? '').toLocaleString()}. Variances are included in stock movement history.</p>
              )}
            </>
          )}
        </div>
      </section>

      <section className="catalogue-panel">
        <div className="category-panel">
          <div className="catalogue-section-heading">
            <div>
              <h2><ClipboardList size={17} /> Stocktake history</h2>
              <p>Review previous physical counts, completion status, variance quantities and estimated cost impact for this location.</p>
            </div>
          </div>
          {stocktakeHistory.length === 0 ? (
            <div className="catalogue-empty">Completed and cancelled stocktakes will appear here.</div>
          ) : (
            <div className="catalogue-table-wrap">
              <table className="catalogue-table">
                <thead><tr><th>Stocktake</th><th>Status</th><th>Started</th><th>Products counted</th><th>Surplus</th><th>Shortage</th><th>Estimated variance value</th><th>Uncosted lines</th><th>Notes</th></tr></thead>
                <tbody>
                  {stocktakeHistory.map(session => (
                    <tr key={session.id}>
                      <td><button type="button" className="catalogue-button catalogue-button-secondary" onClick={() => setSelectedStocktakeId(session.id)}>{session.stocktake_number}</button></td>
                      <td><span className={session.status === 'completed' ? 'catalogue-status active' : 'catalogue-status'}>{session.status}</span></td>
                      <td>{new Date(session.created_at).toLocaleString()}</td>
                      <td>{session.countedCount} / {session.productCount}</td>
                      <td>{formatQuantity(session.surplusUnits)}</td>
                      <td>{formatQuantity(session.shortageUnits)}</td>
                      <td>{formatMoney(session.varianceValueMinor, business.currency_code)}</td>
                      <td>{session.uncostedVarianceLines}</td>
                      <td>{session.notes || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {hasMoreStocktakes && (
            <div className="catalogue-dialog-actions">
              <button type="button" className="catalogue-button catalogue-button-secondary" onClick={() => setStocktakeHistoryLimit(current => current + 30)}>
                Load older stocktakes
              </button>
            </div>
          )}
        </div>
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
            <div className="catalogue-empty">
              Loading movement history…
            </div>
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
                    <th>Before</th>
                    <th>After</th>
                    <th>Unit cost</th>
                    <th>Date</th>
                  </tr>
                </thead>
                <tbody>
                  {recentMovements.map((movement) => {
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
                            : formatMoney(movement.unit_cost_minor, business.currency_code)}
                        </td>
                        <td>
                          {new Date(movement.created_at).toLocaleString()}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
      

      <section className="catalogue-panel">
        <div className="category-panel">
          <div className="catalogue-section-heading">
            <div>
              <h2><RefreshCw size={17} /> Returns history</h2>
              <p>See why items were returned and how each item was handled at this location. Tap a return to inspect its full record.</p>
            </div>
          </div>

          {loading ? (
            <div className="catalogue-empty">Loading returns history…</div>
          ) : returnHistory.length === 0 ? (
            <div className="catalogue-empty">
              <span className="catalogue-empty-icon"><RefreshCw size={23} /></span>
              <strong>No returns recorded at this location</strong>
              <p>Processed returns, item conditions and refund details will appear here.</p>
            </div>
          ) : (
            <div className="catalogue-table-wrap">
              <table className="catalogue-table">
                <thead>
                  <tr>
                    <th>Return</th>
                    <th>Items / outcomes</th>
                    <th>Reason</th>
                    <th>Refund / credit</th>
                    <th>Date</th>
                    <th>Details</th>
                  </tr>
                </thead>
                <tbody>
                  {returnHistory.map((record) => {
                    const lines = returnHistoryLines.filter(line => line.return_id === record.id)
                    const outcomes = Array.from(new Set(lines.map(line => dispositionLabel(line.disposition))))
                    return (
                      <tr key={record.id}>
                        <td><strong>{record.return_number}</strong><small>{record.settlement_type === 'credit_note' ? 'Store credit' : 'Refund'}</small></td>
                        <td>{lines.length} line{lines.length === 1 ? '' : 's'}<small>{outcomes.join(', ') || 'No item details'}</small></td>
                        <td>{record.reason?.trim() || 'No reason supplied'}</td>
                        <td>{formatMoney(record.refunded_minor, business.currency_code)}<small>{record.settlement_type === 'credit_note' ? 'Credit note issued' : 'Cash refund'}</small></td>
                        <td>{new Date(record.processed_at).toLocaleString()}</td>
                        <td><button type="button" className="catalogue-button catalogue-button-secondary" onClick={() => setSelectedReturn(record)}>View details</button></td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      <section className="catalogue-panel">
        <div className="category-panel">
          <div className="catalogue-section-heading">
            <div>
              <h2><Boxes size={17} /> Damaged &amp; quarantined stock</h2>
              <p>Returned products kept outside sellable inventory. Release quarantined items only after inspection, or record a write-off.</p>
            </div>
          </div>
          {loading ? (
            <div className="catalogue-empty">Loading non-sellable stock…</div>
          ) : nonSellableStock.length === 0 ? (
            <div className="catalogue-empty">
              <strong>No non-sellable stock recorded</strong>
              <p>Returned products marked damaged, quarantine or write-off will be tracked here separately from sellable stock.</p>
            </div>
          ) : (
            <div className="catalogue-table-wrap">
              <table className="catalogue-table">
                <thead><tr><th>Product</th><th>Quantity</th><th>Condition / status</th><th>Received</th><th>Notes &amp; actions</th></tr></thead>
                <tbody>
                  {nonSellableStock.map(record => {
                    const product = products.find(item => item.id === record.catalog_item_id)
                    const active = record.status === 'quarantined' || record.status === 'damaged'
                    return (
                      <tr key={record.id}>
                        <td><strong>{product?.name ?? 'Archived / unknown product'}</strong><small>Return ID: {record.source_return_id.slice(0, 8)}</small></td>
                        <td>{formatQuantity(record.quantity)} {product?.unit_label ?? ''}</td>
                        <td><span className={record.status === 'released' ? 'catalogue-status active' : record.status === 'written_off' ? 'catalogue-status' : 'catalogue-status inventory-low'}>{record.status.replace('_', ' ')}</span><small>Original: {record.original_disposition.replace('_', ' ')}</small></td>
                        <td>{new Date(record.received_at).toLocaleString()}</td>
                        <td>
                          <div className="space-y-2">
                            <small>{record.resolution_note || record.notes || 'No notes recorded.'}</small>
                            {active && canManage && (
                              <>
                                <input
                                  value={resolutionNotes[record.id] ?? ''}
                                  onChange={event => setResolutionNotes(current => ({ ...current, [record.id]: event.target.value }))}
                                  maxLength={1000}
                                  placeholder="Inspection / resolution note (optional)"
                                  aria-label="Resolution note"
                                />
                                <div className="catalogue-actions">
                                  {record.status === 'quarantined' && <button type="button" disabled={saving} title="Release into sellable inventory" onClick={() => void resolveNonSellable(record, 'release')}>Release</button>}
                                  {record.status === 'damaged' && <button type="button" disabled={saving} title="Move to quarantine for inspection" onClick={() => void resolveNonSellable(record, 'quarantine')}>Quarantine</button>}
                                  <button type="button" disabled={saving} title="Write off this stock" onClick={() => void resolveNonSellable(record, 'write_off')}>Write off</button>
                                </div>
                              </>
                            )}
                            {!active && <small>{record.status === 'released' ? 'Added back to sellable stock' : 'Removed from stock permanently'}</small>}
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
      </section>

      {selectedReturn && (
        <div className="catalogue-dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setSelectedReturn(null) }}>
          <div className="catalogue-dialog" role="dialog" aria-modal="true" aria-labelledby="inventory-return-title">
            <div className="catalogue-dialog-header">
              <div>
                <h2 id="inventory-return-title">{selectedReturn.return_number}</h2>
                <p>Return details · {new Date(selectedReturn.processed_at).toLocaleString()}</p>
              </div>
              <button type="button" className="catalogue-icon-button" onClick={() => setSelectedReturn(null)} aria-label="Close return details"><X size={20} /></button>
            </div>
            <div className="catalogue-form">
              <div className="catalogue-summary">
                <div><span>Return value</span><strong>{formatMoney(selectedReturn.total_minor, business.currency_code)}</strong></div>
                <div><span>Refunded</span><strong>{formatMoney(selectedReturn.refunded_minor, business.currency_code)}</strong></div>
                <div><span>Settlement</span><strong>{selectedReturn.settlement_type === 'credit_note' ? 'Store credit' : 'Refund'}</strong></div>
              </div>
              <div>
                <strong>Reason for return</strong>
                <p>{selectedReturn.reason?.trim() || 'No reason was recorded.'}</p>
              </div>
              <div>
                <strong>Returned items and disposition</strong>
                <div className="catalogue-table-wrap">
                  <table className="catalogue-table">
                    <thead><tr><th>Item</th><th>Quantity</th><th>Selected disposition</th><th>Value</th></tr></thead>
                    <tbody>
                      {returnHistoryLines.filter(line => line.return_id === selectedReturn.id).map(line => (
                        <tr key={line.id}>
                          <td><strong>{line.item_name_snapshot}</strong><small>{line.sku_snapshot || 'No SKU'}</small></td>
                          <td>{formatQuantity(line.quantity)} {line.unit_label_snapshot}</td>
                          <td><span className={line.disposition === 'restock' ? 'catalogue-status active' : 'catalogue-status inventory-low'}>{line.disposition.replace('_', ' ')}</span></td>
                          <td>{formatMoney(line.total_minor, business.currency_code)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              <div>
                <strong>Refund information</strong>
                <p>{selectedReturn.refunded_minor && Number(selectedReturn.refunded_minor) > 0 ? `${formatMoney(selectedReturn.refunded_minor, business.currency_code)} via ${selectedReturn.refund_payment_method?.replace('_', ' ') || 'recorded payment method'}` : selectedReturn.settlement_type === 'credit_note' ? 'The return was settled as customer store credit. See Returns & Credit Notes for the credit-note balance and redemption history.' : 'No cash refund was issued; the returned value was applied against the original sale balance.'}</p>
                {selectedReturn.refund_reference && <p>Refund reference: {selectedReturn.refund_reference}</p>}
              </div>
              <div className="catalogue-dialog-actions">
                <button type="button" className="catalogue-button catalogue-button-secondary" onClick={() => setSelectedReturn(null)}>Close</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {movementDialog && selectedProduct && (
        <div className="catalogue-dialog-backdrop">
          <div className="catalogue-dialog">
            <div className="catalogue-dialog-header">
              <div>
                <h2>Record stock movement</h2>
                <p>{selectedProduct.name}</p>
              </div>
              <button
                type="button"
                className="catalogue-icon-button"
                onClick={() => setMovementDialog(false)}
                aria-label="Close"
              >
                <X size={20} />
              </button>
            </div>

            <form className="catalogue-form" onSubmit={saveMovement}>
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
                  Unit cost ({business.currency_code})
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
                  />
                </label>
              )}

              <label>
                {['adjustment_in', 'adjustment_out'].includes(stockForm.movement_type) ? 'Adjustment reason (required)' : 'Notes'}
                <textarea
                  value={stockForm.notes}
                  onChange={(event) =>
                    setStockForm({
                      ...stockForm,
                      notes: event.target.value,
                    })
                  }
                  rows={3}
                />
              </label>

              {error && <p className="catalogue-error">{error}</p>}

              <div className="catalogue-dialog-actions">
                <button
                  type="button"
                  className="catalogue-button catalogue-button-secondary"
                  onClick={() => setMovementDialog(false)}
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

      {reorderDialog && selectedProduct && (
        <div className="catalogue-dialog-backdrop">
          <div className="catalogue-dialog">
            <div className="catalogue-dialog-header">
              <div>
                <h2>Set reorder level</h2>
                <p>{selectedProduct.name}</p>
              </div>
              <button
                type="button"
                className="catalogue-icon-button"
                onClick={() => setReorderDialog(false)}
                aria-label="Close"
              >
                <X size={20} />
              </button>
            </div>

            <form className="catalogue-form" onSubmit={saveReorderLevel}>
              <label>
                Reorder level
                <input
                  type="number"
                  min="0"
                  step="0.0001"
                  value={reorderValue}
                  onChange={(event) => setReorderValue(event.target.value)}
                  placeholder="Leave empty to clear the alert"
                />
              </label>

              {error && <p className="catalogue-error">{error}</p>}

              <div className="catalogue-dialog-actions">
                <button
                  type="button"
                  className="catalogue-button catalogue-button-secondary"
                  onClick={() => setReorderDialog(false)}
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