import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { MapPin, Plus, RefreshCw, Store, CheckCircle2, Pencil, Archive } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { useBusinessLocation } from '../contexts/LocationContext'
import { supabase } from '../lib/Supabase'

interface Business { id: string; name: string }
interface Location { id: string; name: string; code: string | null; address: string | null; is_default: boolean; is_active: boolean; created_at: string }

export default function Locations({ business }: { business: Business }) {
  const { user } = useAuth()
  const { refreshLocations } = useBusinessLocation()
  const [locations, setLocations] = useState<Location[]>([])
  const [limit, setLimit] = useState<number | null>(null)
  const [role, setRole] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [showForm, setShowForm] = useState(false)
  const [editingLocation, setEditingLocation] = useState<Location | null>(null)
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [address, setAddress] = useState('')

  const canManage = ['owner', 'admin', 'manager'].includes(role)
  const activeCount = locations.filter(item => item.is_active).length
  const limitReached = limit !== null && activeCount >= limit

  const loadData = useCallback(async () => {
    if (!supabase || !user) { setError('Your Supabase connection is unavailable.'); setLoading(false); return }
    setLoading(true); setError('')
    const [locationResult, roleResult, accountResult] = await Promise.all([
      supabase.from('business_locations').select('id,name,code,address,is_default,is_active,created_at').eq('business_id', business.id).order('is_default', { ascending: false }).order('name'),
      supabase.from('business_memberships').select('role').eq('business_id', business.id).eq('user_id', user.id).maybeSingle(),
      supabase.rpc('ensure_billing_account'),
    ])
    if (locationResult.error) setError(locationResult.error.message)
    else setLocations((locationResult.data ?? []) as Location[])
    setRole(roleResult.data?.role ?? '')
    if (accountResult.data) {
      const { data: sub } = await supabase.from('subscriptions').select('plan_id').eq('billing_account_id', String(accountResult.data)).in('status', ['active','trialing']).order('created_at', { ascending: false }).limit(1).maybeSingle()
      if (sub?.plan_id) {
        const { data: entitlement } = await supabase.from('plan_entitlements').select('value_type,numeric_value,enforcement_mode').eq('plan_id', sub.plan_id).eq('entitlement_key', 'locations.per_business').maybeSingle()
        setLimit(entitlement?.value_type === 'number' && entitlement.enforcement_mode === 'hard' && entitlement.numeric_value !== null ? Number(entitlement.numeric_value) : null)
      } else setLimit(null)
    } else setLimit(null)
    setLoading(false)
  }, [business.id, user])

  useEffect(() => { void loadData() }, [loadData])

  function resetForm() {
    setEditingLocation(null); setName(''); setCode(''); setAddress(''); setShowForm(false)
  }

  function editLocation(location: Location) {
    setEditingLocation(location); setName(location.name); setCode(location.code ?? ''); setAddress(location.address ?? '')
    setShowForm(true); setError(''); setNotice('')
  }

  async function saveLocation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) return
    if (!name.trim()) { setError('Enter a location name.'); return }
    setSaving(true); setError(''); setNotice('')
    const result = editingLocation
      ? await supabase.rpc('update_business_location', { p_business_id: business.id, p_location_id: editingLocation.id, p_name: name.trim(), p_code: code.trim() || null, p_address: address.trim() || null, p_is_active: true })
      : await supabase.rpc('create_business_location', { p_business_id: business.id, p_name: name.trim(), p_code: code.trim() || null, p_address: address.trim() || null })
    if (result.error) { setError(result.error.message); setSaving(false); return }
    setNotice(editingLocation ? 'Location updated successfully.' : 'Location created successfully.')
    resetForm(); setSaving(false); await loadData(); await refreshLocations()
  }

  async function reactivateLocation(location: Location) {
    if (!supabase) return
    setSaving(true); setError(''); setNotice('')
    const { error: updateError } = await supabase.rpc('update_business_location', {
      p_business_id: business.id, p_location_id: location.id, p_name: location.name,
      p_code: location.code, p_address: location.address, p_is_active: true,
    })
    if (updateError) setError(updateError.message)
    else setNotice('Location reactivated successfully.')
    setSaving(false); await loadData(); await refreshLocations()
  }

  async function deactivateLocation(location: Location) {
    if (!supabase || location.is_default) return
    if (!window.confirm('Deactivate ' + location.name + '? It must have zero stock and no draft sales.')) return
    setSaving(true); setError(''); setNotice('')
    const { error: updateError } = await supabase.rpc('update_business_location', {
      p_business_id: business.id, p_location_id: location.id, p_name: location.name,
      p_code: location.code, p_address: location.address, p_is_active: false,
    })
    if (updateError) setError(updateError.message)
    else setNotice('Location deactivated. Historical records have been preserved.')
    setSaving(false); await loadData(); await refreshLocations()
  }

  return (
    <section className="catalogue-page">
      <div className="page-heading">
        <div><p className="eyebrow">BUSINESS STRUCTURE</p><h1>Business Locations</h1><p className="page-subtitle">Manage branches, stores, warehouses and other stock locations for {business.name}.</p></div>
        <button className="secondary-button" type="button" onClick={() => void loadData()} disabled={loading}><RefreshCw size={16}/> Refresh</button>
      </div>
      <div className="catalogue-summary">
        <div><span>Active locations</span><strong>{activeCount}</strong></div>
        <div><span>Plan capacity</span><strong>{limit === null ? 'Managed by plan' : limit}</strong></div>
        <div><span>Available spaces</span><strong>{limit === null ? '—' : Math.max(0, limit - activeCount)}</strong></div>
      </div>
      {notice && <div className="catalogue-notice"><CheckCircle2 size={16}/>{notice}</div>}
      {error && <div className="catalogue-error">{error}</div>}
      <section className="catalogue-panel">
        <div className="catalogue-toolbar">
          <div><strong>Locations</strong><p className="page-subtitle">Each location has separate stock balances and movement history.</p></div>
          {canManage && <button className="primary-button" type="button" onClick={() => { if (showForm) resetForm(); else { setEditingLocation(null); setName(''); setCode(''); setAddress(''); setShowForm(true) } }} disabled={limitReached && !editingLocation}><Plus size={16}/> Add location</button>}
        </div>
        {showForm && <form className="catalogue-form" onSubmit={saveLocation}>
          <strong>{editingLocation ? 'Edit location' : 'New location'}</strong>
          <label>Location name<input value={name} onChange={event => setName(event.target.value)} maxLength={120} placeholder="e.g. Westlands Branch" required/></label>
          <label>Location code (optional)<input value={code} onChange={event => setCode(event.target.value)} maxLength={32} placeholder="e.g. WST-01"/></label>
          <label>Address (optional)<input value={address} onChange={event => setAddress(event.target.value)} maxLength={300} placeholder="Street, town or area"/></label>
          <div className="catalogue-dialog-actions"><button className="secondary-button" type="button" onClick={resetForm}>Cancel</button><button className="primary-button" type="submit" disabled={saving}>{saving ? 'Saving…' : editingLocation ? 'Save changes' : 'Create location'}</button></div>
        </form>}
        {limitReached && <p className="business-capacity-note">This business has reached its {limit}-location plan capacity. Review Subscriptions to see available plans.</p>}
        {loading ? <div className="catalogue-empty">Loading locations…</div> : locations.length === 0 ? <div className="catalogue-empty"><MapPin size={26}/><strong>No locations found</strong><p>Your business should have a default location. Refresh or contact support if it is missing.</p></div> :
          <div className="catalogue-table-wrap"><table className="catalogue-table"><thead><tr><th>Location</th><th>Code</th><th>Address</th><th>Status</th><th>Actions</th></tr></thead><tbody>
            {locations.map(location => <tr key={location.id}>
              <td><div className="flex items-center gap-2"><Store size={17}/><strong>{location.name}</strong>{location.is_default && <span className="business-capacity-note">Default</span>}</div></td>
              <td>{location.code || '—'}</td><td>{location.address || '—'}</td><td>{location.is_active ? 'Active' : 'Inactive'}</td>
              <td><div className="flex items-center gap-2">{location.is_active && canManage && <button type="button" className="secondary-button" onClick={() => editLocation(location)}><Pencil size={14}/> Edit</button>}{location.is_active && canManage && !location.is_default && <button type="button" className="secondary-button" onClick={() => void deactivateLocation(location)} disabled={saving}><Archive size={14}/> Deactivate</button>}{!location.is_active && canManage && <button type="button" className="secondary-button" onClick={() => void reactivateLocation(location)} disabled={saving}><RefreshCw size={14}/> Reactivate</button>}</div></td>
            </tr>)}
          </tbody></table></div>}
      </section>
      {!canManage && <p className="page-subtitle">Your current role can view locations but cannot manage them.</p>}
    </section>
  )
}
