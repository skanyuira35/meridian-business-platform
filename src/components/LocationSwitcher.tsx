import { MapPin } from 'lucide-react'
import { useBusinessLocation } from '../contexts/LocationContext'

export default function LocationSwitcher({ businessName }: { businessName: string }) {
  const { locations, selectedLocationId, setSelectedLocationId, loadingLocations } = useBusinessLocation()
  if (locations.length === 0 && !loadingLocations) return null
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm dark:border-slate-700 dark:bg-slate-900">
      <div className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
        <MapPin size={17} />
        <span className="font-medium">Active location</span>
        <span className="hidden text-slate-400 sm:inline">· {businessName}</span>
      </div>
      <select aria-label="Select active business location" value={selectedLocationId} disabled={loadingLocations || locations.length === 0} onChange={event => setSelectedLocationId(event.target.value)} className="min-w-48 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 dark:border-slate-600 dark:bg-slate-800 dark:text-white">
        {locations.map(location => <option key={location.id} value={location.id}>{location.name}{location.is_default ? ' · Default' : ''}</option>)}
      </select>
    </div>
  )
}
