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
  allLocations: BusinessLocation[]
  selectedLocation: BusinessLocation | null
  selectedLocationId: string
  setSelectedLocationId: (id: string) => void
  loadingLocations: boolean
  refreshLocations: () => Promise<void>
}

const LocationContext = createContext<LocationContextValue | null>(null)

export function LocationProvider({ businessId, userId, children }: { businessId: string | null; userId?: string; children: ReactNode }) {
  const [allLocations, setAllLocations] = useState<BusinessLocation[]>([])
  const [selectedLocationId, setSelectedLocationIdState] = useState('')
  const [loadingLocations, setLoadingLocations] = useState(false)

  const storageKey = businessId && userId ? 'skm_selected_location_' + userId + '_' + businessId : ''

  const refreshLocations = useCallback(async () => {
    if (!supabase || !businessId) { setAllLocations([]); setSelectedLocationIdState(''); return }
    setLoadingLocations(true)
    setAllLocations([])
    setSelectedLocationIdState('')
    const { data, error } = await supabase.from('business_locations')
      .select('id,business_id,name,code,address,is_default,is_active')
      .eq('business_id', businessId)
      .order('is_default', { ascending: false }).order('name')
    if (!error) {
      const all = (data ?? []) as BusinessLocation[]
      const active = all.filter(item => item.is_active)
      setAllLocations(all)
      const saved = storageKey ? window.localStorage.getItem(storageKey) : null
      const next = active.find(item => item.id === saved)?.id ?? active.find(item => item.is_default)?.id ?? active[0]?.id ?? ''
      setSelectedLocationIdState(next)
      if (storageKey && next) window.localStorage.setItem(storageKey, next)
    }
    setLoadingLocations(false)
  }, [businessId, storageKey])

  useEffect(() => { void refreshLocations() }, [refreshLocations])

  const locations = allLocations.filter(item => item.is_active)
  const setSelectedLocationId = useCallback((id: string) => {
    if (!locations.some(item => item.id === id)) return
    setSelectedLocationIdState(id)
    if (storageKey) window.localStorage.setItem(storageKey, id)
  }, [locations, storageKey])

  const selectedLocation = locations.find(item => item.id === selectedLocationId) ?? null
  const value = useMemo(() => ({ locations, allLocations, selectedLocation, selectedLocationId, setSelectedLocationId, loadingLocations, refreshLocations }), [locations, allLocations, selectedLocation, selectedLocationId, setSelectedLocationId, loadingLocations, refreshLocations])

  return <LocationContext.Provider value={value}>{children}</LocationContext.Provider>
}

export function useBusinessLocation() {
  const value = useContext(LocationContext)
  if (!value) throw new Error('useBusinessLocation must be used inside LocationProvider.')
  return value
}
