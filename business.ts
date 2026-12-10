export type BusinessType = 'retail' | 'salon' | 'restaurant' | 'services' | 'wholesale' | 'other'

export interface BusinessProfile {
  id: string
  ownerId: string
  name: string
  businessType: BusinessType
  countryCode: string
  currencyCode: string
  timezone: string
  createdAt: string
}

// Every business-owned record must carry a businessId. The database enforces
// membership and row-level security; client-side filtering is not security.
export interface BusinessScopedRecord {
  id: string
  businessId: string
  createdAt: string
  updatedAt: string
}
