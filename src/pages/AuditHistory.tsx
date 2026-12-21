import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Activity, Download, RefreshCw, Search, ShieldCheck, Clock3, MapPin, ChevronDown } from 'lucide-react'
import { supabase } from '../lib/Supabase'
import '../audit.css'

interface Business { id: string; name: string; timezone: string }
interface ActivityRow {
  id: string
  business_id: string
  location_id: string | null
  location_name: string | null
  actor_user_id: string | null
  actor_name: string | null
  actor_role: string | null
  actor_type: 'user' | 'system'
  action: 'INSERT' | 'UPDATE' | 'DELETE'
  entity_table: string
  entity_id: string | null
  changed_fields: string[]
  old_values: Record<string, unknown> | null
  new_values: Record<string, unknown> | null
  created_at: string
  request_id: string | null
}
interface TransferSummary {
  source_id: string
  destination_id: string
  transfer_number: string
  source_name: string
  destination_name: string
  status: string
  notes: string | null
  transferred_at: string
  items: { name: string; sku: string | null; quantity: number }[]
}
const PAGE_SIZE = 100
const entityLabels: Record<string, string> = {
  businesses: 'Business profile', business_locations: 'Location', business_memberships: 'Team access',
  business_invitations: 'Team invitation', business_ownership_history: 'Ownership transfer',
  business_contacts: 'Customer or supplier', catalog_categories: 'Catalogue category', catalog_items: 'Product or service',
  inventory_stock: 'Inventory balance', inventory_movements: 'Inventory movement',
  location_inventory_stock: 'Location stock', location_inventory_movements: 'Location stock movement',
  purchase_plans: 'Purchase plan', purchase_plan_items: 'Purchase plan item', purchase_orders: 'Purchase order',
  purchase_order_items: 'Purchase order item', purchase_receipts: 'Purchase receipt', purchase_receipt_items: 'Received item',
  sales: 'Sale', sale_items: 'Sale item', sale_payments: 'Sale payment', business_expenses: 'Expense',
  cash_accounts: 'Cash account', cash_transactions: 'Cash transaction', supplier_invoices: 'Supplier invoice',
  supplier_invoice_payments: 'Supplier payment', stock_transfers: 'Stock transfer', stock_transfer_items: 'Transferred item',
}
const titleCase = (value: string) => value.replace(/_/g, ' ').replace(/\b\w/g, letter => letter.toUpperCase())
const csvCell = (value: unknown) => '"' + String(value ?? '').replace(/"/g, '""') + '"'

export default function AuditHistory({ business, userId }: { business: Business; userId: string }) {
  const [rows, setRows] = useState<ActivityRow[]>([])
  const [transferSummaries, setTransferSummaries] = useState<Record<string, TransferSummary>>({})
  const [locations, setLocations] = useState<{ id: string; name: string }[]>([])
  const [locationFilter, setLocationFilter] = useState('all')
  const rowsRef = useRef<ActivityRow[]>([])
  const [role, setRole] = useState('')
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [accessChecked, setAccessChecked] = useState(false)
  const [query, setQuery] = useState('')
  const [action, setAction] = useState('all')
  const [entity, setEntity] = useState('all')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [hasMore, setHasMore] = useState(false)

  const load = useCallback(async (reset = true) => {
    if (!supabase || !business.id || !userId) {
      setError('Activity history is unavailable because the workspace connection is not ready.')
      setLoading(false)
      return
    }
    if (reset) setLoading(true)
    else setLoadingMore(true)
    setError('')
    const membership = await supabase.from('business_memberships').select('role')
      .eq('business_id', business.id).eq('user_id', userId).maybeSingle()
    if (membership.error || !membership.data) {
      setRole('')
      setAccessChecked(true)
      setRows([])
      setError(membership.error?.message || 'Your business membership could not be verified.')
      setLoading(false)
      setLoadingMore(false)
      return
    }
    const currentRole = String(membership.data.role)
    setRole(currentRole)
    setAccessChecked(true)
    if (!['owner', 'admin', 'manager', 'accountant'].includes(currentRole)) {
      setRows([])
      setError('')
      setLoading(false)
      setLoadingMore(false)
      return
    }
    const { data: locationData } = await supabase.from('business_locations').select('id,name').eq('business_id', business.id).order('name')
    setLocations((locationData ?? []) as { id: string; name: string }[])
    const from = reset ? 0 : rowsRef.current.length
    if (reset) rowsRef.current = []
    const { data, error: queryError } = await supabase.from('business_activity_logs').select('*')
      .eq('business_id', business.id).order('created_at', { ascending: false }).range(from, from + PAGE_SIZE - 1)
    if (queryError) {
      setError(queryError.message)
      if (reset) setRows([])
    } else {
      const next = (data ?? []) as ActivityRow[]
      const combined = reset ? next : [...rowsRef.current, ...next]
      rowsRef.current = combined
      setRows(combined)
      setHasMore(next.length === PAGE_SIZE)

      // Resolve transfer headers and item names so the timeline can present one
      // human-readable business event instead of its underlying ledger writes.
      const transferIds = [...new Set(combined
        .filter(row => row.entity_table === 'stock_transfers' && row.action === 'INSERT' && row.entity_id)
        .map(row => row.entity_id as string))]
      if (transferIds.length) {
        const [transferResult, itemResult] = await Promise.all([
          supabase.from('stock_transfers').select('id,transfer_number,source_location_id,destination_location_id,status,notes,transferred_at').eq('business_id', business.id).in('id', transferIds),
          supabase.from('stock_transfer_items').select('transfer_id,catalog_item_id,quantity').eq('business_id', business.id).in('transfer_id', transferIds),
        ])
        if (!transferResult.error && !itemResult.error) {
          const transferRecords = transferResult.data ?? []
          const transferItems = itemResult.data ?? []
          const catalogIds = [...new Set(transferItems.map((item: any) => item.catalog_item_id))]
          const locationIds = [...new Set(transferRecords.flatMap((item: any) => [item.source_location_id, item.destination_location_id]))]
          const [catalogResult, locationResult] = await Promise.all([
            catalogIds.length ? supabase.from('catalog_items').select('id,name,sku').eq('business_id', business.id).in('id', catalogIds) : Promise.resolve({ data: [], error: null }),
            locationIds.length ? supabase.from('business_locations').select('id,name').eq('business_id', business.id).in('id', locationIds) : Promise.resolve({ data: [], error: null }),
          ])
          const catalogById = new Map((catalogResult.data ?? []).map((item: any) => [item.id, item]))
          const locationById = new Map((locationResult.data ?? []).map((item: any) => [item.id, item.name]))
          const itemMap = new Map<string, TransferSummary['items']>()
          for (const item of transferItems) {
            const product = catalogById.get(item.catalog_item_id)
            const list = itemMap.get(item.transfer_id) ?? []
            list.push({ name: product?.name ?? 'Unknown product', sku: product?.sku ?? null, quantity: Number(item.quantity) })
            itemMap.set(item.transfer_id, list)
          }
          const summaries: Record<string, TransferSummary> = {}
          for (const transfer of transferRecords) summaries[transfer.id] = {
            source_id: transfer.source_location_id,
            destination_id: transfer.destination_location_id,
            transfer_number: transfer.transfer_number,
            source_name: locationById.get(transfer.source_location_id) ?? 'Unknown location',
            destination_name: locationById.get(transfer.destination_location_id) ?? 'Unknown location',
            status: transfer.status,
            notes: transfer.notes,
            transferred_at: transfer.transferred_at,
            items: itemMap.get(transfer.id) ?? [],
          }
          setTransferSummaries(previous => ({ ...previous, ...summaries }))
        }
      }
    }
    setLoading(false)
    setLoadingMore(false)
  }, [business.id, userId])

  useEffect(() => { void load(true) }, [load])

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return rows.filter(row => {
      if (action !== 'all' && row.action !== action) return false
      if (entity !== 'all' && row.entity_table !== entity) return false
      if (locationFilter !== 'all') {
        if (row.entity_table === 'stock_transfers' && row.entity_id) {
          const transfer = transferSummaries[row.entity_id]
          if (transfer && transfer.source_id !== locationFilter && transfer.destination_id !== locationFilter) return false
          if (!transfer && row.location_id !== locationFilter) return false
        } else if (row.location_id && row.location_id !== locationFilter) return false
      }
      const date = row.created_at.slice(0, 10)
      if (dateFrom && date < dateFrom) return false
      if (dateTo && date > dateTo) return false
      if (!needle) return true
      return [
        row.actor_name, row.actor_user_id, row.actor_role, row.entity_id, row.entity_table,
        row.location_name,
        ...(row.entity_table === 'stock_transfers' && row.entity_id
          ? [transferSummaries[row.entity_id]?.transfer_number, transferSummaries[row.entity_id]?.source_name,
             transferSummaries[row.entity_id]?.destination_name,
             ...(transferSummaries[row.entity_id]?.items ?? []).flatMap(item => [item.name, item.sku])]
          : []),
        ...(row.changed_fields ?? []),
      ].some(value => String(value ?? '').toLowerCase().includes(needle))
    })
  }, [rows, query, action, entity, dateFrom, dateTo, transferSummaries, locationFilter])

  const transferRows = rows.filter(row => row.entity_table === 'stock_transfers' && row.action === 'INSERT')
  const transferRequestIds = new Set(transferRows.map(row => row.request_id).filter((value): value is string => Boolean(value)))
  const transferChildren = new Set(['stock_transfer_items','location_inventory_movements','location_inventory_stock','inventory_stock','inventory_movements'])
  const isTransferChild = (row: ActivityRow) => {
    if (row.entity_table === 'stock_transfers') return false
    if (row.request_id && transferRequestIds.has(row.request_id)) return true
    // Collapse child writes only when the database attached the same request ID.
    // Never infer a relationship from actor + timestamp: that can hide unrelated work.
    return false
  }
  const logicalRows = rows.filter(row => !isTransferChild(row))
  const visibleFiltered = filtered.filter(row => !isTransferChild(row))

  const counts = useMemo(() => ({
    total: logicalRows.length,
    created: logicalRows.filter(row => row.action === 'INSERT').length,
    updated: logicalRows.filter(row => row.action === 'UPDATE').length,
    deleted: logicalRows.filter(row => row.action === 'DELETE').length,
  }), [logicalRows])

  function exportCsv() {
    const header = ['Date','Action','Record type','Record ID','Actor','Role','Location','From','To','Transfer number','Status','Products and quantities','Notes','Changed fields']
    const body = visibleFiltered.map(row => {
      const transfer = row.entity_table === 'stock_transfers' && row.entity_id ? transferSummaries[row.entity_id] : undefined
      return [
        row.created_at, row.action, entityLabels[row.entity_table] ?? titleCase(row.entity_table),
        row.entity_id, row.actor_name ?? row.actor_user_id ?? row.actor_type, row.actor_role,
        row.location_name, transfer?.source_name, transfer?.destination_name, transfer?.transfer_number,
        transfer?.status, transfer?.items.map(item => `${item.name}${item.sku ? ` (${item.sku})` : ''}: ${item.quantity}`).join(' | '),
        transfer?.notes, (row.changed_fields ?? []).join('; '),
      ]
    })
    const csv = [header, ...body].map(line => line.map(csvCell).join(',')).join('\r\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'skm-activity-history-' + business.id.slice(0, 8) + '.csv'
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    URL.revokeObjectURL(url)
  }

  const dateFormatter = (value: string) => {
    try {
      return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: business.timezone }).format(new Date(value))
    } catch {
      return new Date(value).toLocaleString()
    }
  }



  return (
    <section className="audit-page">
      <div className="audit-heading">
        <div>
          <p className="eyebrow">BUSINESS CONTROL & ACCOUNTABILITY</p>
          <h1>Activity history</h1>
          <p className="page-subtitle">A business-wide record of important changes across {business.name}, including activity at every location.</p>
        </div>
        <div className="audit-heading-actions">
          <button className="audit-button secondary" type="button" onClick={() => void load(true)} disabled={loading}>
            <RefreshCw size={15} className={loading ? 'audit-spin' : ''} /> Refresh
          </button>
          <button className="audit-button primary" type="button" onClick={exportCsv} disabled={!filtered.length}>
            <Download size={15} /> Export CSV
          </button>
        </div>
      </div>

      <div className="audit-trust-note">
        <ShieldCheck size={18} />
        <span>Business-wide history: location filters include transfers involving that location. Business-level changes remain visible in every location view. Records are generated by the database and cannot be edited or deleted through the application.</span>
      </div>

      <div className="audit-stats">
        <article><span>Loaded events</span><strong>{counts.total}</strong><small>Most recent records</small></article>
        <article><span>Created</span><strong>{counts.created}</strong><small>New records</small></article>
        <article><span>Updated</span><strong>{counts.updated}</strong><small>Changed records</small></article>
        <article><span>Deleted</span><strong>{counts.deleted}</strong><small>Removed records</small></article>
      </div>

      <div className="audit-filters">
        <label className="audit-search"><Search size={16} /><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search people, records or changed fields" /></label>
        <label><span>Action</span><select value={action} onChange={event => setAction(event.target.value)}><option value="all">All actions</option><option value="INSERT">Created</option><option value="UPDATE">Updated</option><option value="DELETE">Deleted</option></select></label>
        <label><span>Location</span><select value={locationFilter} onChange={event => setLocationFilter(event.target.value)}><option value="all">All locations</option>{locations.map(location => <option key={location.id} value={location.id}>{location.name}</option>)}</select></label>
        <label><span>Record type</span><select value={entity} onChange={event => setEntity(event.target.value)}><option value="all">All record types</option>{Object.entries(entityLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
        <label><span>From</span><input type="date" value={dateFrom} onChange={event => setDateFrom(event.target.value)} /></label>
        <label><span>To</span><input type="date" value={dateTo} onChange={event => setDateTo(event.target.value)} /></label>
      </div>

      {error && <div className="audit-error">{error}</div>}
      {accessChecked && role && !['owner','admin','manager','accountant'].includes(role) && (
        <div className="audit-access-denied"><ShieldCheck size={20} /><div><strong>Restricted activity history</strong><p>Only business owners, admins, managers and accountants can review this history.</p></div></div>
      )}

      {loading ? (
        <div className="audit-empty"><Activity size={24} /><strong>Loading activity history…</strong></div>
      ) : !error && ['owner','admin','manager','accountant'].includes(role) && visibleFiltered.length === 0 ? (
        <div className="audit-empty"><Clock3 size={25} /><strong>{rows.length ? 'No matching activity' : 'No activity recorded yet'}</strong><p>{rows.length ? 'Try changing or clearing your filters.' : 'Important business changes will appear here automatically.'}</p></div>
      ) : ['owner','admin','manager','accountant'].includes(role) ? (
        <div className="audit-timeline">
          {visibleFiltered.map(row => {
            const label = entityLabels[row.entity_table] ?? titleCase(row.entity_table)
            const expanded = expandedId === row.id
            return (
              <article className="audit-event" key={row.id}>
                <div className={'audit-event-marker ' + row.action.toLowerCase()}><Activity size={16} /></div>
                <div className="audit-event-card">
                  <div className="audit-event-top">
                    <span className={'audit-action ' + row.action.toLowerCase()}>{row.action === 'INSERT' ? 'Created' : row.action === 'UPDATE' ? 'Updated' : 'Deleted'}</span>
                    <time>{dateFormatter(row.created_at)}</time>
                  </div>
                  <h3>{row.entity_table === 'stock_transfers' ? 'Stock transferred' : label}</h3>
                  {row.entity_table === 'stock_transfers' && row.entity_id && transferSummaries[row.entity_id] ? (
                    <div className="audit-transfer-summary">
                      <p><strong>Transfer {transferSummaries[row.entity_id].transfer_number}</strong> · {titleCase(transferSummaries[row.entity_id].status)}</p>
                      <p><strong>From:</strong> {transferSummaries[row.entity_id].source_name} <span aria-hidden="true">→</span> <strong>To:</strong> {transferSummaries[row.entity_id].destination_name}</p>
                      {transferSummaries[row.entity_id].items.map((item, index) => (
                        <p key={index}><strong>{item.name}</strong>{item.sku ? ' · ' + item.sku : ''} — {item.quantity.toLocaleString(undefined, { maximumFractionDigits: 4 })}</p>
                      ))}
                      {transferSummaries[row.entity_id].notes && <p>Note: {transferSummaries[row.entity_id].notes}</p>}
                    </div>
                  ) : null}
                  <p className="audit-event-summary">
                    <strong>{row.actor_name || (row.actor_type === 'system' ? 'System process' : 'Team member')}</strong>
                    {row.actor_role ? ' · ' + titleCase(row.actor_role) : ''}
                    {row.entity_id ? ' · Record ' + row.entity_id.slice(0, 8) : ''}
                  </p>
                  {row.location_name && <span className="audit-location"><MapPin size={13} /> {row.location_name}</span>}
                  {row.changed_fields?.length > 0 && <div className="audit-fields">{row.changed_fields.slice(0, 6).map(field => <span key={field}>{titleCase(field)}</span>)}{row.changed_fields.length > 6 && <span>+{row.changed_fields.length - 6} more</span>}</div>}
                  <button className="audit-details-toggle" type="button" onClick={() => setExpandedId(expanded ? null : row.id)}>
                    {expanded ? 'Hide record details' : 'View record details'} <ChevronDown size={15} className={expanded ? 'rotated' : ''} />
                  </button>
                  {expanded && <div className="audit-detail-grid">
                    <div><strong>Before</strong><pre>{row.old_values ? JSON.stringify(row.old_values, null, 2) : 'No previous record'}</pre></div>
                    <div><strong>After</strong><pre>{row.new_values ? JSON.stringify(row.new_values, null, 2) : 'Record deleted'}</pre></div>
                  </div>}
                </div>
              </article>
            )
          })}
          {hasMore && (
            <button className="audit-load-more" type="button" onClick={() => void load(false)} disabled={loadingMore}>{loadingMore ? 'Loading…' : 'Load older activity'}</button>
          )}
        </div>
      ) : null}
    </section>
  )
}
