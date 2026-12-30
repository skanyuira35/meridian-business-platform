import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { CheckCircle2, FileText, Printer, RefreshCw, RotateCcw, Wallet } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { supabase } from '../lib/Supabase'

interface Business { id: string; name: string; currency_code: string }
interface SaleItem {
  id: string; catalog_item_id: string; item_type_snapshot: 'product' | 'service'
  item_name_snapshot: string; sku_snapshot: string | null; unit_label_snapshot: string
  quantity: number | string; line_subtotal_minor: number | string; line_discount_minor: number | string
  line_tax_minor: number | string; line_total_minor: number | string
}
interface Sale {
  id: string; sale_number: string; receipt_number: string | null; sale_date: string; location_id: string
  customer_contact_id: string | null; currency_code: string; total_minor: number | string
  amount_paid_minor: number | string; sale_items: SaleItem[]
}
interface CashAccount { cash_account_id: string; name: string; balance_minor: number | string; currency_code: string }
interface ReturnRecord {
  id: string; sale_id: string; location_id: string; return_number: string; settlement_type: string; total_minor: number | string
  refunded_minor: number | string; processed_at: string; reason: string | null; credit_note_id: string | null
}
interface ReturnLine { return_id: string; sale_item_id: string; item_name_snapshot: string; quantity: number | string; disposition: string }
interface CreditNote {
  id: string; customer_contact_id: string; source_return_id: string; credit_note_number: string; issued_minor: number | string
  remaining_minor: number | string; currency_code: string; status: string; issued_at: string
}
interface Customer { id: string; name: string }
interface Location { id: string; name: string }

function digits(currency: string) {
  try { return new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2 }
  catch { return 2 }
}
function money(value: number | string, currency: string) {
  const d = digits(currency), amount = Number(value) / 10 ** d
  try { return new Intl.NumberFormat(undefined, { style: 'currency', currency, minimumFractionDigits: d, maximumFractionDigits: d }).format(amount) }
  catch { return currency + ' ' + amount.toFixed(d) }
}
function minor(value: string, currency: string): string | null {
  const d = digits(currency), s = value.trim()
  if (!/^\d+(\.\d+)?$/.test(s)) return null
  const [whole, fraction = ''] = s.split('.')
  if (fraction.length > d) return null
  return (whole + (fraction + '0'.repeat(d)).slice(0, d)).replace(/^0+(?=\d)/, '')
}
function date(value: string) { return new Date(value).toLocaleString() }

export default function Returns({ business }: { business: Business }) {
  const { user } = useAuth()
  const [sales, setSales] = useState<Sale[]>([])
  const [cashAccounts, setCashAccounts] = useState<CashAccount[]>([])
  const [returns, setReturns] = useState<ReturnRecord[]>([])
  const [returnLines, setReturnLines] = useState<ReturnLine[]>([])
  const [creditNotes, setCreditNotes] = useState<CreditNote[]>([])
  const [customers, setCustomers] = useState<Customer[]>([])
  const [locations, setLocations] = useState<Location[]>([])
  const [role, setRole] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [saleId, setSaleId] = useState('')
  const [quantities, setQuantities] = useState<Record<string, string>>({})
  const [dispositions, setDispositions] = useState<Record<string, string>>({})
  const [settlement, setSettlement] = useState<'refund' | 'credit_note'>('refund')
  const [cashAccountId, setCashAccountId] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('cash')
  const [reference, setReference] = useState('')
  const [reason, setReason] = useState('')
  const [creditNoteId, setCreditNoteId] = useState('')
  const [redemptionSaleId, setRedemptionSaleId] = useState('')
  const [redemptionAmount, setRedemptionAmount] = useState('')
  const [customerToAttach, setCustomerToAttach] = useState('')
  const [attachingCustomer, setAttachingCustomer] = useState(false)

  async function loadData() {
    if (!supabase || !user) { setError('Your Supabase connection is unavailable.'); setLoading(false); return }
    setLoading(true); setError('')
    const [salesRes, accountsRes, returnsRes, linesRes, notesRes, customersRes, locationsRes, roleRes] = await Promise.all([
      supabase.from('sales').select('id,sale_number,receipt_number,sale_date,location_id,customer_contact_id,currency_code,total_minor,amount_paid_minor,sale_items(id,catalog_item_id,item_type_snapshot,item_name_snapshot,sku_snapshot,unit_label_snapshot,quantity,line_subtotal_minor,line_discount_minor,line_tax_minor,line_total_minor)').eq('business_id', business.id).eq('status', 'completed').order('sale_date', { ascending: false }).limit(300),
      supabase.from('cash_account_balances').select('cash_account_id,name,balance_minor,currency_code').eq('business_id', business.id).eq('is_active', true).eq('currency_code', business.currency_code).order('name'),
      supabase.from('sales_returns').select('*').eq('business_id', business.id).order('processed_at', { ascending: false }).limit(200),
      supabase.from('sales_return_items').select('return_id,sale_item_id,item_name_snapshot,quantity,disposition').eq('business_id', business.id),
      supabase.from('customer_credit_notes').select('*').eq('business_id', business.id).order('issued_at', { ascending: false }),
      supabase.from('business_contacts').select('id,name').eq('business_id', business.id).eq('is_customer', true).eq('is_active', true).order('name'),
      supabase.from('business_locations').select('id,name').eq('business_id', business.id).order('name'),
      supabase.from('business_memberships').select('role').eq('business_id', business.id).eq('user_id', user.id).maybeSingle(),
    ])
    const failure = salesRes.error ?? accountsRes.error ?? returnsRes.error ?? linesRes.error ?? notesRes.error ?? customersRes.error ?? locationsRes.error
    if (failure) { setError(failure.message); setLoading(false); return }
    setSales((salesRes.data ?? []) as unknown as Sale[])
    setCashAccounts((accountsRes.data ?? []) as CashAccount[])
    setReturns((returnsRes.data ?? []) as ReturnRecord[])
    setReturnLines((linesRes.data ?? []) as ReturnLine[])
    setCreditNotes((notesRes.data ?? []) as CreditNote[])
    setCustomers((customersRes.data ?? []) as Customer[])
    setLocations((locationsRes.data ?? []) as Location[])
    setRole(roleRes.data?.role ?? '')
    setCashAccountId(current => current || accountsRes.data?.[0]?.cash_account_id || '')
    setLoading(false)
  }
  useEffect(() => { void loadData() }, [business.id, user?.id])

  const selectedSale = sales.find(s => s.id === saleId) ?? null
  const returned = useMemo(() => {
    const totals: Record<string, number> = {}
    for (const line of returnLines) totals[line.sale_item_id] = (totals[line.sale_item_id] ?? 0) + Number(line.quantity)
    return totals
  }, [returnLines])
  const canProcess = ['owner', 'admin', 'manager', 'accountant'].includes(role)
  const openCreditNotes = creditNotes.filter(n => Number(n.remaining_minor) > 0)
  const selectedNote = openCreditNotes.find(n => n.id === creditNoteId) ?? null
  const redemptionSales = sales.filter(s => s.customer_contact_id === selectedNote?.customer_contact_id && s.currency_code === selectedNote?.currency_code && Number(s.total_minor) > Number(s.amount_paid_minor))

  function setQty(id: string, value: string) { setQuantities(prev => ({ ...prev, [id]: value })) }
  function setDisposition(id: string, value: string) { setDispositions(prev => ({ ...prev, [id]: value })) }

  async function attachCustomerToSale() {
    if (!supabase || !selectedSale || !customerToAttach) return
    setAttachingCustomer(true); setError(''); setNotice('')
    const { error: rpcError } = await supabase.rpc('attach_customer_to_completed_sale', {
      p_business_id: business.id, p_sale_id: selectedSale.id, p_customer_contact_id: customerToAttach,
    })
    if (rpcError) { setError(rpcError.message); setAttachingCustomer(false); return }
    setNotice('Customer attached to the original sale. You can now process its return and adjust the outstanding customer balance.')
    setCustomerToAttach(''); setAttachingCustomer(false); await loadData()
  }

  async function processReturn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || !selectedSale) return
    const lines = (selectedSale.sale_items ?? []).flatMap(item => {
      const quantity = Number(quantities[item.id] ?? 0)
      if (!quantity || quantity <= 0) return []
      return [{ sale_item_id: item.id, quantity, disposition: item.item_type_snapshot === 'service' ? 'not_applicable' : (dispositions[item.id] ?? 'restock') }]
    })
    if (!lines.length) { setError('Enter a return quantity for at least one item.'); return }
    for (const line of lines) {
      const item = selectedSale.sale_items.find(i => i.id === line.sale_item_id)
      if (!item || line.quantity > Number(item.quantity) - (returned[item.id] ?? 0)) { setError('A return quantity exceeds the remaining quantity sold.'); return }
    }
    if (settlement === 'credit_note' && !selectedSale.customer_contact_id) { setError('A registered customer must be attached to the original sale to issue a credit note.'); return }
    setSaving(true); setError('')
    const { data, error: rpcError } = await supabase.rpc('process_sale_return', {
      p_business_id: business.id, p_sale_id: selectedSale.id, p_lines: lines, p_settlement_type: settlement,
      p_cash_account_id: settlement === 'refund' ? cashAccountId || null : null,
      p_payment_method: settlement === 'refund' ? paymentMethod : null,
      p_reference: reference.trim() || null, p_reason: reason.trim() || null,
    })
    if (rpcError) { setError(rpcError.message); setSaving(false); return }
    setNotice('Return processed successfully. Return reference: ' + String(data).slice(0, 8))
    setQuantities({}); setDispositions({}); setReference(''); setReason(''); setSaleId('')
    setSaving(false); await loadData()
  }

  async function redeemCredit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase || !selectedNote || !redemptionSaleId) return
    const amount = minor(redemptionAmount, business.currency_code)
    if (!amount || Number(amount) <= 0) { setError('Enter a valid credit redemption amount.'); return }
    setSaving(true); setError('')
    const { error: rpcError } = await supabase.rpc('redeem_customer_credit_note', {
      p_business_id: business.id, p_credit_note_id: selectedNote.id, p_sale_id: redemptionSaleId, p_amount_minor: amount,
    })
    if (rpcError) { setError(rpcError.message); setSaving(false); return }
    setNotice('Customer credit applied to the selected sale.')
    setRedemptionAmount(''); setSaving(false); await loadData()
  }

  function printReturn(record: ReturnRecord) {
    const sale = sales.find(s => s.id === record.sale_id)
    const lines = returnLines.filter(line => line.return_id === record.id)
    const note = creditNotes.find(n => n.source_return_id === record.id)
    const html = `<!doctype html><html><head><title>${record.return_number}</title><style>body{font:14px Arial;max-width:650px;margin:32px auto;color:#222}h1,h2,p{margin:6px 0}.muted{color:#666}table{width:100%;border-collapse:collapse;margin:18px 0}td,th{padding:9px 4px;border-bottom:1px solid #ddd;text-align:left}.right{text-align:right}</style></head><body><h1>${business.name}</h1><p class="muted">SALES RETURN DOCUMENT</p><h2>${record.return_number}</h2><p>Original sale: ${sale?.receipt_number ?? sale?.sale_number ?? record.sale_id}</p><p>Date: ${date(record.processed_at)}</p><p>Location: ${locations.find(l => l.id === record.location_id)?.name ?? 'Original sale location'}</p><p>Settlement: ${record.settlement_type === 'credit_note' ? 'Customer credit note' : 'Refund'}</p>${note ? `<p>Credit note: ${note.credit_note_number} · Issued ${money(note.issued_minor,business.currency_code)}</p>` : ''}<table><thead><tr><th>Returned item</th><th>Quantity</th><th>Disposition</th></tr></thead><tbody>${lines.map(l => `<tr><td>${l.item_name_snapshot}</td><td>${l.quantity}</td><td>${l.disposition.replace('_',' ')}</td></tr>`).join('')}</tbody></table><h2>Total: ${money(record.total_minor, business.currency_code)}</h2><p>Refunded: ${money(record.refunded_minor, business.currency_code)}</p><p class="muted">Business, in view.</p><script>window.print()</script></body></html>`
    const w = window.open('', '_blank', 'width=700,height=800')
    if (!w) { setError('Allow pop-ups to print return documents.'); return }
    w.document.write(html); w.document.close()
  }

  return <div className="space-y-6">
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div><p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">BUSINESS OPERATIONS / MA6</p><h1 className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">Returns, Refunds & Credit Notes</h1><p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Process returned items, account for refunds and manage customer credit.</p></div>
      <button type="button" onClick={() => void loadData()} disabled={loading} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium dark:border-slate-700"><RefreshCw size={16} className={loading ? 'animate-spin' : ''}/>Refresh</button>
    </div>
    {notice && <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200"><CheckCircle2 size={17}/>{notice}</div>}
    {error && <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">{error}</div>}
    <div className="grid gap-3 sm:grid-cols-3">
      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"><p className="text-sm text-slate-500">Completed returns</p><p className="mt-2 text-2xl font-bold">{returns.length}</p></div>
      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"><p className="text-sm text-slate-500">Refunds issued</p><p className="mt-2 text-2xl font-bold">{money(returns.reduce((n,r)=>n+Number(r.refunded_minor),0),business.currency_code)}</p></div>
      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"><p className="text-sm text-slate-500">Open customer credit</p><p className="mt-2 text-2xl font-bold">{money(openCreditNotes.reduce((n,c)=>n+Number(c.remaining_minor),0),business.currency_code)}</p></div>
    </div>
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1.15fr)_minmax(320px,0.85fr)]">
      <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex items-center gap-2"><RotateCcw size={18}/><h2 className="font-semibold">Process a return</h2></div>
        {!canProcess && <p className="text-sm text-amber-700">Your role can view returns, but only owners, admins, managers and accountants can process them.</p>}
        <form onSubmit={processReturn} className="space-y-4">
          <label className="block text-sm font-medium">Original completed sale<select required value={saleId} onChange={e=>{setSaleId(e.target.value);setQuantities({});setDispositions({});setCustomerToAttach('')}} disabled={!canProcess} className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700"><option value="">Select a receipt</option>{sales.map(s=><option key={s.id} value={s.id}>{s.receipt_number ?? s.sale_number} · {date(s.sale_date)} · {money(s.total_minor,business.currency_code)}</option>)}</select></label>
          {selectedSale && <div className="space-y-3 rounded-lg bg-slate-50 p-3 dark:bg-slate-800/60"><div className="text-xs text-slate-500">Original sale {selectedSale.sale_number} · {locations.find(l=>l.id===selectedSale.location_id)?.name ?? 'Original location'} · Paid {money(selectedSale.amount_paid_minor,business.currency_code)}</div>
            {!selectedSale.customer_contact_id && <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 dark:border-amber-900 dark:bg-amber-950/30"><p className="text-sm font-medium text-amber-900 dark:text-amber-200">No customer attached to this sale</p><p className="mt-1 text-xs text-amber-800 dark:text-amber-300">Attach the customer before returning any unpaid portion. This lets SKM reduce the correct customer balance instead of losing track of the outstanding amount.</p><div className="mt-3 flex flex-col gap-2 sm:flex-row"><select value={customerToAttach} onChange={e=>setCustomerToAttach(e.target.value)} disabled={!canProcess || attachingCustomer} className="min-w-0 flex-1 rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-amber-800 dark:bg-slate-900 dark:text-white"><option value="">Choose an existing customer</option>{customers.map(customer=><option key={customer.id} value={customer.id}>{customer.name}</option>)}</select><button type="button" onClick={()=>void attachCustomerToSale()} disabled={!canProcess || !customerToAttach || attachingCustomer} className="rounded-lg bg-slate-800 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 dark:bg-slate-200 dark:text-slate-900">{attachingCustomer ? 'Attaching…' : 'Attach customer'}</button></div>{customers.length===0 && <p className="mt-2 text-xs text-amber-800 dark:text-amber-300">No customers are registered yet. Add the customer under Customers, then return here.</p>}</div>}
            {selectedSale.customer_contact_id && <p className="text-xs text-emerald-700 dark:text-emerald-300">Customer: {customers.find(customer=>customer.id===selectedSale.customer_contact_id)?.name ?? 'Attached customer'}</p>}
            {selectedSale.sale_items.map(item=>{const remaining=Math.max(0,Number(item.quantity)-(returned[item.id]??0));return <div key={item.id} className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900"><div className="flex flex-wrap items-start justify-between gap-2"><div><p className="font-medium">{item.item_name_snapshot}</p><p className="text-xs text-slate-500">{item.sku_snapshot ?? 'No SKU'} · Sold {item.quantity} · Remaining {remaining} {item.unit_label_snapshot}</p></div><p className="text-sm font-semibold">{money(item.line_total_minor,business.currency_code)}</p></div>{remaining>0 && <div className="mt-3 grid gap-2 sm:grid-cols-2"><label className="text-xs text-slate-500">Quantity to return<input type="number" min="0" max={remaining} step="0.0001" value={quantities[item.id] ?? ''} onChange={e=>setQty(item.id,e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm dark:border-slate-700"/></label>{item.item_type_snapshot==='product' ? <label className="text-xs text-slate-500">Returned item condition<select value={dispositions[item.id] ?? 'restock'} onChange={e=>setDisposition(item.id,e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2 text-sm dark:border-slate-700"><option value="restock">Good — return to sellable stock</option><option value="quarantine">Quarantine — inspect first</option><option value="damaged">Damaged — not sellable</option><option value="write_off">Write-off — unusable</option></select></label>:<p className="self-end text-xs text-slate-500">Service return — no stock movement.</p>}</div>}</div>})}
          </div>}
          <div className="grid gap-3 sm:grid-cols-2"><label className="block text-sm font-medium">Settlement<select value={settlement} onChange={e=>setSettlement(e.target.value as 'refund'|'credit_note')} className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700"><option value="refund">Apply balance, then refund</option><option value="credit_note">Apply balance, then store credit</option></select></label>{settlement==='refund' ? <label className="block text-sm font-medium">Refund method<select value={paymentMethod} onChange={e=>setPaymentMethod(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700"><option value="cash">Cash</option><option value="mobile_money">Mobile money</option><option value="card">Card</option><option value="bank_transfer">Bank transfer</option><option value="other">Other</option></select></label>:<div className="rounded-lg bg-blue-50 p-3 text-xs text-blue-800 dark:bg-blue-950/40 dark:text-blue-200">Credit will be issued to the original sale customer and can be redeemed against a future sale.</div>}</div>
          {settlement==='refund' && <div className="grid gap-3 sm:grid-cols-2"><label className="block text-sm font-medium">Refund cash account<select value={cashAccountId} onChange={e=>setCashAccountId(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700"><option value="">Select account</option>{cashAccounts.map(a=><option key={a.cash_account_id} value={a.cash_account_id}>{a.name} · {money(a.balance_minor,business.currency_code)}</option>)}</select></label><label className="block text-sm font-medium">Refund reference<input value={reference} onChange={e=>setReference(e.target.value)} maxLength={160} className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700" placeholder="Optional transaction reference"/></label></div>}
          <label className="block text-sm font-medium">Reason / notes<textarea value={reason} onChange={e=>setReason(e.target.value)} maxLength={1000} rows={2} className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700" placeholder="Reason for return (optional)"/></label>
          <button type="submit" disabled={!canProcess||!selectedSale||saving} className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50 dark:bg-white dark:text-slate-900"><RotateCcw size={16}/>{saving?'Processing…':'Process return'}</button>
        </form>
      </section>
      <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex items-center gap-2"><Wallet size={18}/><h2 className="font-semibold">Customer credit notes</h2></div>
        <div className="space-y-2">{creditNotes.length===0?<p className="text-sm text-slate-500">No credit notes issued yet.</p>:creditNotes.map(note=><div key={note.id} className="rounded-lg border border-slate-200 p-3 dark:border-slate-700"><div className="flex items-start justify-between gap-2"><div><p className="font-medium">{note.credit_note_number}</p><p className="text-xs text-slate-500">{customers.find(c=>c.id===note.customer_contact_id)?.name ?? 'Customer'} · {date(note.issued_at)}</p></div><span className="rounded-full bg-slate-100 px-2 py-1 text-xs dark:bg-slate-800">{note.status.replace('_',' ')}</span></div><div className="mt-2 flex justify-between text-sm"><span>Issued {money(note.issued_minor,business.currency_code)}</span><strong>{money(note.remaining_minor,business.currency_code)} remaining</strong></div></div>)}</div>
        {canProcess && openCreditNotes.length>0 && <form onSubmit={redeemCredit} className="mt-5 space-y-3 border-t border-slate-200 pt-4 dark:border-slate-700"><h3 className="font-semibold">Redeem credit note</h3><label className="block text-sm">Credit note<select required value={creditNoteId} onChange={e=>{setCreditNoteId(e.target.value);setRedemptionSaleId('')}} className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700"><option value="">Select credit note</option>{openCreditNotes.map(n=><option key={n.id} value={n.id}>{n.credit_note_number} · {money(n.remaining_minor,business.currency_code)}</option>)}</select></label><label className="block text-sm">Customer's completed sale<select required value={redemptionSaleId} onChange={e=>setRedemptionSaleId(e.target.value)} disabled={!selectedNote} className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700"><option value="">Select sale</option>{redemptionSales.map(s=><option key={s.id} value={s.id}>{s.receipt_number??s.sale_number} · Outstanding {money(Number(s.total_minor)-Number(s.amount_paid_minor),business.currency_code)}</option>)}</select></label><label className="block text-sm">Amount to apply<input required value={redemptionAmount} onChange={e=>setRedemptionAmount(e.target.value)} placeholder="0.00" inputMode="decimal" className="mt-1 w-full rounded-lg border border-slate-300 bg-transparent px-3 py-2 dark:border-slate-700"/></label><button disabled={saving||!selectedNote||!redemptionSaleId} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 dark:bg-white dark:text-slate-900">Apply customer credit</button></form>}
      </section>
    </div>
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center gap-2 border-b border-slate-200 p-4 dark:border-slate-800"><FileText size={18}/><h2 className="font-semibold">Return history</h2></div>
      {returns.length===0?<p className="p-5 text-sm text-slate-500">No returns recorded yet.</p>:<div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500 dark:bg-slate-800"><tr><th className="px-4 py-3">Return</th><th className="px-4 py-3">Original sale</th><th className="px-4 py-3">Date</th><th className="px-4 py-3">Settlement</th><th className="px-4 py-3 text-right">Value</th><th className="px-4 py-3 text-right">Refunded</th><th className="px-4 py-3"></th></tr></thead><tbody>{returns.map(record=><tr key={record.id} className="border-t border-slate-100 dark:border-slate-800"><td className="px-4 py-3 font-medium">{record.return_number}</td><td className="px-4 py-3">{sales.find(s=>s.id===record.sale_id)?.receipt_number??sales.find(s=>s.id===record.sale_id)?.sale_number??'—'}</td><td className="px-4 py-3">{date(record.processed_at)}</td><td className="px-4 py-3 capitalize">{record.settlement_type.replace('_',' ')}</td><td className="px-4 py-3 text-right">{money(record.total_minor,business.currency_code)}</td><td className="px-4 py-3 text-right">{money(record.refunded_minor,business.currency_code)}</td><td className="px-4 py-3 text-right"><button type="button" onClick={()=>printReturn(record)} className="inline-flex items-center gap-1 text-blue-600 hover:underline"><Printer size={15}/>Print</button></td></tr>)}</tbody></table></div>}
    </section>
  </div>
}
