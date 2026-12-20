import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { supabase } from '../lib/Supabase'

export interface BusinessLocation {
  id: string
  business_id: string
  name: string
  code: string | null
  address: string | null
  is_default: boolean
  is_active: boolean
}

interface LocationContextValue {
  locations: BusinessLocation[]
  selectedLocation: BusinessLocation | null
  selectedLocationId: string
  setSelectedLocationId: (id: string) => void
  loadingLocations: boolean
  refreshLocations: () => Promise<void>
}

const LocationContext = createContext<LocationContextValue | null>(null)

export function LocationProvider({ businessId, userId, children }: { businessId: string | null; userId?: string; children: ReactNode }) {
  const [locations, setLocations] = useState<BusinessLocation[]>([])
  const [selectedLocationId, setSelectedLocationIdState] = useState('')
  const [loadingLocations, setLoadingLocations] = useState(false)

  const storageKey = businessId && userId ? 'skm_selected_location_' + userId + '_' + businessId : ''

  const refreshLocations = useCallback(async () => {
    if (!supabase || !businessId) { setLocations([]); setSelectedLocationIdState(''); return }
    setLoadingLocations(true)
    const { data, error } = await supabase.from('business_locations')
      .select('id,business_id,name,code,address,is_default,is_active')
      .eq('business_id', businessId).eq('is_active', true)
      .order('is_default', { ascending: false }).order('name')
    if (!error) {
      const active = (data ?? []) as BusinessLocation[]
      setLocations(active)
      const saved = storageKey ? window.localStorage.getItem(storageKey) : null
      const next = active.find(item => item.id === saved)?.id ?? active.find(item => item.is_default)?.id ?? active[0]?.id ?? ''
      setSelectedLocationIdState(next)
      if (storageKey && next) window.localStorage.setItem(storageKey, next)
    }
    setLoadingLocations(false)
  }, [businessId, storageKey])

  useEffect(() => { void refreshLocations() }, [refreshLocations])

  const setSelectedLocationId = useCallback((id: string) => {
    if (!locations.some(item => item.id === id)) return
    setSelectedLocationIdState(id)
    if (storageKey) window.localStorage.setItem(storageKey, id)
  }, [locations, storageKey])

  const selectedLocation = locations.find(item => item.id === selectedLocationId) ?? null
  const value = useMemo(() => ({ locations, selectedLocation, selectedLocationId, setSelectedLocationId, loadingLocations, refreshLocations }), [locations, selectedLocation, selectedLocationId, setSelectedLocationId, loadingLocations, refreshLocations])

  return <LocationContext.Provider value={value}>{children}</LocationContext.Provider>
}

export function useBusinessLocation() {
  const value = useContext(LocationContext)
  if (!value) throw new Error('useBusinessLocation must be used inside LocationProvider.')
  return value
}
