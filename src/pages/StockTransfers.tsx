import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { ArrowLeftRight, RefreshCw, Truck } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { useBusinessLocation } from '../contexts/LocationContext'
import { supabase } from '../lib/Supabase'

interface Business { id: string; name: string }
interface Product { id: string; name: string; sku: string | null; unit_label: string }
interface Transfer { id: string; transfer_number: string; source_location_id: string; destination_location_id: string; status: string; notes: string | null; transferred_at: string }
interface TransferItem { transfer_id: string; catalog_item_id: string; quantity: number | string }

export default function StockTransfers({ business }: { business: Business }) {
  const { user } = useAuth()
  const { locations, selectedLocation, selectedLocationId } = useBusinessLocation()
  const [products, setProducts] = useState<Product[]>([])
  const [transfers, setTransfers] = useState<Transfer[]>([])
  const [items, setItems] = useState<TransferItem[]>([])
  const [productId, setProductId] = useState('')
  const [destinationId, setDestinationId] = useState('')
  const [quantity, setQuantity] = useState('')
  const [notes, setNotes] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadData = useCallback(async () => {
    if (!supabase || !user) { setLoading(false); return }
    setLoading(true); setError('')
    const [productResult, transferResult, itemResult] = await Promise.all([
      supabase.from('location_catalog_items').select('catalog_items(id,name,sku,unit_label)').eq('business_id',business.id).eq('location_id',selectedLocationId),
      supabase.from('stock_transfers').select('id,transfer_number,source_location_id,destination_location_id,status,notes,transferred_at').eq('business_id',business.id).order('transferred_at',{ascending:false}).limit(100),
      supabase.from('stock_transfer_items').select('transfer_id,catalog_item_id,quantity').eq('business_id',business.id),
    ])
    const failure=productResult.error ?? transferResult.error ?? itemResult.error
    if (failure) setError(failure.message)
    else {
      setProducts((productResult.data ?? []).flatMap((row: any) => row.catalog_items ? [row.catalog_items as Product] : []))
      setTransfers((transferResult.data ?? []) as Transfer[])
      setItems((itemResult.data ?? []) as TransferItem[])
    }
    setLoading(false)
  },[business.id,user?.id,selectedLocationId])

  useEffect(()=>{void loadData()},[loadData])

  const destinationOptions=useMemo(()=>locations.filter(location=>location.id!==selectedLocationId),[locations,selectedLocationId])

  async function submitTransfer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) return
    if (!selectedLocationId || !destinationId || !productId) { setError('Choose a source location, destination and product.'); return }
    if (!/^\d+(\.\d{1,4})?$/.test(quantity.trim()) || Number(quantity)<=0) { setError('Enter a positive quantity with up to four decimal places.'); return }
    setSaving(true);setError('');setNotice('')
    const transferNumber='TRF-'+new Date().toISOString().replace(/[-:TZ.]/g,'').slice(0,14)+'-'+Math.random().toString(36).slice(2,6).toUpperCase()
    const {error:rpcError}=await supabase.rpc('transfer_location_stock',{
      p_business_id:business.id,
      p_source_location_id:selectedLocationId,
      p_destination_location_id:destinationId,
      p_catalog_item_id:productId,
      p_quantity:quantity.trim(),
      p_transfer_number:transferNumber,
      p_notes:notes.trim()||null,
    })
    if(rpcError){setError(rpcError.message);setSaving(false);return}
    setQuantity('');setNotes('');setNotice('Stock transfer completed successfully.')
    setSaving(false);await loadData()
  }

  const locationName=(id:string)=>locations.find(location=>location.id===id)?.name??'Unknown location'
  const productName=(id:string)=>products.find(product=>product.id===id)?.name??'Product'

  return <div className="catalogue-page">
    <div className="page-heading"><div><p className="eyebrow">INVENTORY OPERATIONS</p><h1>Stock Transfers</h1><p className="page-subtitle">Move stock between active locations with paired movement records and automatic balance validation.</p></div><button className="secondary-button" type="button" onClick={()=>void loadData()} disabled={loading}><RefreshCw size={16}/> Refresh</button></div>
    {notice&&<div className="catalogue-notice">{notice}</div>}{error&&<div className="catalogue-error">{error}</div>}
    <section className="catalogue-panel">
      <div className="catalogue-toolbar"><div><strong>New transfer</strong><p className="page-subtitle">The active location is used as the source.</p></div><ArrowLeftRight size={20}/></div>
      <form className="catalogue-form" onSubmit={submitTransfer}>
        <div className="catalogue-form-grid">
          <label>Source location<input value={selectedLocation?.name??'Loading…'} readOnly /></label>
          <label>Destination location<select value={destinationId} onChange={event=>setDestinationId(event.target.value)} required><option value="">Select destination</option>{destinationOptions.map(location=><option key={location.id} value={location.id}>{location.name}</option>)}</select></label>
          <label>Product<select value={productId} onChange={event=>setProductId(event.target.value)} required><option value="">Select product</option>{products.map(product=><option key={product.id} value={product.id}>{product.name}{product.sku?' · '+product.sku:''}</option>)}</select></label>
          <label>Quantity<input type="number" min="0.0001" step="0.0001" value={quantity} onChange={event=>setQuantity(event.target.value)} placeholder="0.0000" required /></label>
        </div>
        <label>Transfer notes<input value={notes} onChange={event=>setNotes(event.target.value)} maxLength={1000} placeholder="Optional reason or handling notes" /></label>
        <div className="catalogue-dialog-actions"><button className="primary-button" type="submit" disabled={saving||!destinationOptions.length||!selectedLocationId}><Truck size={16}/>{saving?'Transferring…':'Transfer stock'}</button></div>
      </form>
    </section>
    <section className="catalogue-panel">
      <div className="catalogue-toolbar"><div><strong>Transfer history</strong><p className="page-subtitle">Recent transfers across all locations in this business.</p></div></div>
      {loading?<div className="catalogue-empty">Loading transfers…</div>:transfers.length===0?<div className="catalogue-empty">No stock transfers have been recorded yet.</div>:<div className="catalogue-table-wrap"><table className="catalogue-table"><thead><tr><th>Transfer</th><th>Product</th><th>From</th><th>To</th><th>Quantity</th><th>Date</th><th>Status</th></tr></thead><tbody>{transfers.map(transfer=>{const transferItems=items.filter(item=>item.transfer_id===transfer.id);return transferItems.map((item,index)=><tr key={transfer.id+'-'+index}><td>{transfer.transfer_number}</td><td>{productName(item.catalog_item_id)}</td><td>{locationName(transfer.source_location_id)}</td><td>{locationName(transfer.destination_location_id)}</td><td>{Number(item.quantity).toLocaleString(undefined,{maximumFractionDigits:4})}</td><td>{new Date(transfer.transferred_at).toLocaleString()}</td><td>{transfer.status}</td></tr>)})}</tbody></table></div>}
    </section>
  </div>
}
